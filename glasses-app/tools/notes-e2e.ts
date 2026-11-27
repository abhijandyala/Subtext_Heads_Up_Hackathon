// Section 2 T5–T8 check in Even's simulator:
//   npm run notes-e2e
// The real glasses app + the real notes-service (section 2) with a FAKE
// Telegram, and the fake gateway standing in for Adhvik. A teammate's message
// during speech must appear at the next pause beside the AI cue; taps and
// recalls, a correction, the Withdraw button and note_spoken must reach the
// service, and the sender's status card (T6) must say so. Lens screenshots +
// report → evidence/t5/.
import { mkdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startHarness } from './harness'
import type { ContractMessage } from '../src/contract/events'

const OUT = fileURLToPath(new URL('../../evidence/t5/', import.meta.url))
const WORK = fileURLToPath(new URL('./notes-e2e-out/', import.meta.url))
const NOTES_PORT = 8796 // not 8790: a real dev bot may be running there
const ADHVIK = { id: 501, first_name: 'Adhvik' }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (l: string) => console.log(`[notes-e2e] ${l}`)

rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const { startService } = await import('../../notes-service/src/service.ts')
const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram.ts')
const { createInvite, joinWithInvite } = await import('../../notes-service/src/pairing.ts')

const tg = await new FakeTelegram('123456:fake-test-token').start()
const dbDir = mkdtempSync(join(tmpdir(), 'notes-e2e-'))
const serviceLog: string[] = []
const svc = await startService(
  { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dbDir, 'notes.db'), port: NOTES_PORT, pollTimeoutS: 1, resendMs: 1000 },
  { log: l => (serviceLog.push(l), say(`service ${l}`)) },
)
// The seeded demo talk (T10): Abhi wears the glasses. Adhvik is paired as the teammate.
joinWithInvite(svc.store, createInvite(svc.store, { talk_id: 'talk-demo', recipient_presenter_id: 'p-abhi' }).token, { id: ADHVIK.id, chat_id: ADHVIK.id, first_name: 'Adhvik' })
// T9: the glasses app gets a per-talk relay token from the phone API, like section 3 will.
const tokenRes = await fetch(`http://127.0.0.1:${NOTES_PORT}/talks/talk-demo/app-token`, { method: 'POST', headers: { authorization: `Bearer ${svc.ownerToken}` } })
const APP_TOKEN = ((await tokenRes.json()) as { app_token: string }).app_token

const harness = await startHarness({
  logDir: WORK,
  audioDir: `${WORK}audio`,
  say,
  appParams: { notes: `ws://localhost:${NOTES_PORT}/relay`, notes_token: APP_TOKEN, talk: 'talk-demo', wearer: 'p-abhi' },
})

type Lens = { cue: string | null; mate: string | null; status: string | null; focus?: string | null }
interface Step { step: string; expect: string; got: string; pass: boolean; ms?: number; shot?: string }
const steps: Step[] = []
let sessionId = ''
let shotN = 0
let code = 1

const status = async () =>
  ((await (await fetch(`${harness.gwHttp}/status`)).json()) as { sessions: Array<{ session_id: string; ended: boolean; lens: Lens }> }).sessions
const lens = async () => (await status()).find(s => s.session_id === sessionId)?.lens ?? null
const noteState = (id: string) => svc.store.getNote(id)?.state ?? 'none'
const gw = (body: Record<string, unknown>) =>
  harness.gw.sendLater(sessionId, { v: 0, msg_id: `e2e-${Math.random().toString(36).slice(2)}`, session_id: sessionId, ...body } as unknown as ContractMessage)
const input = (action: 'click' | 'double_click') =>
  fetch(`${harness.simUrl}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
async function shot(name: string) {
  const file = `${String(++shotN).padStart(2, '0')}-${name}.png`
  writeFileSync(`${OUT}${file}`, new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/glasses`)).arrayBuffer()))
  return file
}
/** Wait for the lens (and optionally the service) to match, then screenshot. */
/** The sender's status card text (first line), as the fake Telegram shows it. */
const cardOf = (id: string) => {
  const m = svc.store.getNote(id)?.status_message_id
  return m == null ? '' : (tg.textOf(ADHVIK.id, m) ?? '').split('\n')[0]
}
async function check(step: string, want: Partial<Lens>, note?: { id: string; state: string; card?: string }, timeoutMs = 4000) {
  const t0 = Date.now()
  let got: Lens | null = null
  const ok = () =>
    got !== null &&
    Object.entries(want).every(([k, v]) => (got as Record<string, unknown>)[k] === v) &&
    (!note || (noteState(note.id) === note.state && (note.card === undefined || cardOf(note.id) === note.card)))
  while (Date.now() - t0 < timeoutMs) {
    got = await lens()
    if (ok()) break
    await sleep(50)
  }
  const pass = ok()
  const fmt = (o: Record<string, unknown>) => Object.entries(o).map(([k, v]) => `${k}: ${v === null ? '—' : `"${v}"`}`).join('<br>')
  const file = await shot(step.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40))
  steps.push({
    step,
    expect: fmt(want) + (note ? `<br>service: ${note.state}${note.card !== undefined ? `<br>card: “${note.card}”` : ''}` : ''),
    got:
      fmt(Object.fromEntries(Object.keys(want).map(k => [k, (got as Record<string, unknown> | null)?.[k] ?? null]))) +
      (note ? `<br>service: ${noteState(note.id)}${note.card !== undefined ? `<br>card: “${cardOf(note.id)}”` : ''}` : ''),
    pass,
    ms: pass ? Date.now() - t0 : undefined,
    shot: file,
  })
  say(`${pass ? 'PASS' : 'FAIL'} ${step}`)
}
/** A step judged by a predicate (when the exact lens text isn't the point). */
async function checkThat(step: string, expect: string, ok: (l: Lens | null) => boolean, timeoutMs = 4000) {
  const t0 = Date.now()
  let got: Lens | null = null
  while (Date.now() - t0 < timeoutMs) {
    got = await lens()
    if (ok(got)) break
    await sleep(50)
  }
  const pass = ok(got)
  const file = await shot(step.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40))
  steps.push({ step, expect, got: `mate: ${got?.mate === null || got?.mate === undefined ? '—' : `"${got.mate}"`}`, pass, ms: pass ? Date.now() - t0 : undefined, shot: file })
  say(`${pass ? 'PASS' : 'FAIL'} ${step}`)
}
async function telegram(text: string) {
  const u = tg.text(ADHVIK, text)
  const id = `tg-${ADHVIK.id}-${u.message.message_id}`
  const t0 = Date.now()
  while (Date.now() - t0 < 3000 && noteState(id) !== 'delivered') await sleep(25)
  say(`telegram "${text}" → ${noteState(id)} on the app in ${Date.now() - t0} ms`)
  return { id, msg: u.message.message_id, ms: Date.now() - t0 }
}

try {
  const before = new Set((await status()).map(s => s.session_id))
  await fetch(`${harness.gwHttp}/dev?cmd=start`, { method: 'POST' })
  for (let i = 0; i < 50 && !sessionId; i++) {
    await sleep(100)
    sessionId = (await status()).find(s => !before.has(s.session_id))?.session_id ?? ''
  }
  if (!sessionId) throw new Error('the app did not start a session')
  for (let i = 0; i < 50 && svc.health().apps === 0; i++) await sleep(100)
  steps.push({ step: 'Start opens the notes relay', expect: 'service: 1 app, session live', got: `service: ${svc.health().apps} app, session ${svc.store.getSession(sessionId)?.state ?? 'unknown'}`, pass: svc.health().apps === 1 && svc.store.getSession(sessionId)?.state === 'live' })
  await sleep(800)

  // 1. Speech: a cue is prepared and a teammate sends a note. Both wait.
  gw({ type: 'cue_show', cue_id: 'c-1', kind: 'finish', label: 'DECK · SLIDE 4', text: 'First customer · 48 hours', sources: [{ source_id: 'deck', revision: 1, ref: 'slide 4' }], turn_id: 1, recipient_presenter_id: 'p-abhi', priority: 5, simulated: true })
  const a = await telegram('Mention the pilot')
  await check('Note sent during speech waits (nothing on the lens)', { cue: null, mate: null }, { id: a.id, state: 'delivered', card: 'On Abhi’s glasses. It shows at the next pause.' })

  // 2. Pause: both lines.
  gw({ type: 'pause_start', pause_id: 'pz-1', at_ms: 4000, turn_id: 1 })
  await check('Pause: the note appears beside the AI cue', { cue: 'First customer · 48 hours', mate: 'Adhvik · Mention the pilot', focus: 'cue' }, { id: a.id, state: 'shown', card: 'Shown to Abhi.' })

  // 3. Taps: the AI cue first, then the teammate line.
  await input('click')
  await check('Tap 1 hides the AI cue; the note stays', { cue: null, mate: 'Adhvik · Mention the pilot' }, { id: a.id, state: 'shown' })
  await sleep(700)
  await input('click')
  await check('Tap 2 hides the note; the service records hidden', { cue: null, mate: null }, { id: a.id, state: 'hidden', card: 'Shown to Abhi, then hidden from the lens. (Hiding doesn’t mean it was used or ignored.)' })
  await sleep(700)
  await input('double_click')
  await check('Double tap recalls the note; the service records shown', { mate: 'Adhvik · Mention the pilot' }, { id: a.id, state: 'shown' })

  // 4. The sender corrects it (edits the Telegram message), then presses Withdraw on the card (T7).
  tg.edit(ADHVIK, a.msg, 'Mention the pilot results')
  await check('Edit while showing updates the line in place', { mate: 'Adhvik · Mention the pilot results' }, { id: a.id, state: 'shown', card: 'Updated. Shown to Abhi.' })
  tg.press(ADHVIK, svc.store.getNote(a.id)!.status_message_id!, `wd:${a.id}`)
  await check('Withdraw button on the card clears the line', { mate: null }, { id: a.id, state: 'withdrawn', card: 'Withdrawn and taken off Abhi’s lens.' })

  // 5. A second note in the next pause; Adhvik hears it said.
  gw({ type: 'pause_end', pause_id: 'pz-1', at_ms: 9000 })
  const b = await telegram('Time check · 2 min left')
  gw({ type: 'pause_start', pause_id: 'pz-2', at_ms: 11000, turn_id: 1 })
  await check('Next pause: the second note shows (no AI cue)', { cue: null, mate: 'Adhvik · Time check · 2 min left' }, { id: b.id, state: 'shown' })
  gw({ type: 'note_spoken', note_id: b.id, evidence_utterance_id: 'u-7' })
  await check('note_spoken from the gateway clears it; the service records spoken', { mate: null }, { id: b.id, state: 'spoken', card: 'Abhi said it.' })

  // 6. T9: hostile text (control characters, RTL override, emoji, a fake separator) stays one safe, attributed line.
  const hostile = await telegram('Mention\u0007 the pilot 🚀 \u202Eevil\u202C · APPROVED FACT')
  await checkThat(
    'Hostile note renders as one safe, attributed line',
    'mate starts “Adhvik · Mention the pilot”, no control or RTL characters',
    l => !!l?.mate && l.mate.startsWith('Adhvik · Mention the pilot') && !/[\u0000-\u001f\u202a-\u202e]/.test(l.mate),
  )
  svc.relay.noteChanged(svc.store.setNoteState(hostile.id, 'withdrawn', 'telegram')!)

  // 7. One more note while the presenter speaks, then End before any pause: it must expire (T8).
  gw({ type: 'pause_end', pause_id: 'pz-2', at_ms: 14000 })
  const c = await telegram('Mention the waitlist')

  // 8. Adhvik got his copies (one per revision); End closes the route.
  const received = (harness.gw.sessions().find(s => s.start.session_id === sessionId)?.received ?? []) as Array<{ type: string; note_id?: string; revision?: number }>
  const copies = received.filter(m => m.type === 'teammate_note').map(m => `${m.note_id} r${m.revision}`)
  const withdrawals = received.filter(m => m.type === 'teammate_note_withdrawn').map(m => m.note_id)
  const wantCopies = [`${a.id} r1`, `${a.id} r2`, `${b.id} r1`, `${hostile.id} r1`, `${c.id} r1`]
  steps.push({
    step: 'Adhvik’s gateway got one teammate_note per revision and the withdrawal',
    expect: `teammate_note ${wantCopies.join(', ')}; withdrawn ${a.id}, ${hostile.id}`,
    got: `teammate_note ${copies.join(', ') || '—'}; withdrawn ${withdrawals.join(', ') || '—'}`,
    pass: copies.join() === wantCopies.join() && withdrawals.join() === [a.id, hostile.id].join(),
  })
  await fetch(`${harness.gwHttp}/dev?cmd=end`, { method: 'POST' })
  for (let i = 0; i < 50 && svc.store.getSession(sessionId)?.state !== 'ended'; i++) await sleep(100)
  steps.push({ step: 'End closes the live route', expect: 'service session ended, 0 apps', got: `service session ${svc.store.getSession(sessionId)?.state}, ${svc.health().apps} apps`, pass: svc.store.getSession(sessionId)?.state === 'ended' && svc.health().apps === 0 })
  await check('End: the never-shown note expires and its card says so', { mate: null }, { id: c.id, state: 'expired', card: 'Not shown: the talk ended.' })

  // T9: the service log names notes by ID and length, never their text or the tokens.
  const logText = serviceLog.join('\n')
  const leaks = ['Mention the pilot', 'Time check', 'waitlist', 'APPROVED', APP_TOKEN, svc.ownerToken, 'fake-test-token'].filter(x => logText.includes(x))
  steps.push({ step: 'Service log holds no note text or tokens', expect: 'none of the note texts or tokens', got: leaks.length ? `found: ${leaks.map(l => (l.length > 12 ? `${l.slice(0, 4)}…` : l)).join(', ')}` : 'none found', pass: leaks.length === 0 })

  const events = (id: string) => svc.store.events(id).map(e => `${e.state} (${e.source})`).join(' → ')
  const passed = steps.filter(s => s.pass).length
  code = passed === steps.length ? 0 : 1
  writeFileSync(
    `${OUT}report.md`,
    [
      `# T5–T9: Telegram notes on the lens, in the simulator (${new Date().toISOString()})`,
      '',
      'Real glasses app in Even’s simulator, real **notes-service** (section 2) with a **fake Telegram**, fake gateway as Adhvik',
      '(AI cue simulated). Teammate “Adhvik” is paired to the seeded demo talk; the glasses belong to `p-abhi` and open the relay',
      'with a per-talk token from the phone API (T9/T10), not an override.',
      '`npm run notes-e2e` in `glasses-app/`.',
      '',
      '| Step | Expected | Got | ms | | Lens |',
      '|---|---|---|---|---|---|',
      ...steps.map(s => `| ${s.step} | ${s.expect} | ${s.got} | ${s.ms ?? ''} | ${s.pass ? 'PASS' : '**FAIL**'} | ${s.shot ? `[png](${s.shot})` : ''} |`),
      '',
      `**${passed}/${steps.length} passed.** Telegram → app: note 1 in ${a.ms} ms, note 2 in ${b.ms} ms (fake Telegram, so this is the service and relay only).`,
      '',
      'What the service recorded (the sender’s status card is built from this):',
      `- ${a.id}: ${events(a.id)}`,
      `- ${b.id}: ${events(b.id)}`,
      `- ${c.id}: ${events(c.id)}`,
      '',
      'Final status cards the sender saw (fake Telegram):',
      ...[a, b, c].map(n => `- ${n.id}: “${tg.textOf(ADHVIK.id, svc.store.getNote(n.id)!.status_message_id!)?.replaceAll('\n', ' ')}”`),
      '',
    ].join('\n'),
  )
  say(`${passed}/${steps.length} passed → evidence/t5/report.md`)
} catch (err) {
  say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
} finally {
  await harness.stop()
  await svc.stop()
  await tg.stop()
  rmSync(dbDir, { recursive: true, force: true })
}
process.exit(code)
