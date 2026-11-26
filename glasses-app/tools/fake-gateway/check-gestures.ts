// G13 done-when: send every simulator input action and check the intent the
// running app produced (reported over dev_input), during a live session.
// Also records whether a double tap is preceded by a separate click, and the
// delay from the automation POST to the app's handler.
//   npm run gateway -- --sim http://127.0.0.1:9898
//   npx evenhub-simulator 'http://localhost:5173/?autostart=0' --automation-port 9898
//   npm run lens:gestures
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const GW = process.env.GATEWAY_HTTP ?? 'http://localhost:8787'
const SIM = process.env.SIM_URL ?? 'http://127.0.0.1:9898'
const OUT = process.env.EVIDENCE_DIR ? `${process.env.EVIDENCE_DIR.replace(/\/$/, '')}/` : fileURLToPath(new URL('../../../evidence/g13/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

type Input = { kind: string; source: string; wall: number; receivedAt: number; raw: unknown }
const inputs = async (): Promise<Input[]> => ((await (await fetch(`${GW}/status`)).json()) as { inputs: Input[] }).inputs
const gw = (path: string) => fetch(`${GW}${path}`, { method: 'POST' })
const sim = (action: string) =>
  fetch(`${SIM}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })

const CASES: Array<{ action: string; expect: string[] }> = [
  { action: 'click', expect: ['tap'] },
  { action: 'double_click', expect: ['double_tap'] },
  { action: 'up', expect: ['swipe_up'] },
  { action: 'down', expect: ['swipe_down'] },
  { action: 'long_press', expect: ['long_press'] },
  { action: 'long_press_release', expect: ['long_release'] },
]

// A live session, so a double tap means recall (G15) and not the exit dialog.
await gw('/dev?cmd=end')
await sleep(500)
await gw('/dev?cmd=start')
await sleep(1500)

const rows: string[] = []
let failures = 0
for (let round = 1; round <= 3; round++) {
  for (const c of CASES) {
    const before = (await inputs()).length
    const known = new Set((await inputs()).map(i => `${i.wall}:${i.kind}`))
    const sent = Date.now()
    const res = await sim(c.action)
    await sleep(600)
    const got = (await inputs()).filter(i => !known.has(`${i.wall}:${i.kind}`))
    const kinds = got.map(i => i.kind)
    const pass = res.ok && JSON.stringify(kinds) === JSON.stringify(c.expect)
    if (!pass) failures += 1
    const delay = got[0] ? got[0].wall - sent : NaN
    rows.push(`| ${round} | ${c.action} | ${c.expect.join(', ')} | ${kinds.join(', ') || '(none)'} | ${got[0]?.source ?? ''} | ${Number.isNaN(delay) ? '' : `${delay} ms`} | ${pass ? 'PASS' : '**FAIL**'} |`)
    if (round === 1) rows.push(`|   | raw | | \`${JSON.stringify(got[0]?.raw ?? null)}\` | | | |`)
    console.log(`[gestures] r${round} ${c.action}: ${kinds.join(',') || 'none'} ${pass ? 'PASS' : 'FAIL'} (${delay} ms, before=${before})`)
  }
}
await gw('/dev?cmd=end')

const report = [
  `# G13 input adapter: every simulator gesture (${new Date().toISOString()})`,
  '',
  'Each action is POSTed to the simulator automation API during a live session; the app',
  "reports the intent its InputAdapter produced (dev_input). Expect exactly one intent per",
  'action, and no separate tap before a double tap. Delay = automation POST → app handler',
  '(same machine clock).',
  '',
  '| Round | Action | Expected | App produced | Source | Delay | |',
  '|---|---|---|---|---|---|---|',
  ...rows,
  '',
  `**${CASES.length * 3 - failures}/${CASES.length * 3} pass.**`,
  '',
]
writeFileSync(`${OUT}report.md`, report.join('\n'))
console.log(`[gestures] ${CASES.length * 3 - failures}/${CASES.length * 3} pass · wrote ${OUT}report.md`)
process.exit(failures ? 1 : 0)
