// T13: the section demo with a REAL Telegram exchange.
//   1. stop the dev bot (`npm run dev` in notes-service): one poller per bot
//   2. npm run demo:telegram            (records the lens; waits for real Telegram)
//   3. npm run demo:telegram:compose    (after phone.json is written: see below)
// The real notes-service runs with the dev bot's token and database; the real
// glasses app runs in Even's simulator, worn by Adhvik (talk-t13). The AI cue
// is the fake gateway's and is labelled simulated. The teammate (Abhi's real
// account) sends a note during speech, edits it and presses Withdraw in
// Telegram. This tool gates each beat on what the service actually saw:
//   note arrives (speech) → pause: shows beside the cue → tap, tap → double tap
//   → the Telegram edit updates the line → Withdraw clears it → End.
// The lens is captured ~10×/s. The teammate's screen is captured separately
// (Telegram Web screenshots with the page clock) into
// tools/demo/out-telegram/phone.json: [{ "file": "<abs path>", "t": <epoch ms> }].
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { startHarness } from '../harness'
import type { ContractMessage } from '../../src/contract/events'

const NS = fileURLToPath(new URL('../../../notes-service/', import.meta.url))
const WORK = fileURLToPath(new URL('./out-telegram/', import.meta.url))
const FRAME_MS = 100
const TALK = 'talk-t13'
const WEARER = 't13-adhvik'
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (l: string) => console.log(`[demo-tg] ${l}`)
const redact = (l: string) => l.replace(/notes_token=[^&\s]+/g, 'notes_token=…').replace(/(start[= ])[\w-]{16,64}/g, '$1…')

rmSync(WORK, { recursive: true, force: true })
mkdirSync(`${WORK}frames`, { recursive: true })

const { loadConfig, loadEnvFile, botIdOf } = await import('../../../notes-service/src/config.ts')
const { startService } = await import('../../../notes-service/src/service.ts')
loadEnvFile(`${NS}.env`)
if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error('notes-service/.env has no TELEGRAM_BOT_TOKEN')
process.env.NOTES_DB ||= `${NS}data/bot-${botIdOf(process.env.TELEGRAM_BOT_TOKEN)}.db`
const config = loadConfig()
const serviceLog: string[] = []
const svc = await startService(config, { log: l => serviceLog.push(redact(l)) })
const api = async (method: string, path: string, body?: unknown) =>
  (await (
    await fetch(`http://127.0.0.1:${svc.port}${path}`, {
      method,
      headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).json()) as Record<string, string>
const status = (msg: string) => writeFileSync(`${WORK}status.txt`, `${new Date().toISOString()} ${msg}\n`)

// The demo talk: Adhvik presents in the glasses, Abhi is the teammate on Telegram.
const put = await api('PUT', `/talks/${TALK}`, {
  title: 'Speaking cues · pitch',
  presenters: [
    { presenter_id: 't13-adhvik', name: 'Adhvik', wears_glasses: true },
    { presenter_id: 't13-abhi', name: 'Abhi', wears_glasses: false },
  ],
})
if (put.error) throw new Error(`could not set up ${TALK}: ${put.error}`)
const mate = () => svc.store.listPairings(TALK).find(p => p.revoked_at === null)
if (!mate()) {
  const inv = await api('POST', `/talks/${TALK}/invites`, { recipient: WEARER, minutes: 15 })
  if (!inv.token) throw new Error(`no invite: ${inv.error}`)
  writeFileSync(`${WORK}invite.txt`, `${inv.url}\n/start ${inv.token}\n`)
  say(`waiting for the teammate to join ${TALK}: /start … (see out-telegram/invite.txt)`)
  status('WAITING FOR JOIN')
  const t0 = Date.now()
  while (!mate() && Date.now() - t0 < 15 * 60_000) await sleep(300)
  if (!mate()) throw new Error('nobody joined')
}
say(`teammate: "${mate()!.display_name}" → ${mate()!.recipient_presenter_id}`)
const APP_TOKEN = (await api('POST', `/talks/${TALK}/app-token`)).app_token

const harness = await startHarness({
  logDir: WORK,
  audioDir: `${WORK}audio`,
  say: l => say(redact(l)),
  gwPort: 8798,
  simPort: 9900,
  appParams: { notes: `ws://localhost:${config.port}/relay`, notes_token: APP_TOKEN, talk: TALK, wearer: WEARER },
})

const events: Array<{ t: number; what: string }> = []
const frames: Array<{ file: string; t: number }> = []
let recording = true
let sessionId = ''
let code = 1
const mark = (what: string) => {
  events.push({ t: Date.now(), what })
  say(`● ${what}`)
  status(what)
}
const gw = (body: Record<string, unknown>) =>
  harness.gw.sendLater(sessionId, { v: 0, msg_id: `t13-${Math.random().toString(36).slice(2)}`, session_id: sessionId, ...body } as unknown as ContractMessage)
const input = (action: 'click' | 'double_click') =>
  fetch(`${harness.simUrl}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
const until = async (what: string, ok: () => boolean, ms = 10 * 60_000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(50)
  }
}
const gwStatus = async () =>
  ((await (await fetch(`${harness.gwHttp}/status`)).json()) as { sessions: Array<{ session_id: string; lens: { cue: string | null; mate: string | null } }> }).sessions
const lens = async () => (await gwStatus()).find(s => s.session_id === sessionId)?.lens

async function capture() {
  for (let k = 0; recording; k++) {
    const t = Date.now()
    try {
      const png = new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/glasses`)).arrayBuffer())
      const file = `frames/${String(k).padStart(5, '0')}.png`
      writeFileSync(`${WORK}${file}`, png)
      frames.push({ file, t })
    } catch {
      /* the simulator is busy for a moment; take the next frame */
    }
    await sleep(Math.max(0, t + FRAME_MS - Date.now()))
  }
}

const checks: Array<{ what: string; pass: boolean; got: string }> = []
/** A beat that didn't happen on the lens stops the take: a demo must never film around a failure. */
const expectLens = async (what: string, ok: (l: { cue: string | null; mate: string | null }) => boolean) => {
  let l = await lens()
  for (let i = 0; i < 60 && !(l && ok(l)); i++) (await sleep(50), (l = await lens()))
  const pass = !!l && ok(l)
  checks.push({ what, pass, got: `cue: ${l?.cue ?? '—'} · teammate: ${l?.mate ?? '—'}` })
  if (!pass) throw new Error(`lens check failed: ${what} (cue: ${l?.cue ?? '—'}, teammate: ${l?.mate ?? '—'})`)
}
/** Session time for pause messages: the app ignores a pause that claims an old time (it's late). */
let sessionStart = 0
const atMs = () => Date.now() - sessionStart

let capturing: Promise<void> = Promise.resolve()
try {
  // A take that was stopped mid-talk leaves a session the app resumes on load (G16). End it: the demo starts fresh.
  if ((await gwStatus()).some(s => !(s as { ended?: boolean }).ended)) {
    say('the app resumed an unfinished session: ending it first')
    await fetch(`${harness.gwHttp}/dev?cmd=end`, { method: 'POST' })
    await sleep(2000)
  }
  const before = new Set((await gwStatus()).map(s => s.session_id))
  await fetch(`${harness.gwHttp}/dev?cmd=start`, { method: 'POST' })
  for (let i = 0; i < 50 && !sessionId; i++) {
    await sleep(100)
    sessionId = (await gwStatus()).find(s => !before.has(s.session_id))?.session_id ?? ''
  }
  if (!sessionId) throw new Error('the app did not start a session')
  sessionStart = Date.now()
  await until('relay', () => svc.health().apps > 0, 10_000)
  await sleep(1200)
  capturing = capture()
  mark('start')
  gw({ type: 'cue_show', cue_id: 'c-1', kind: 'finish', label: 'DECK · SLIDE 4', text: 'First customer · 48 hours', sources: [{ source_id: 'deck', revision: 1, ref: 'slide 4' }], turn_id: 1, recipient_presenter_id: WEARER, priority: 5, simulated: true })
  mark('cue prepared during speech')
  status('READY: send the note now')

  // 1. The real Telegram note arrives while Adhvik speaks: it waits.
  const known = new Set(svc.store.listNotes(sessionId).map(n => n.note_id))
  await until('a Telegram note', () => svc.store.listNotes(sessionId).some(n => !known.has(n.note_id)))
  const note = svc.store.listNotes(sessionId).find(n => !known.has(n.note_id))!
  mark('note arrives during speech')
  await expectLens('During speech: nothing on the lens (cue and note wait)', l => l.cue === null && l.mate === null)
  await sleep(2500)

  // 2. Pause: both lines.
  gw({ type: 'pause_start', pause_id: 'pz-1', at_ms: atMs(), turn_id: 1 })
  mark('pause')
  await expectLens('Pause: the cue and the note, with the sender’s name', l => l.cue === 'First customer · 48 hours' && !!l.mate?.startsWith(`${note.sender_name} · `))
  await sleep(3500)
  await input('click')
  mark('tap 1: cue hidden')
  await expectLens('Tap 1 hides the AI cue; the note stays', l => l.cue === null && !!l.mate)
  await sleep(2500)
  await input('click')
  mark('tap 2: note hidden')
  await expectLens('Tap 2 hides the note', l => l.mate === null)
  await sleep(2500)
  await input('double_click')
  mark('double tap: note back')
  await expectLens('Double tap brings the note back', l => !!l.mate)

  // 3. The teammate edits the Telegram message.
  await until('the edit', () => (svc.store.getNote(note.note_id)?.revision ?? 1) > 1)
  mark('edit arrives')
  const edited = svc.store.getNote(note.note_id)!
  await expectLens('The edit updates the line in place', l => l.mate === `${edited.sender_name} · ${edited.text}`)
  await sleep(2500)

  // 4. Withdraw on the card.
  await until('Withdraw', () => svc.store.getNote(note.note_id)?.state === 'withdrawn')
  mark('withdrawn')
  await expectLens('Withdraw clears the line', l => l.mate === null)
  await sleep(2500)
  gw({ type: 'pause_end', pause_id: 'pz-1', at_ms: atMs() })
  await fetch(`${harness.gwHttp}/dev?cmd=end`, { method: 'POST' })
  mark('end')
  await sleep(1500)
  recording = false
  await capturing

  const states = svc.store.events(note.note_id).map(e => `${e.state} (${e.source})`).join(' → ')
  writeFileSync(
    `${WORK}timeline.json`,
    JSON.stringify({ frames, events, checks, note: { id: note.note_id, sender: note.sender_name, states, chars: note.text.length } }, null, 2),
  )
  writeFileSync(`${WORK}service.log`, serviceLog.join('\n'))
  code = checks.every(c => c.pass) ? 0 : 1
  say(`${checks.filter(c => c.pass).length}/${checks.length} lens checks pass · ${frames.length} frames → out-telegram/timeline.json`)
  say('next: write out-telegram/phone.json, then npm run demo:telegram:compose')
} catch (err) {
  say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
} finally {
  recording = false
  await capturing.catch(() => {})
  status('FINISHED')
  await harness.stop()
  await svc.stop()
}
if (!existsSync(`${WORK}timeline.json`)) code = 1
process.exit(code)
