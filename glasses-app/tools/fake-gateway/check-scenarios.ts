// G12 done-when (simulator half): play scenarios through the running app in
// the simulator, let the fake gateway check every `expect` line against what
// the app reports on the lens. Each scenario gets a folder with a glasses
// screenshot after every step (NN-tTTTTT-kind.png) and the session's log.
// EVIDENCE_DIR overrides the output folder (used by npm run sim-test).
//   npm run gateway -- --sim http://127.0.0.1:9898
//   npx evenhub-simulator 'http://localhost:5173/?autostart=0' --automation-port 9898
//   npm run lens:scenarios [-- 1 2 3]      (default: 1–6, 9, 10)
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadScenario } from './scenario'
import type { ExpectResult } from './server'

const GW = process.env.GATEWAY_HTTP ?? 'http://localhost:8786'
const SIM = process.env.SIM_URL ?? 'http://127.0.0.1:9898'
const OUT = process.env.EVIDENCE_DIR ? `${process.env.EVIDENCE_DIR.replace(/\/$/, '')}/` : fileURLToPath(new URL('../../../evidence/g12/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const refs = process.argv.slice(2).length ? process.argv.slice(2) : ['1', '2', '3', '4', '5', '6', '9', '10']
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

type Status = {
  sessions: Array<{
    session_id: string
    ended: boolean
    expects: { scenario: string; run: string; results: ExpectResult[] } | null
    audio: string
    audioIssues: unknown[]
    gapsReported: unknown[]
    resumes: string[]
    lengthCheck: { diffMs: number } | null
  }>
}
const status = async (): Promise<Status> => (await fetch(`${GW}/status`)).json() as Promise<Status>
const post = async (path: string) => {
  const res = await fetch(`${GW}${path}`, { method: 'POST' })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`)
  return res.json()
}

/** End whatever is running and start a fresh session, so each scenario starts clean. */
async function freshSession(): Promise<string> {
  const before = new Set((await status()).sessions.map(s => s.session_id))
  await post('/dev?cmd=end')
  await sleep(600)
  await post('/dev?cmd=start')
  for (let i = 0; i < 40; i++) {
    await sleep(100)
    const s = (await status()).sessions.find(x => !before.has(x.session_id) && !x.ended)
    if (s) return s.session_id
  }
  throw new Error('app did not start a session (is the simulator on the app page?)')
}

const report: string[] = [
  `# G12/G14 cue rules and gestures in the simulator (${new Date().toISOString()})`,
  '',
  'Each scenario runs in a fresh session of the real app in the Even simulator. The fake',
  'gateway plays the scenario (gestures go to the simulator), and at every `expect` line',
  'compares it with what the app reports the glasses show (`dev_lens`, sent after each',
  'lens write). A screenshot of the glasses is taken at the same moment.',
  '',
]
let failures = 0
let total = 0

for (const ref of refs) {
  const sc = loadScenario(ref)
  const sessionId = await freshSession()
  await sleep(300)
  const t0 = Date.now()
  await post(`/play?scenario=${sc.id}`)
  // A screenshot after every step: at the moment of an expect, ~250 ms after anything else.
  const dir = `${sc.id}-${sc.name}/`
  mkdirSync(`${OUT}${dir}`, { recursive: true })
  const shotName = new Map<number, string>()
  const shots = sc.lines.filter(l => l.kind !== 'caption').map((line, i) => {
    const kind = line.kind === 'message' ? line.msg.type : line.kind === 'gesture' ? `gesture-${line.gesture}` : line.kind === 'dev' ? `dev-${line.cmd}` : line.kind
    const name = `${dir}${String(i + 1).padStart(2, '0')}-t${String(line.t_ms).padStart(5, '0')}-${kind}.png`
    if (line.kind === 'expect') shotName.set(line.t_ms, name)
    return (async () => {
      await sleep(Math.max(0, t0 + line.t_ms + (line.kind === 'expect' ? 40 : 250) - Date.now()))
      const png = new Uint8Array(await (await fetch(`${SIM}/api/screenshot/glasses`)).arrayBuffer())
      writeFileSync(`${OUT}${name}`, png)
    })()
  })
  await Promise.all(shots)
  await sleep(Math.max(0, t0 + sc.lines.at(-1)!.t_ms + 500 - Date.now()))
  const s = (await status()).sessions.find(x => x.session_id === sessionId)
  const results = s?.expects?.results ?? []
  const expected = sc.lines.filter(l => l.kind === 'expect').length
  const failed = results.filter(r => !r.pass).length + (expected - results.length)
  failures += failed
  total += expected
  console.log(`[scenarios] ${sc.id}-${sc.name}: ${results.length - results.filter(r => !r.pass).length}/${expected} expects pass`)
  report.push(`## ${sc.id}-${sc.name}`, '', sc.description, '', '| t (ms) | Expected | Lens showed | | Screenshot |', '|---|---|---|---|---|')
  for (const r of results) {
    const fmt = (e: object) => Object.entries(e).map(([k, v]) => `${k}: ${v === null ? '—' : `"${v}"`}`).join('<br>')
    const png = shotName.get(r.t_ms) ?? ''
    report.push(`| ${r.t_ms} | ${fmt(r.expect)} | ${fmt(r.got)} | ${r.pass ? 'PASS' : '**FAIL**'} | [png](${png}) |`)
    if (!r.pass) console.log(`[scenarios]   FAIL t=${r.t_ms} expected ${JSON.stringify(r.expect)} got ${JSON.stringify(r.got)}`)
  }
  if (results.length < expected) report.push(`| | ${expected - results.length} expect(s) never evaluated | | **FAIL** | |`)
  if (sc.lines.some(l => l.kind === 'outage')) {
    await post('/dev?cmd=end')
    await sleep(1500)
    const after = (await status()).sessions.find(x => x.session_id === sessionId)
    const line = `Audio: ${after?.audio} · resumes: ${JSON.stringify(after?.resumes)} · gaps reported: ${JSON.stringify(after?.gapsReported)} · issues: ${after?.audioIssues.length} · length diff: ${after?.lengthCheck?.diffMs ?? '?'} ms`
    console.log(`[scenarios]   ${line}`)
    report.push('', line)
    if (!after || after.resumes.length === 0 || after.audioIssues.length > 0) failures += 1
  }
  const log = await (await fetch(`${GW}/log?session=${sessionId}`)).text()
  writeFileSync(`${OUT}${dir}log.txt`, `# ${sc.id}-${sc.name}: ${sc.description}\n${log}`)
  report.push('', `Every step: [${dir}](${dir}) (screenshots + log.txt)`, '')
}
await post('/dev?cmd=end').catch(() => {})
report.push(`**${total - failures}/${total} expects passed.**`, '')
writeFileSync(`${OUT}report.md`, report.join('\n'))
console.log(`[scenarios] ${total - failures}/${total} passed · wrote ${OUT}report.md`)
process.exit(failures ? 1 : 0)
