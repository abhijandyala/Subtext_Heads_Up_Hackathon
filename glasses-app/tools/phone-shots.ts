// Section 3 evidence: the phone screens inside Even's official simulator
// (its real WebView, /api/screenshot/webview), plus the WebView probe there.
//   npm run phone-shots            → evidence/p0/
// Self-contained: its own notes-service (fake Telegram, temp database, port
// 8796) relaying prep to this harness's fake gateway (simulated assistant).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startHarness } from './harness'

const OUT = (process.env.EVIDENCE_DIR ?? fileURLToPath(new URL('../../evidence/p0/', import.meta.url))).replace(/\/?$/, '/')
const WORK = fileURLToPath(new URL('./phone-shots-out/', import.meta.url))
const PORT = 8796
const GW_PORT = 8798
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (l: string) => console.log(`[phone-shots] ${l}`)

rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const { startService } = await import('../../notes-service/src/service.ts')
const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
const tg = await new FakeTelegram('123456:fake-test-token').start()
const dbDir = mkdtempSync(join(tmpdir(), 'phone-shots-'))
const svc = await startService(
  { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dbDir, 'n.db'), port: PORT, pollTimeoutS: 1, prepUrl: `ws://localhost:${GW_PORT}/prep` },
  { log: l => say(`service ${l}`) },
)
const api = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return res.status === 204 ? null : ((await res.json()) as Record<string, any>)
}

// The demo material (synthetic): a deck with an unreadable slide, and a script that disagrees with slide 3.
await api('POST', '/talks/talk-demo/sources', {
  source_id: 'deck',
  name: 'Pitch deck.pdf',
  format: 'pdf',
  units: [
    { ref: 'slide 1', kind: 'slide', text: 'Speaking cues for Even G2', readable: true },
    { ref: 'slide 2', kind: 'slide', text: 'The problem. A question changes the order and the speaker loses their place.', readable: true },
    { ref: 'slide 3', kind: 'slide', text: 'Traction. 13 paying customers this month.', readable: true },
    { ref: 'slide 4', kind: 'slide', text: 'First customer within 48 hours at $30 per month.', readable: true },
    { ref: 'slide 5', kind: 'slide', text: '', readable: false },
    { ref: 'slide 6', kind: 'slide', text: 'The ask. Two introductions to schools that run debate clubs.', readable: true },
  ],
})
await api('POST', '/talks/talk-demo/sources', {
  source_id: 'script',
  name: 'Script',
  format: 'text',
  units: [
    { ref: 'para 1', kind: 'paragraph', text: 'We help speakers keep their place when a question changes the order.', readable: true },
    { ref: 'para 6', kind: 'paragraph', text: 'Today we have 30 paying customers this month.', readable: true },
  ],
})

const harness = await startHarness({
  logDir: WORK,
  audioDir: `${WORK}audio`,
  say,
  gwPort: GW_PORT,
  simPort: 9900,
  appParams: { service: `http://localhost:${PORT}`, phone_token: svc.ownerToken, talk: 'talk-demo', wearer: 'p-abhi' },
})

const shots: Array<{ file: string; route: string; what: string }> = []
let code = 1
try {
  for (let i = 0; i < 100 && (await api('GET', '/talks/talk-demo/prep'))!.pending; i++) await sleep(100)
  const routes: Array<[string, string, number]> = [
    ['#/', 'Talk list (the glasses’ talk is marked)', 1500],
    ['#/talk/talk-demo/material', 'Material: two sources, one unreadable slide, previews', 1500],
    ['#/talk/talk-demo/outline', 'What the AI knows: sections from the simulated assistant', 1500],
    ['#/talk/talk-demo/conflicts', 'Conflicts: 13 (slide 3) vs 30 (script ¶6)', 1500],
    ['#/talk/talk-demo/team', 'Team: who wears the glasses, no time limit', 1500],
    ['#/probe', 'Phone check, run inside the simulator’s WebView', 5000],
  ]
  for (const [route, what, wait] of routes) {
    await fetch(`${harness.gwHttp}/dev?cmd=${encodeURIComponent(`route:${route}`)}`, { method: 'POST' })
    await sleep(wait)
    const file = `${String(shots.length + 1).padStart(2, '0')}-${route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'talks'}.png`
    writeFileSync(`${OUT}${file}`, new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/webview`)).arrayBuffer()))
    shots.push({ file, route, what })
    say(`shot ${file}`)
  }
  const probe = (await api('GET', '/probe')) as { env: Record<string, string>; checks: Array<{ name: string; result: string; detail: string }> } | null
  writeFileSync(`${OUT}probe-simulator.json`, JSON.stringify(probe, null, 2))
  writeFileSync(
    `${OUT}README.md`,
    [
      `# P0: the phone shell in Even’s simulator (${new Date().toISOString()})`,
      '',
      'The phone screens are the same page as the glasses app. These are screenshots of the simulator’s own WebView',
      '(`/api/screenshot/webview`), with a notes-service on a fake Telegram, and the fake gateway standing in for',
      'Adhvik’s prep (every result it sends is marked simulated, and the screens say so). `npm run phone-shots` in `glasses-app/`.',
      '',
      '| Screen | What it shows |',
      '|---|---|',
      ...shots.map(s => `| [${s.route}](${s.file}) | ${s.what} |`),
      '',
      '## WebView probe, inside the simulator',
      probe ? `${probe.env.user_agent} · origin ${probe.env.origin} · ${probe.env.viewport}` : 'No report arrived.',
      '',
      '| Check | Result | Detail |',
      '|---|---|---|',
      ...(probe?.checks ?? []).map(c => `| ${c.name} | ${c.result} | ${c.detail} |`),
      '',
      'Not checked here: whether the Even app on a real phone opens a file picker. The simulator is a desktop WebView, so',
      'run the phone check on a real phone (setup: `npm run phone-setup` in notes-service, then Phone check) before',
      'relying on PDF upload inside the Even app. Pasted text works everywhere.',
      '',
    ].join('\n'),
  )
  code = probe && shots.length === routes.length ? 0 : 1
  say(`${shots.length} screens → evidence/p0/README.md`)
} catch (err) {
  say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
} finally {
  await harness.stop()
  await svc.stop()
  await tg.stop()
  rmSync(dbDir, { recursive: true, force: true })
}
process.exit(code)
