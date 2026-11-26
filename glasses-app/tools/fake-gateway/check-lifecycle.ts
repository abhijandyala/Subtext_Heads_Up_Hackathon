// G16 done-when, in the simulator: Start → speak → forced reload mid-session
// (like an Android WebView cold start) → the app recovers the SAME session and
// reports the gap instead of pretending continuity → foreground exit/enter →
// End → End again: one session, one audio stream, one session_end.
//   npm run gateway -- --sim http://127.0.0.1:9898
//   npx evenhub-simulator 'http://localhost:5173/?autostart=0' --automation-port 9898
//   npm run lens:lifecycle
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const GW = process.env.GATEWAY_HTTP ?? 'http://localhost:8787'
const SIM = process.env.SIM_URL ?? 'http://127.0.0.1:9898'
const OUT = process.env.EVIDENCE_DIR ? `${process.env.EVIDENCE_DIR.replace(/\/$/, '')}/` : fileURLToPath(new URL('../../../evidence/g16/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

interface S {
  session_id: string
  ended: boolean
  audio: string
  audioIssues: unknown[]
  gapsReported: Array<{ from_ms: number; to_ms: number; reason: string }>
  received: string[]
  resumes: string[]
  lens: Record<string, string | null>
  lengthCheck: { sessionMs: number; wavMs: number; diffMs: number } | null
}
const sessions = async (): Promise<S[]> => ((await (await fetch(`${GW}/status`)).json()) as { sessions: S[] }).sessions
const dev = (cmd: string) => fetch(`${GW}/dev?cmd=${cmd}`, { method: 'POST' })
const shot = async (name: string) => writeFileSync(`${OUT}${name}.png`, new Uint8Array(await (await fetch(`${SIM}/api/screenshot/glasses`)).arrayBuffer()))
const lines: string[] = []
const note = (l: string) => {
  console.log(`[lifecycle] ${l}`)
  lines.push(`- ${l}`)
}
const checks: Array<[string, boolean]> = []
const check = (name: string, ok: boolean) => {
  checks.push([name, ok])
  console.log(`[lifecycle] ${ok ? 'PASS' : 'FAIL'} ${name}`)
}

await dev('end')
await sleep(600)
const before = new Set((await sessions()).map(s => s.session_id))
await dev('start')
await sleep(1200)
const s0 = (await sessions()).find(s => !before.has(s.session_id))!
note(`Started ${s0.session_id}`)
await fetch(`${GW}/play?scenario=1`, { method: 'POST' })
await sleep(4200) // the cue is on the lens (pause at 3.6 s)
await shot('1-before-reload')
note(`Before reload: lens ${JSON.stringify((await sessions()).find(s => s.session_id === s0.session_id)!.lens)}`)

note('Forcing a reload of the app page mid-session (dev reload)')
await dev('reload')
let resumed: S | undefined
for (let i = 0; i < 60 && !resumed; i++) {
  await sleep(250)
  resumed = (await sessions()).find(s => s.session_id === s0.session_id && s.resumes.includes('app_restart'))
}
check('the reloaded app resumed the same session_id (app_restart)', !!resumed)
await sleep(2500) // let health notice whether audio flows after the reload
let s1 = (await sessions()).find(s => s.session_id === s0.session_id)!
await shot('2-after-reload')
note(`After reload: lens ${JSON.stringify(s1.lens)}`)
note(`Gaps reported so far: ${JSON.stringify(s1.gapsReported)}`)
// A reload can lose less audio than the frame-timing jitter (0–100 ms here).
// Then no capture_gap is sent; the restart is still explicit to the service:
// the resumed session_start and a new audio segment. Lost time, if any, is
// reported as app_restarted, never smoothed over.
const restartGap = s1.gapsReported.find(g => g.reason === 'app_restarted')
note(restartGap ? `Restart gap reported: ${restartGap.to_ms - restartGap.from_ms} ms` : 'No audio time was lost across the reload (within frame jitter), so no gap message; the restart is marked by the resumed session_start and a new segment')
check('the restart is explicit, not a fake continuation (resumed: app_restart + new audio segment, lost time reported)', !!resumed && /segments=[2-9]/.test(s1.audio))
check('no cue from before the reload is shown', !s1.lens.cue)
check('no new session was created by the reload', (await sessions()).filter(s => !before.has(s.session_id)).length === 1)

note('Foreground exit, then enter (dev sim_fg_exit / sim_fg_enter: the automation API cannot send these)')
await dev('sim_fg_exit')
await sleep(1500)
await dev('sim_fg_enter')
await sleep(2000)
await shot('3-after-foreground')

await dev('end')
await sleep(2500)
await dev('end')
await sleep(800)
s1 = (await sessions()).find(s => s.session_id === s0.session_id)!
await shot('4-ended')
note(`After End ×2: lens ${JSON.stringify(s1.lens)}`)
note(`Audio: ${s1.audio}; issues ${s1.audioIssues.length}; length check ${JSON.stringify(s1.lengthCheck)}`)
note(`All gaps: ${JSON.stringify(s1.gapsReported)}`)
note(`Messages from the app: ${s1.received.join(', ')}`)
check('exactly one session_end', s1.received.filter(t => t === 'session_end').length === 1)
check('ended once and shows the ended status', s1.ended && s1.lens.status === 'Ended · review on phone')
check('still one session for the whole run', (await sessions()).filter(s => !before.has(s.session_id)).length === 1)
check('no audio continuity issues (seq/offset)', s1.audioIssues.length === 0)

const failed = checks.filter(([, ok]) => !ok).length
writeFileSync(
  `${OUT}report.md`,
  [
    `# G16 session lifecycle in the simulator (${new Date().toISOString()})`,
    '',
    ...lines,
    '',
    '| Check | |',
    '|---|---|',
    ...checks.map(([n, ok]) => `| ${n} | ${ok ? 'PASS' : '**FAIL**'} |`),
    '',
    'Screenshots: `1-before-reload.png`, `2-after-reload.png`, `3-after-foreground.png`, `4-ended.png`.',
    '',
  ].join('\n'),
)
console.log(`[lifecycle] ${checks.length - failed}/${checks.length} checks pass · wrote ${OUT}report.md`)
process.exit(failed ? 1 : 0)
