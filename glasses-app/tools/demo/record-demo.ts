// G21: record the section demo (scenario 11) in a dedicated Even simulator.
//   npm run demo
// Captures the glasses ~10×/s through the automation API (lens only: no
// desktop and no room audio), checks every expectation, then composes
// evidence/g21/demo.mp4 with captions and a `say` narration
// (tools/demo/compose.py, needs python3 + Pillow + ffmpeg).
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { startHarness, ROOT } from '../harness'
import { loadScenario } from '../fake-gateway/scenario'
import type { ExpectResult } from '../fake-gateway/server'

const OUT = fileURLToPath(new URL('../../../evidence/g21/', import.meta.url))
const WORK = fileURLToPath(new URL('./out/', import.meta.url))
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (l: string) => console.log(`[demo] ${l}`)
const FRAME_MS = 100

rmSync(WORK, { recursive: true, force: true }) // this tool's own scratch output
mkdirSync(`${WORK}frames`, { recursive: true })
mkdirSync(OUT, { recursive: true })

const sc = loadScenario('11')
const harness = await startHarness({ logDir: WORK, audioDir: `${WORK}audio`, say })
let results: ExpectResult[] = []
let code = 1
try {
  const status = async () =>
    ((await (await fetch(`${harness.gwHttp}/status`)).json()) as { sessions: Array<{ session_id: string; ended: boolean; expects: { results: ExpectResult[] } | null }> }).sessions
  const before = new Set((await status()).map(s => s.session_id))
  await fetch(`${harness.gwHttp}/dev?cmd=start`, { method: 'POST' })
  let sessionId = ''
  await (async () => {
    for (let i = 0; i < 40 && !sessionId; i++) {
      await sleep(100)
      sessionId = (await status()).find(s => !before.has(s.session_id))?.session_id ?? ''
    }
  })()
  if (!sessionId) throw new Error('the app did not start a session')
  await sleep(1200) // mic running, lens showing "SIM · Listening"

  const last = sc.lines.at(-1)!.t_ms + 3000
  const frames: Array<{ file: string; t: number }> = []
  const t0 = Date.now()
  await fetch(`${harness.gwHttp}/play?scenario=11`, { method: 'POST' })
  say(`recording ${Math.round(last / 1000)} s…`)
  for (let k = 0; Date.now() - t0 < last; k++) {
    const t = Date.now() - t0
    const png = new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/glasses`)).arrayBuffer())
    const file = `frames/${String(k).padStart(5, '0')}.png`
    writeFileSync(`${WORK}${file}`, png)
    frames.push({ file, t })
    await sleep(Math.max(0, t0 + (k + 1) * FRAME_MS - Date.now()))
  }
  await sleep(500)
  results = (await status()).find(s => s.session_id === sessionId)?.expects?.results ?? []
  // End stops the scenario's timers, so the final state is checked here.
  const final = ((await (await fetch(`${harness.gwHttp}/status`)).json()) as { sessions: Array<{ session_id: string; ended: boolean; lens: Record<string, string | null> }> }).sessions.find(
    s => s.session_id === sessionId,
  )
  const endExpect = { cue: null, mate: null, status: 'Ended · review on phone' }
  const endGot = { cue: final?.lens.cue ?? null, mate: final?.lens.mate ?? null, status: final?.lens.status ?? null }
  results.push({ t_ms: last, pass: !!final?.ended && JSON.stringify(endGot) === JSON.stringify(endExpect), expect: endExpect, got: endGot, note: 'after End' })
  const expected = sc.lines.filter(l => l.kind === 'expect').length + 1
  const passed = results.filter(r => r.pass).length
  say(`${passed}/${expected} expectations pass`)
  for (const r of results.filter(r => !r.pass)) say(`  FAIL t=${r.t_ms} expected ${JSON.stringify(r.expect)} got ${JSON.stringify(r.got)}`)
  code = passed === expected ? 0 : 1

  const captions = sc.lines.flatMap(l => (l.kind === 'caption' ? [{ t: l.t_ms, text: l.text, say: l.say ?? null }] : []))
  const expects = sc.lines.flatMap(l => (l.kind === 'expect' ? [l.t_ms] : []))
  writeFileSync(`${WORK}timeline.json`, JSON.stringify({ frames, captions, expects, durationMs: last }, null, 2))
  const log = await (await fetch(`${harness.gwHttp}/log?session=${sessionId}`)).text()
  writeFileSync(`${OUT}log.txt`, `# 11-demo: ${sc.description}\n${log}`)
} finally {
  await harness.stop()
}

say('composing video…')
execFileSync('python3', [`${ROOT}tools/demo/compose.py`, WORK, OUT], { stdio: 'inherit' })

const fmt = (e: object) => Object.entries(e).map(([k, v]) => `${k}: ${v === null ? '—' : `"${v}"`}`).join('<br>')
writeFileSync(
  `${OUT}report.md`,
  [
    `# G21 section demo (${new Date().toISOString()})`,
    '',
    sc.description,
    '',
    '**[demo.mp4](demo.mp4)**: Even simulator, lens frames captured ~10/s through its automation API. Captions and narration',
    'say the AI cue is simulated, and the lens itself shows `SIM`. The real app runs with the Mac mic; the AI side is the',
    'fake gateway and the teammate notes are replayed (live Telegram arrives in section 2). Stills per step: `step-*.png`.',
    '',
    '| t (ms) | Expected on the lens | Lens showed | |',
    '|---|---|---|---|',
    ...results.map(r => `| ${r.t_ms} | ${fmt(r.expect)} | ${fmt(r.got)} | ${r.pass ? 'PASS' : '**FAIL**'} |`),
    '',
    `**${results.filter(r => r.pass).length}/${sc.lines.filter(l => l.kind === 'expect').length + 1} expectations passed** (the last one, after End, is read from the gateway's status). Session log: [log.txt](log.txt).`,
    '',
  ].join('\n'),
)
say(`${code === 0 ? 'done' : 'FAILED'} · evidence/g21/demo.mp4`)
process.exit(code)
