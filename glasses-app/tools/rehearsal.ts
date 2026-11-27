// T12: a rehearsal with REAL Telegram, and honest latency numbers.
//   1. stop the dev bot (`npm run dev` in notes-service): one poller per bot
//   2. npm run rehearsal -- [--notes 20] [--minutes 15] [--client "Telegram Web"]
// Runs the real notes-service with the dev bot's token and database, the real
// glasses app in Even's simulator, and the fake gateway as Adhvik's side. The
// talk alternates 8 s of speech and 6 s of pause, so some notes arrive during
// speech (they wait) and some during a pause (they show at once). A real
// teammate account sends the notes. Each note is timed through every stage;
// the report holds note IDs, lengths and times, never note text.
// Finish early: touch tools/rehearsal-out/stop. Report → evidence/t12/.
// --fake: a dry run of this tool on the fake Telegram with a scripted teammate
// (temporary database, report in tools/rehearsal-out/fake-report/). Not evidence.
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { startHarness } from './harness'
import type { ContractMessage } from '../src/contract/events'

const { values: args } = parseArgs({
  options: {
    notes: { type: 'string', default: '20' },
    minutes: { type: 'string', default: '15' },
    client: { type: 'string', default: 'not recorded' },
    fake: { type: 'boolean', default: false },
  },
})
const FAKE = args.fake
const WANT = Number(args.notes)
const NS = fileURLToPath(new URL('../../notes-service/', import.meta.url))
const WORK = fileURLToPath(new URL('./rehearsal-out/', import.meta.url))
const OUT = FAKE ? `${WORK}fake-report/` : fileURLToPath(new URL('../../evidence/t12/', import.meta.url))
const STOP = `${WORK}stop`
const SPEECH_MS = 8000
const PAUSE_MS = 6000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const toolLog: string[] = []
/** Tokens never reach the published log: the relay token and the invite code. */
const redact = (l: string) => l.replace(/notes_token=[^&\s]+/g, 'notes_token=…').replace(/(start[= ])[\w-]{16,64}/g, '$1…')
const say = (l: string) => {
  const line = `${new Date().toISOString().slice(11, 23)} ${redact(l)}`
  toolLog.push(line)
  console.log(`[rehearsal] ${l}`)
}

rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const { loadConfig, loadEnvFile, botIdOf } = await import('../../notes-service/src/config.ts')
const { startService } = await import('../../notes-service/src/service.ts')
type TimingEvent = import('../../notes-service/src/service.ts').TimingEvent

let fakeTg: { stop(): Promise<unknown> } | null = null
let fakeMate: ((n: number) => void) | null = null
if (FAKE) {
  const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
  const { Teammate } = await import('../../notes-service/tools/fake-telegram/teammate.ts')
  const tg = await new FakeTelegram('123456:fake-test-token').start()
  fakeTg = tg
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '123456:fake-test-token', TELEGRAM_API_ROOT: tg.url, NOTES_DB: `${WORK}fake.db`, NOTES_PORT: '8796', NOTES_POLL_TIMEOUT_S: '1' })
  const t = new Teammate(tg, { id: 501, first_name: 'Adhvik' })
  fakeMate = n => void t.say(`dry-run note ${n}`)
  // Join as soon as an invite appears in the tool's own scratch.
  void (async () => {
    while (!existsSync(`${WORK}invite.txt`)) await sleep(200)
    const { readFileSync } = await import('node:fs')
    t.open(readFileSync(`${WORK}invite.txt`, 'utf8').split('/start ')[1].trim())
    await sleep(500)
    t.join()
  })()
} else {
  loadEnvFile(`${NS}.env`)
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error('notes-service/.env has no TELEGRAM_BOT_TOKEN')
  process.env.NOTES_DB ||= `${NS}data/bot-${botIdOf(process.env.TELEGRAM_BOT_TOKEN)}.db` // the dev bot's own database
}
const config = loadConfig()
const timings: TimingEvent[] = []
const serviceLog: string[] = []
const svc = await startService(config, {
  log: l => {
    serviceLog.push(`${new Date().toISOString().slice(11, 23)} ${redact(l)}`)
    appendFileSync(`${WORK}service.log`, `${l}\n`)
  },
  timing: e => timings.push(e),
})
const bot = svc.health().bot
say(`${bot} polling (${FAKE ? 'FAKE Telegram: dry run' : 'real Telegram'})`)
const api = async (path: string, body?: unknown) =>
  (await (
    await fetch(`http://127.0.0.1:${svc.port}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).json()) as Record<string, string>
const status = (msg: string) => writeFileSync(`${WORK}status.txt`, `${new Date().toISOString()} ${msg}\n`)

// Pairing: the teammate's real account must be paired to the demo talk.
const activeMate = () => svc.store.listPairings('talk-demo').find(p => p.revoked_at === null)
if (!activeMate()) {
  const inv = await api('/talks/talk-demo/invites', { recipient: 'p-abhi', minutes: 15 })
  writeFileSync(`${WORK}invite.txt`, `${inv.url}\n/start ${inv.token}\n`)
  say(`no teammate paired to talk-demo yet: open ${inv.url} (or send "/start ${inv.token}" to ${bot}), then press Join`)
  status('WAITING FOR JOIN')
  const t0 = Date.now()
  while (!activeMate() && Date.now() - t0 < 15 * 60_000 && !existsSync(STOP)) await sleep(500)
  if (!activeMate()) {
    say('nobody joined: stopping')
    await svc.stop()
    process.exit(1)
  }
}
const mate = activeMate()!
say(`teammate paired: "${mate.display_name}" → ${mate.recipient_presenter_id}`)

const APP_TOKEN = (await api('/talks/talk-demo/app-token')).app_token
const harness = await startHarness({
  logDir: WORK,
  audioDir: `${WORK}audio`,
  say,
  gwPort: 8798,
  simPort: 9900,
  appParams: { notes: `ws://localhost:${config.port}/relay`, notes_token: APP_TOKEN, talk: 'talk-demo', wearer: 'p-abhi' },
})

let sessionId = ''
let code = 1
const pauses: Array<{ start: number; end: number | null }> = []
const health: Array<{ at: number; telegram: string; polling: string }> = []
let shotN = 0
const shots = new Map<string, string>()
const gwStatus = async () => ((await (await fetch(`${harness.gwHttp}/status`)).json()) as { sessions: Array<{ session_id: string }> }).sessions
const gw = (body: Record<string, unknown>) =>
  harness.gw.sendLater(sessionId, { v: 0, msg_id: `reh-${Math.random().toString(36).slice(2)}`, session_id: sessionId, ...body } as unknown as ContractMessage)
const firstEvent = (id: string, state: string) => svc.store.events(id).find(e => e.state === state && e.revision === 1)?.at
const sessionNotes = () => svc.store.listNotes(sessionId)

try {
  const before = new Set((await gwStatus()).map(s => s.session_id))
  await fetch(`${harness.gwHttp}/dev?cmd=start`, { method: 'POST' })
  for (let i = 0; i < 50 && !sessionId; i++) {
    await sleep(100)
    sessionId = (await gwStatus()).find(s => !before.has(s.session_id))?.session_id ?? ''
  }
  if (!sessionId) throw new Error('the app did not start a session')
  for (let i = 0; i < 50 && svc.health().apps === 0; i++) await sleep(100)
  if (svc.health().apps === 0) throw new Error('the app did not open the notes relay')
  const started = Date.now()
  say(`talk live (session ${sessionId}). Send ${WANT} notes from Telegram now, about one every 15 s (the bot takes 5 a minute).`)

  // Speech/pause rhythm, health watch and progress, until enough notes were shown.
  let phase: 'speech' | 'pause' = 'speech'
  let phaseEnds = Date.now() + SPEECH_MS
  let pauseN = 0
  let lastHealth = ''
  let seen = 0
  const deadline = Date.now() + Number(args.minutes) * 60_000
  let fakeSent = 0
  let fakeNext = Date.now() + 1000
  const shownCount = () => sessionNotes().filter(n => firstEvent(n.note_id, 'shown') !== undefined).length
  while (Date.now() < deadline && !existsSync(STOP)) {
    if (fakeMate && fakeSent < WANT && Date.now() >= fakeNext) {
      fakeMate(++fakeSent)
      fakeNext = Date.now() + 12_500 + Math.random() * 3000 // under the bot's 5 a minute
    }
    if (Date.now() >= phaseEnds) {
      if (phase === 'speech') {
        pauseN++
        gw({ type: 'pause_start', pause_id: `pz-${pauseN}`, at_ms: Date.now() - started, turn_id: 1 })
        pauses.push({ start: Date.now(), end: null })
        phase = 'pause'
        phaseEnds = Date.now() + PAUSE_MS
      } else {
        gw({ type: 'pause_end', pause_id: `pz-${pauseN}`, at_ms: Date.now() - started })
        pauses.at(-1)!.end = Date.now()
        phase = 'speech'
        phaseEnds = Date.now() + SPEECH_MS
      }
    }
    const h = svc.health()
    const hk = `${h.telegram}/${h.polling}`
    if (hk !== lastHealth) {
      health.push({ at: Date.now(), telegram: h.telegram, polling: h.polling })
      if (lastHealth) say(`telegram ${h.telegram}, polling ${h.polling}`)
      lastHealth = hk
    }
    const notes = sessionNotes()
    for (const n of notes.slice(seen)) say(`note ${++seen}: ${n.note_id} (${n.text.length} chars) during ${phase}`)
    for (const n of notes) {
      if (!shots.has(n.note_id) && firstEvent(n.note_id, 'shown') !== undefined) {
        const file = `${String(++shotN).padStart(2, '0')}-${n.note_id}.png`
        shots.set(n.note_id, file)
        writeFileSync(`${OUT}${file}`, new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/glasses`)).arrayBuffer()))
      }
    }
    const shown = shownCount()
    status(`${shown}/${WANT} notes shown · ${notes.length} received · ${phase} · telegram ${h.telegram} · polling ${h.polling}`)
    if (shown >= WANT && phase === 'speech') break
    await sleep(100)
  }
  await sleep(3000) // trailing card edits
  if (pauses.at(-1)?.end === null) {
    gw({ type: 'pause_end', pause_id: `pz-${pauseN}`, at_ms: Date.now() - started })
    pauses.at(-1)!.end = Date.now()
  }
  await fetch(`${harness.gwHttp}/dev?cmd=end`, { method: 'POST' })
  for (let i = 0; i < 50 && svc.store.getSession(sessionId)?.state !== 'ended'; i++) await sleep(100)
  await sleep(1500)
  say(`End. Session ${svc.store.getSession(sessionId)?.state}.`)

  // ── the numbers ──────────────────────────────────────────────────────────────
  const pauseAt = (t: number) => pauses.find(p => p.start <= t && (p.end === null || t < p.end))
  const nextPause = (t: number) => pauses.find(p => p.start >= t)
  interface Row {
    n: number
    id: string
    chars: number
    arrived: 'pause' | 'speech'
    tgToSvc?: number
    svcToApp?: number
    waitPause?: number
    toLens?: number
    cardShown?: number
    tgToLens?: number
    tgToCard?: number
    final: string
    note: string
  }
  const rows: Row[] = sessionNotes().map((n, i) => {
    const rec = timings.find((e): e is Extract<TimingEvent, { kind: 'received' }> => e.kind === 'received' && e.note_id === n.note_id)
    const delivered = firstEvent(n.note_id, 'delivered')
    const shown = firstEvent(n.note_id, 'shown')
    const card = timings.find(e => e.kind === 'card_edited' && e.note_id === n.note_id && e.state === 'shown')?.at
    const pending = svc.store.events(n.note_id).some(e => e.state === 'pending')
    let lensFrom: number | undefined
    let waitPause: number | undefined
    if (delivered !== undefined) {
      const inPause = pauseAt(delivered)
      lensFrom = inPause ? delivered : nextPause(delivered)?.start
      waitPause = lensFrom === undefined ? undefined : lensFrom - delivered
    }
    return {
      n: i + 1,
      id: n.note_id,
      chars: n.text.length,
      arrived: pauseAt(n.created_at) ? 'pause' : 'speech',
      tgToSvc: rec ? rec.at - rec.telegram_ms : undefined,
      svcToApp: delivered !== undefined ? delivered - n.created_at : undefined,
      waitPause,
      toLens: shown !== undefined && lensFrom !== undefined ? shown - lensFrom : undefined,
      cardShown: card !== undefined && shown !== undefined ? card - shown : undefined,
      tgToLens: rec && shown !== undefined ? shown - rec.telegram_ms : undefined,
      tgToCard: rec && card !== undefined ? card - rec.telegram_ms : undefined,
      final: n.state,
      note: [pending ? 'was pending' : '', n.revision > 1 ? `edited (r${n.revision})` : ''].filter(Boolean).join(', '),
    }
  })
  const cols: Array<[keyof Row, string]> = [
    ['tgToSvc', 'Telegram `date` → service has it'],
    ['svcToApp', 'service → app `delivered`'],
    ['waitPause', 'waiting for a pause (speech, not latency)'],
    ['toLens', 'pause or delivery → app reports `shown` (lens written)'],
    ['cardShown', '`shown` → card says “Shown”'],
    ['tgToLens', 'Telegram `date` → on the lens (end to end)'],
    ['tgToCard', 'Telegram `date` → card says “Shown” (end to end)'],
  ]
  const stat = (k: keyof Row, only: (r: Row) => boolean = () => true) => {
    const v = rows.filter(only).map(r => r[k]).filter((x): x is number => typeof x === 'number').sort((a, b) => a - b)
    if (!v.length) return { n: 0, median: '', max: '' }
    const median = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2
    return { n: v.length, median: fmt(median), max: fmt(v.at(-1)!) }
  }
  const fmt = (ms: number | undefined) => (ms === undefined ? '—' : ms >= 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`)
  const offline = health.filter(h => h.telegram === 'offline' || h.polling === 'retrying')
  const shownN = rows.filter(r => r.toLens !== undefined).length
  code = shownN >= WANT ? 0 : 1

  writeFileSync(
    `${OUT}README.md`,
    [
      FAKE
        ? `# DRY RUN on the fake Telegram (tool check only, not evidence) · ${new Date().toISOString()}`
        : `# T12: real Telegram rehearsal and latency (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)`,
      '',
      `${FAKE ? 'Fake' : 'Real'} Telegram: the dev bot **${bot}**, long polling from this laptop. One real teammate account (“${mate.display_name}”,`,
      `client: ${args.client}) sent the notes. The presenter side is the real glasses app in Even’s simulator; the gateway is`,
      `the fake one (no AI cue). The talk alternated ${SPEECH_MS / 1000} s of speech and ${PAUSE_MS / 1000} s of pause, so a note`,
      'arriving during speech waits for the next pause (by design). `npm run rehearsal` in `glasses-app/`.',
      '',
      `**${rows.length} notes received, ${shownN} shown on the lens.** Wanted ${WANT}.`,
      '',
      '## Latency',
      '| Stage | Median | Slowest | Notes measured |',
      '|---|---|---|---|',
      ...cols.map(([k, label]) => {
        const s = stat(k)
        return `| ${label} | ${s.median} | ${s.max} | ${s.n} |`
      }),
      (() => {
        const s = stat('tgToLens', r => r.arrived === 'pause')
        return `| **Telegram \`date\` → on the lens, notes sent during a pause** (no waiting: the delay itself) | **${s.median}** | **${s.max}** | ${s.n} |`
      })(),
      '',
      'How each stage is measured (one laptop clock, except Telegram’s):',
      '- **Telegram `date` → service:** the message’s own `date` from Telegram is in **whole seconds**, so this stage reads up',
      '  to 1 s high. It includes Telegram’s servers, the long poll and this laptop’s network.',
      '- **Service → app `delivered`:** the relay to the glasses app and its acknowledgement (both on this laptop).',
      '- **Waiting for a pause** is the presenter speaking, not delay: notes only show at pauses.',
      '- **Pause or delivery → `shown`:** from the later of the pause start and delivery, to the app reporting the note',
      '  shown. The app reports right after it writes the lens.',
      '- **`shown` → card “Shown”:** the bot edits the teammate’s status card (coalesced to one edit a second per card).',
      '',
      '## Each note',
      '| # | Note | Chars | Arrived during | Tg → service | → app | wait for pause | → lens | → card | Tg → lens | Final | |',
      '|---|---|---|---|---|---|---|---|---|---|---|---|',
      ...rows.map(r =>
        `| ${r.n} | ${shots.has(r.id) ? `[${r.id}](${shots.get(r.id)})` : r.id} | ${r.chars} | ${r.arrived} | ${fmt(r.tgToSvc)} | ${fmt(r.svcToApp)} | ${fmt(r.waitPause)} | ${fmt(r.toLens)} | ${fmt(r.cardShown)} | ${fmt(r.tgToLens)} | ${r.final} | ${r.note} |`,
      ),
      '',
      '## Network blip',
      offline.length
        ? `Telegram became unreachable ${offline.length} time(s) during the run (see [log.txt](log.txt)). Notes marked “was pending” waited for the glasses app; the times above include any outage.`
        : 'The service saw no outage during this run. (Say here whether a blip was attempted.)',
      '',
      'Each note links to a screenshot of the lens taken when the app reported it shown. Note text is not in this report or the log.',
      '',
    ].join('\n'),
  )
  writeFileSync(`${OUT}log.txt`, [`# rehearsal events`, ...toolLog, '', '# notes-service log (IDs and lengths, never note text)', ...serviceLog, ''].join('\n'))
  say(`${shownN}/${WANT} shown → ${FAKE ? 'tools/rehearsal-out/fake-report' : 'evidence/t12'}/README.md`)
} catch (err) {
  say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
} finally {
  status('FINISHED')
  await harness.stop()
  await svc.stop()
  await fakeTg?.stop()
}
process.exit(code)
