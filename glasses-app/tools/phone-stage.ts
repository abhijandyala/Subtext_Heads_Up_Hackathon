// P9: the phone screens, driven by TAPS in Even's simulator WebView, checked step by step.
//   npm run phone-stage            (also the "Phone screens" stage of npm run sim-test)
// Its own notes-service (fake Telegram, temp database, :8796) and harness (fake gateway :8799,
// simulator :9902). The fake gateway's /prep stand-in is the assistant (simulated, labelled so).
// Each tap goes through a dev hook (`tap:<label>`: the app presses the visible button or link with
// that label); the app then reports the phone screen's text, which each step checks, and a WebView
// screenshot is saved. The path: talks → material (sample deck through pdf.js in the WebView, the
// sample script) → outline → a conflict decided with Use and Confirm → team → Start → Live → End
// (two taps) → the review. Report and screenshots → $EVIDENCE_DIR (default evidence/p9/).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startHarness } from './harness'

const OUT = (process.env.EVIDENCE_DIR ?? fileURLToPath(new URL('../../evidence/p9/', import.meta.url))).replace(/\/?$/, '/')
const WORK = fileURLToPath(new URL('./phone-stage-out/', import.meta.url))
const PORT = 8796
const GW_PORT = 8799
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (l: string) => console.log(`[phone-stage] ${l}`)

rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const { startService } = await import('../../notes-service/src/service.ts')
const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
const tg = await new FakeTelegram('123456:fake-test-token').start()
const dbDir = mkdtempSync(join(tmpdir(), 'phone-stage-'))
const svc = await startService(
  { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dbDir, 'n.db'), port: PORT, pollTimeoutS: 1, prepUrl: `ws://localhost:${GW_PORT}/prep` },
  { log: () => {} },
)
const harness = await startHarness({
  logDir: WORK,
  audioDir: `${WORK}audio`,
  say,
  gwPort: GW_PORT,
  simPort: 9902,
  appParams: { service: `http://localhost:${PORT}`, phone_token: svc.ownerToken, talk: 'talk-demo', wearer: 'p-abhi' },
})
const gw = harness.gwHttp

interface Step { step: string; expect: string; got: string; pass: boolean; shot?: string }
const steps: Step[] = []
let n = 0
const dev = (cmd: string) => fetch(`${gw}/dev?cmd=${encodeURIComponent(cmd)}`, { method: 'POST' })
async function screen(): Promise<{ hash: string; text: string }> {
  await dev('phone_report')
  await sleep(400)
  return ((await (await fetch(`${gw}/phone`)).json()) as { hash: string; text: string } | null) ?? { hash: '', text: '' }
}
async function shot(name: string) {
  const file = `${String(++n).padStart(2, '0')}-${name}.png`
  writeFileSync(`${OUT}${file}`, new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/webview`)).arrayBuffer()))
  return file
}
/** Wait until the screen says what `ok` wants (or time runs out). */
async function until(ok: (s: { hash: string; text: string }) => boolean, ms: number) {
  const t0 = Date.now()
  let s = await screen()
  while (!ok(s) && Date.now() - t0 < ms) {
    await sleep(500)
    s = await screen()
  }
  return s
}
async function check(step: string, expect: string, action: () => Promise<unknown>, ok: (s: { hash: string; text: string }) => boolean, ms = 4000, name?: string) {
  await action()
  const s = await until(ok, ms)
  const pass = ok(s)
  const line = (s.text.split('\n').map(l => l.trim()).filter(Boolean).find(l => !/^(Speaking Cues|Subtext|Laptop ✓|AI ✓|AI \(simulated\)|‹ .*)$/.test(l)) ?? '').slice(0, 90)
  const refusal = pass ? '' : (s.text.split('\n').find(l => /couldn’t|can’t|isn’t connected/i.test(l)) ?? '').trim().slice(0, 120)
  steps.push({ step, expect, got: `${s.hash || '#/'} · “${line}”${refusal ? ` · says: “${refusal}”` : ''}`, pass, shot: name ? await shot(name) : undefined })
  if (!pass) {
    // What the app was doing: its console, for the report.
    const log = await (await fetch(`${harness.simUrl}/api/console`).catch(() => null))?.text().catch(() => '')
    if (log) writeFileSync(`${OUT}console-at-${step.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.txt`, log.slice(-20_000))
  }
  say(`${pass ? 'PASS' : 'FAIL'} ${step}`)
}
const tap = (label: string) => () => dev(`tap:${label}`)
const route = (hash: string) => () => dev(`route:${hash}`)
let code = 1

try {
  await check('Talks', 'the talk list, the phone set up from the link', route('#/'), s => s.text.includes('Your talks') && s.text.includes('Speaking cues · pitch'), 6000, 'talks')
  await check('Open the talk', 'its Material tab', tap('Speaking cues · pitch'), s => /#\/talk\/talk-demo/.test(s.hash) && /Upload a file/i.test(s.text), 4000)
  await check('Sample deck', 'the PDF read by pdf.js inside the WebView: 7 slides, one image only, one empty', route('#/talk/talk-demo/add/sample-deck'), s => s.text.includes('7 slides: 5 with text, 1 image only, 1 empty'), 15000, 'sample-deck')
  await check('Back, then the sample script', 'the script saved as paragraphs', async () => (await tap('‹ Material')(), await sleep(1200), await route('#/talk/talk-demo/add/sample-script')()), s => /\/source\//.test(s.hash) && s.text.includes('Saved.') && s.text.includes('para 1') && /your notes/i.test(s.text), 8000)
  await check('“What AI knows”', 'the outline from the (simulated) assistant', async () => (await tap('‹ Material')(), await sleep(1200), await tap('AI knows')()), s => /\d+ points? in \d+ sections?/.test(s.text), 15000, 'outline')
  await check('“Conflicts”', 'the 13 vs 30 conflict, unresolved', tap('Conflicts'), s => /unresolved/i.test(s.text) && s.text.includes('Use 30'), 6000, 'conflict')
  await check('Tap “Use 30”', 'a read-back before anything is saved', tap('Use 30'), s => /Use 30\b.*in this talk\?/s.test(s.text) && s.text.includes('Confirm'), 4000)
  await check('Tap “Confirm”', 'the decision, with its status', tap('Confirm'), s => s.text.includes('Using 30'), 8000, 'decided')
  await check('“Team”', 'who presents, timing, teammates, conflicts in Telegram', tap('Team'), s => /Who presents/i.test(s.text) && /Teammates on Telegram/i.test(s.text), 6000, 'team')
  const gwSessions = async () => ((await (await fetch(`${gw}/status`)).json()) as { sessions: Array<{ session_id: string; ended: boolean }> }).sessions
  const before = new Set((await gwSessions()).map(x => x.session_id))
  await check('Before you start → “Start now”', 'a session starts from the phone’s own button', async () => {
      await route('#/talk/talk-demo/before-start')()
      await until(x => x.text.includes('Start now'), 8000) // the screen is drawn before it's tapped
      await tap('Start now')()
    }, s => s.hash === '#/live' && /On the lens now/i.test(s.text), 30000, 'live') // the simulator's mic can take ~10 s to deliver audio
  const sid = (await gwSessions()).find(x => !before.has(x.session_id))?.session_id ?? ''
  steps.push({ step: 'The session is live on the gateway', expect: 'session_start from the phone’s Start', got: sid || 'none', pass: !!sid })
  await sleep(3000)
  await check('Tap “End”', 'it asks for a second tap (no accidental End)', tap('End'), s => s.text.includes('Tap again to end the talk'), 3000)
  await check('Tap it again', 'the talk ends and the review opens', tap('Tap again to end the talk'), s => /#\/review\//.test(s.hash) && /Transcript|isn’t ready yet/i.test(s.text), 20000, 'review')
  const ok = steps.every(x => x.pass)
  writeFileSync(
    `${OUT}README.md`,
    [
      `# P9: the phone screens, by taps in Even's simulator: ${ok ? 'PASS' : 'FAIL'}`,
      '',
      `\`npm run phone-stage\` (${new Date().toISOString()}). Every step is a tap on a visible button or link in the simulator's WebView (a dev hook presses it by its label); the app then reports the screen's text, which the step checks. The assistant is the fake gateway's stand-in (simulated, labelled). Screenshots are the WebView.`,
      '',
      '| | Step | Expect | Got | Screen |',
      '|---|---|---|---|---|',
      ...steps.map(x => `| ${x.pass ? '✓' : '✗'} | ${x.step} | ${x.expect} | ${x.got.replace(/\|/g, '/')} | ${x.shot ? `[${x.shot}](${x.shot})` : ''} |`),
      '',
    ].join('\n'),
  )
  say(`${steps.filter(x => x.pass).length}/${steps.length} checks pass → README.md`)
  code = ok ? 0 : 1
} catch (err) {
  say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
} finally {
  await harness.stop()
  await svc.stop()
  await tg.stop()
  rmSync(dbDir, { recursive: true, force: true })
  process.exit(code)
}
