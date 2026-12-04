// App entry. Lens layout (G8–G10), audio path (G4–G6) and the session state
// machine (G11–G12): every input goes into SessionModel, and the lens shows
// exactly session.view(). The raw event feed lives on the phone dev panel.
import { bridgeKindFromUrl, createLensBridge, type MicSource } from './bridge'
import { DOUBLE_AFTER_TAP_MS, InputAdapter } from './input/adapter'
import { ExitFlow } from './session/exit'
import { RESUME_SEQ_MARGIN, SessionStore, type PersistedSession } from './session/persist'
import { GatewayClient, type DevCommand } from './transport/gateway-client'
import { withGatewayToken } from './transport/gateway-url'
import { NotesClient } from './transport/notes-client'
import type { AdhvikToAbhi, TeammateNote } from './contract/events'
import { MicCapture } from './audio/capture'
import { AudioSession } from './audio/audio-session'
import { rmsDbfs } from './audio/pcm'
import { FaultInjectingBridge } from './dev/fault-bridge'
import { mountDevPanel } from './app/dev-panel'
import { mountPhone, type LiveStatus } from './phone/phone'
import { loadConnection } from './phone/connection'
import { Lens } from './lens/lens'
import { SLOT_ORDER } from './lens/layout'
import { SessionModel, type Change } from './session/model'
import { handoffCue, HANDOFF_SHOW_MS, HANDOFF_WAIT_MS } from './session/handoff'
import { noteReport } from './session/note-report'

const params = new URLSearchParams(location.search)
// `?gateway=` lets the test harness (G18) point the app at its own fake
// gateway. Only local addresses are accepted.
const gatewayParam = params.get('gateway')
const GATEWAY_URL =
  gatewayParam && /^ws:\/\/(localhost|127\.0\.0\.1):\d+\//.test(gatewayParam)
    ? gatewayParam
    : (import.meta.env.VITE_GATEWAY_URL ?? 'ws://localhost:8787/session')
/** Rokid Step 3: the speech service's token, when it has one (`?gateway_token=` or VITE_GATEWAY_TOKEN).
 *  It rides on the socket URL as ?token=; GATEWAY_URL itself (shown on screen) stays without it. */
const GATEWAY_TOKEN = params.get('gateway_token') ?? import.meta.env.VITE_GATEWAY_TOKEN
/** `?autostart=0|1` decides; otherwise a session starts on load only when no phone is set up (glasses-only
 *  dev runs). With a phone, the talk starts from its Start button, after "Before you start" (P7). */
const AUTOSTART_PARAM = params.get('autostart')
const STATS_EVERY_MS = 2000
const TALK_ID = params.get('talk') ?? import.meta.env.VITE_TALK_ID ?? 'talk-demo'
/** The talk these glasses run. `?talk=` wins; otherwise the one picked on the phone ("Use on the glasses"),
 *  remembered on this device; otherwise the default. */
const TALK_KEY = 'speaking-cues-talk'
const picked = (() => {
  if (params.get('talk')) return null
  try {
    const v = JSON.parse(localStorage.getItem(TALK_KEY) ?? 'null') as { id?: unknown; wearer?: unknown } | null
    return v && typeof v.id === 'string' ? { id: v.id, wearer: typeof v.wearer === 'string' ? v.wearer : null } : null
  } catch {
    return null
  }
})()
let talkId = picked?.id ?? TALK_ID
// Section 2: our notes-service (real Telegram notes). Local addresses only
// from the URL; the token comes from the service (dev: `npm run app-url` there,
// section 3: the phone). No token = no notes relay.
const notesParam = params.get('notes')
const NOTES_URL =
  notesParam && /^ws:\/\/(localhost|127\.0\.0\.1):\d+\//.test(notesParam) ? notesParam : (import.meta.env.VITE_NOTES_URL ?? 'ws://localhost:8790/relay')
const NOTES_TOKEN = params.get('notes_token') ?? import.meta.env.VITE_NOTES_TOKEN ?? null
/** Presenter wearing these glasses. Set by prep (section 3); null = accept all cues. */
const WEARER = params.get('wearer') ?? import.meta.env.VITE_WEARER_ID ?? null

const BRIDGE_KIND = bridgeKindFromUrl()
let bridge = new FaultInjectingBridge(await createLensBridge(BRIDGE_KIND))
let lens = new Lens(bridge)
let result = await lens.create()
/** A plain browser tab (no Even app, no simulator): there are no glasses. Without this the lens retries every
 *  write forever (thousands of warnings a second). Rehearse mode instead: the stand-in lens plus this device's
 *  own microphone, with the cues on the phone screen. Even's WebView injects `flutter_inappwebview`; with the
 *  G2 or the simulator this never applies. */
let rehearseLens: import('./bridge/browser-mic').BrowserMicBridge | null = null
const REHEARSE = BRIDGE_KIND === 'real' && result !== 'success' && typeof (globalThis as { flutter_inappwebview?: unknown }).flutter_inappwebview === 'undefined'
if (REHEARSE) {
  console.log('[app] no Even app or simulator here: rehearse mode (this device’s microphone, cues on the phone screen)')
  const { BrowserMicBridge } = await import('./bridge/browser-mic')
  rehearseLens = new BrowserMicBridge()
  bridge = new FaultInjectingBridge(rehearseLens)
  lens = new Lens(bridge)
  result = await lens.create()
}
console.log(`[app] page created: ${result} (bridge=${bridge.kind})`)

// ---- lens content: the session state machine (G11–G12) --------------------------
let header = 'gateway: connecting'
/** Wearer-facing capture/network problem (G6), mirrored on the phone panel. */
let statusLine = ''
const session = new SessionModel({ wearerPresenterId: picked && picked.id !== TALK_ID ? picked.wearer : WEARER })
const t0 = performance.now()
const stamp = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`

/** `requestedAt` = when the triggering event arrived, so the lens scheduler's
 *  latency covers event → text on the glasses. */
function render(requestedAt?: number) {
  lens.show(session.view(), requestedAt)
}

/** Log what the model decided, tell Adhvik about taps (UI only, never "spoken"),
 *  tell the notes service what the lens did with each note, redraw. */
function apply(changes: Change[], requestedAt?: number) {
  for (const c of changes) {
    if (c.type !== 'phase' && c.type !== 'pause') push(`  ${c.target} ${c.id ?? ''} ${c.type}${c.detail ? ` (${c.detail})` : ''}`)
    if (c.target === 'note' && c.id) reportNote(c)
    if (c.target === 'cue' && (c.type === 'dismissed' || c.type === 'recalled') && c.id && gateway.sessionId && audio) {
      gateway.send({
        v: 0,
        type: 'ui_feedback',
        msg_id: gateway.nextId(),
        session_id: gateway.sessionId,
        cue_id: c.id,
        action: c.type === 'dismissed' ? 'dismiss' : 'recall',
        ...(session.state.open_pause ? { pause_id: session.state.open_pause.pause_id } : {}),
        at_ms: Math.round(audio.elapsedMs()),
      })
    }
  }
  render(requestedAt)
  persist()
}

/** Model change → note_state for the sender's status (T5). A tap is "hidden", never "used". */
function reportNote(c: Change) {
  const r = notes && noteReport(c, session.state)
  if (r) notes!.report(r.note_id, r.revision, r.state)
}

function push(line: string) {
  console.log(`[app] ${line}`)
  panel.log(`${stamp()} ${line}`)
}

function describe(m: AdhvikToAbhi): string {
  switch (m.type) {
    case 'cue_show':
    case 'cue_update':
      return `${m.type === 'cue_show' ? 'cue' : 'cue upd'} ${m.text}`
    case 'cue_clear':
      return `clear ${m.cue_id} (${m.reason})`
    case 'pause_start':
      return `pause ${m.pause_id} (turn ${m.turn_id})`
    case 'pause_end':
      return `pause end ${m.pause_id}`
    case 'transcript_update':
      return `${m.final ? 'said' : 'hearing'}: ${m.text}`
    case 'note_spoken':
      return `note spoken ${m.note_id}`
    default:
      return m.type
  }
}

// ---- phone dev panel -----------------------------------------------------------
// Section 3: the phone screens. The dev panel stays, folded under "Developer", shown only with
// `?dev=1` (remembered on this device; `?dev=0` hides it again) so the screen is clean on camera.
const DEV_UI = (() => {
  const p = params.get('dev')
  try {
    if (p === '1' || p === '0') localStorage.setItem('speaking-cues-dev', p)
    return (p ?? localStorage.getItem('speaking-cues-dev')) === '1'
  } catch {
    return p === '1'
  }
})()
document.getElementById('dev-wrap')!.hidden = !DEV_UI
void mountPhone(document.getElementById('phone')!, {
  host: bridge,
  get glassesTalkId() {
    return talkId
  },
  dev: DEV_UI,
  rehearse: REHEARSE,
  // Rehearse mode draws the lens exactly as written, and its Tap / Double tap send what the simulator's
  // temple controls send (a double tap arrives on its own, without a click first).
  lensMirror: rehearseLens
    ? {
        slots: () => [...rehearseLens!.slots.values()],
        onChange: cb => rehearseLens!.onChange(cb),
        input: kind => rehearseLens!.emitInput({ sysEvent: { eventSource: 1, ...(kind === 'double_tap' ? { eventType: 3 } : {}) } }),
      }
    : undefined,
  // The phone picks which talk these glasses run (a new talk, or another one). Not while one is running.
  useTalk: (id: string, wearer: string | null) => {
    try {
      if (audio) return false
    } catch {
      /* `audio` isn't declared yet: nothing is running */
    }
    if (id !== talkId) notes = null // its relay token belongs to the old talk
    talkId = id
    session.setWearer(id === TALK_ID && WEARER ? WEARER : wearer)
    try {
      localStorage.setItem(TALK_KEY, JSON.stringify({ id, wearer }))
    } catch {
      /* fine: it applies until the app reloads */
    }
    push(`glasses now run talk ${id}`)
    return true
  },
  // `audio` is declared further down; until then nothing is running.
  session: {
    running: () => {
      try {
        return audio !== null
      } catch {
        return false
      }
    },
    start: () => start(REHEARSE ? 'phone' : 'glasses'),
    end: () => end(),
    status: () => liveStatus(),
    reconnectMic: () => mic.rearm(),
  },
})
const panel = mountDevPanel(document.getElementById('dev')!, {
  onStart: source => void start(source),
  onEnd: () => void end(),
  onMicFault: active => setMicFault(active),
})

// ---- gateway -----------------------------------------------------------------
const gateway = new GatewayClient(withGatewayToken(GATEWAY_URL, GATEWAY_TOKEN), { acceptTeammateNotes: true, acceptDevCommands: true })
let wasOpen = false
gateway.onState(state => {
  // G17: the socket came back mid-session: resend audio that may have died with the old one.
  if (state === 'open' && !wasOpen && audio && gateway.reconnects > 0) {
    audio.socketReopened()
    push(`gateway reconnected (#${gateway.reconnects}); session resumed`)
  }
  wasOpen = state === 'open'
  refreshHeader()
  session.setLink(state)
  updateStatusLine()
  render()
})
gateway.onMessage(m => {
  const at = performance.now()
  push(describe(m))
  // Section 3: a review that comes on the session socket goes to our service for the phone (contract §4).
  if (m.type === 'session_review') void forwardReview(m)
  apply(session.receive(m, at, audio?.elapsedMs(at)), at)
})
// Scenario notes from the fake gateway (G12/G21 replays). Real ones come from the notes relay below.
gateway.onTeammateNote(n => {
  const at = performance.now()
  push(`note ${n.sender.name} · ${n.text}`)
  apply(session.receiveNote(n, at), at)
})

// ---- notes relay (section 2, T5) ------------------------------------------------
let notes: NotesClient | null = null
let handoffN = 0
let lastNote = ''
function attachNotes(client: NotesClient) {
  notes = client
  client.onState(state => {
    push(`notes relay ${state}${client.error ? ` (${client.error})` : ''}`)
    refreshHeader()
  })
  client.onNote(n => {
    const at = performance.now()
    lastNote = `${n.sender.name} · ${n.text}`
    push(`telegram note r${n.revision} ${lastNote}`)
    const changes = session.receiveNote(n, at)
    apply(changes, at)
    // Forward to Adhvik so he can report note_spoken (contract). Never a fact.
    if (changes.some(c => c.type !== 'ignored')) forwardNote(n)
  })
  // T14: a teammate is taking over. The status line says so for 10 s (the same slot as the service's
  // own "You're next"), and the speech service moves section timing to them.
  client.onHandoff(hd => {
    const at = performance.now()
    push(`telegram handoff: ${hd.name} is taking over`)
    const { cue_id, show, clear } = handoffCue(hd, session.state, ++handoffN)
    apply(session.receive(show, at), at)
    // Clear it HANDOFF_SHOW_MS after it reaches the lens, or drop it if no pause came in time.
    const started = performance.now()
    let shownAt: number | null = null
    const watch = setInterval(() => {
      const c = session.state.cues.find(x => x.cue_id === cue_id)
      const now = performance.now()
      if (c?.state === 'shown' && shownAt === null) shownAt = now
      if (!c || c.state === 'cleared' || c.state === 'stale' || (shownAt !== null && now - shownAt >= HANDOFF_SHOW_MS) || (shownAt === null && now - started >= HANDOFF_WAIT_MS)) {
        clearInterval(watch)
        apply(session.receive(clear, now), now)
      }
    }, 500)
    if (gateway.sessionId) gateway.send({ ...hd, msg_id: gateway.nextId(), session_id: gateway.sessionId })
  })
  client.onWithdrawn(w => {
    const at = performance.now()
    const known = session.state.notes.some(n => n.note_id === w.note_id)
    push(`telegram note ${w.note_id} withdrawn${w.reason ? ` (${w.reason})` : ''}`)
    apply(session.withdrawNote(w.note_id, at), at)
    if (known && gateway.sessionId) gateway.send({ v: 0, type: 'teammate_note_withdrawn', msg_id: gateway.nextId(), session_id: gateway.sessionId, note_id: w.note_id })
  })
}
if (NOTES_TOKEN) attachNotes(new NotesClient(NOTES_URL, NOTES_TOKEN))

/**
 * Section 3: with the phone set up, the glasses ask our service for this talk's
 * relay token (T10's app-token) at Start, so Telegram notes and the session
 * record work with no separate setup. Without a phone connection: no relay.
 */
async function ensureNotes(talkId: string) {
  if (notes) return
  const conn = await loadConnection(bridge)
  if (!conn) return console.log('[app] notes relay off (no notes_token, phone not set up)')
  try {
    const res = await fetch(`${conn.service}/talks/${encodeURIComponent(talkId)}/app-token`, { method: 'POST', headers: { authorization: `Bearer ${conn.token}` } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const { app_token } = (await res.json()) as { app_token: string }
    attachNotes(new NotesClient(`${conn.service.replace(/^http/, 'ws')}/relay`, app_token))
  } catch (err) {
    push(`notes relay off: no token from the phone service (${err instanceof Error ? err.message : String(err)})`)
  }
}

/** Section 3 (P8): keep Adhvik's review with the session on our service, for the phone. */
async function forwardReview(review: AdhvikToAbhi) {
  const conn = await loadConnection(bridge)
  if (!conn || review.type !== 'session_review') return
  try {
    const res = await fetch(`${conn.service}/sessions/${encodeURIComponent(review.session_id)}/review`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${conn.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(review),
    })
    push(`review → phone service (${res.status})`)
  } catch {
    push('review → phone service failed')
  }
}

function forwardNote(n: TeammateNote) {
  if (!gateway.sessionId) return
  gateway.send({ ...n, msg_id: gateway.nextId(), session_id: gateway.sessionId })
}

/** Phone dev panel header: gateway and notes relay. Note trouble never reaches the lens. */
function refreshHeader() {
  header = `gateway: ${gateway.state}${gateway.sessionId ? ` · ${gateway.sessionId}` : ''}${notes ? ` · notes: ${notes.state}` : ''}${lastNote ? ` · last note: ${lastNote}` : ''}`
  panel.setStatus(statusLine || header)
}
lens.onWrite((slot, text) => {
  // How long each cue took from its event to the glasses.
  if (slot === 'cue' && text.trim()) push(`lens cue shown (${lens.stats.latency.last} ms after event)`)
  // Dev gateway only: report what the glasses show so scenario expects can be checked.
  const shown = Object.fromEntries(SLOT_ORDER.map(s => [s, lens.shownText(s) ?? null]))
  gateway.sendDevReport('dev_lens', { session_id: gateway.sessionId, shown, focus: session.view().focus })
})
gateway.onDevCommand(cmd => handleDev(cmd))
gateway.onDevRoute(hash => (location.hash = hash))
// P9 (sim-test's phone stage, fake gateway only): press a phone button by its label, then report
// what the phone screen says, so the check can read it.
function reportPhone() {
  const root = document.getElementById('phone')
  gateway.sendDevReport('dev_phone', { hash: location.hash, text: (root?.innerText ?? '').slice(0, 20_000) })
}
gateway.onDevTap(label => {
  const norm = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim()
  const els = [...document.querySelectorAll<HTMLElement>('#phone button, #phone a')].filter(el => el.offsetParent !== null)
  const el = els.find(e => norm(e.textContent) === label) ?? els.find(e => norm(e.textContent).startsWith(label))
  push(`dev: tap "${label}" ${el ? 'pressed' : 'not found'}`)
  el?.click()
  setTimeout(reportPhone, 800)
})

// Gestures (G13–G15). Tap hides the focused line (AI cue first, then the
// teammate line). Double tap recalls during a session and opens Even's exit
// dialog before Start / after End (G15 option a). Swipes and long press are
// unused (long press may belong to the system menu). Never await in here: the
// host drops input while a handler is busy.
const input = new InputAdapter()
const exitFlow = new ExitFlow()
bridge.onInput(raw => {
  const intent = input.accept(raw)
  if (!intent) return
  push(`input ${intent.kind}${intent.source !== 'unknown' ? ` (${intent.source})` : ''}`)
  gateway.sendDevReport('dev_input', { kind: intent.kind, source: intent.source, wall: Date.now(), raw: JSON.parse(JSON.stringify({ sys: raw.sysEvent ?? null, text: raw.textEvent ?? null, list: raw.listEvent ?? null })) })
  const at = performance.now()
  switch (intent.kind) {
    case 'tap':
      if (!exitFlow.exiting) apply(session.dismiss(at), at)
      return
    case 'double_tap': {
      const action = exitFlow.doubleTap(session.state.phase)
      if (action === 'recall') {
        // Hardware that sends a click first: undo that click so one double tap is one intent.
        const undo = intent.rollbackTap ? session.undoLastDismiss(at, DOUBLE_AFTER_TAP_MS) : []
        apply([...undo, ...session.recall(at)], at)
      } else if (action === 'open_exit_dialog') {
        push('exit dialog requested')
        void bridge.exit('confirm').then(ok => {
          if (ok) return
          exitFlow.dialogFailed()
          push('exit dialog request failed')
        })
      }
      return
    }
    case 'fg_enter':
    case 'fg_exit':
    case 'system_exit':
    case 'abnormal_exit':
      return lifecycle(intent.kind)
  }
})

/** Foreground/exit events (G15–G16). Also reachable by dev command, since the
 *  simulator's automation API can't send them. */
function lifecycle(kind: 'fg_enter' | 'fg_exit' | 'system_exit' | 'abnormal_exit') {
  const action = exitFlow.lifecycle(kind)
  push(`lifecycle ${kind} → ${action}`)
  switch (action) {
    case 'shutdown':
      return void shutdown()
    case 'backgrounded':
    case 'crashed':
      // Android may suspend or kill us next: make sure the host copy is current.
      return persist(true)
    case 'foregrounded':
      // The host may have stopped our audio push; re-enable it and let the
      // timeline report any span that went missing as app_backgrounded.
      audio?.foregrounded()
      return
  }
}

/** The app is closing (exit dialog "Yes", system menu Close, or a crash
 *  report): end the session so audio is finished and never left running. */
async function shutdown() {
  await end()
  await bridge.stopMic().catch(() => false)
  gateway.close()
  push('shut down: session ended, mic off, socket closed')
}

// ---- audio -------------------------------------------------------------------
const mic = new MicCapture(bridge)
let sessionStartedAt: number | null = null
let audio: AudioSession | null = null
let statsTimer: ReturnType<typeof setInterval> | null = null
let startedWallMs = 0
let micSource: MicSource = 'glasses'
let starting = false
let micLevel = -120
/** The session the last End finished: a second End returns it (PRD p.9). */
let lastEndedSessionId: string | null = null

/** What the phone's live screen shows (P7). Read often; cheap. */
function liveStatus(): LiveStatus {
  const v = session.view()
  return {
    running: audio !== null,
    sessionId: gateway.sessionId ?? lastEndedSessionId,
    elapsedMs: audio ? Math.round(audio.elapsedMs()) : 0,
    micSource,
    levelDbfs: Math.round(micLevel),
    mic: audio ? audio.status : 'off',
    gateway: gateway.state,
    notes: notes ? notes.state : 'off',
    lastNote,
    cue: v.cue,
    mate: v.mate ? `${v.mate.sender} · ${v.mate.text}` : null,
    problem: statusLine || null,
  }
}
let saveTimer: ReturnType<typeof setInterval> | null = null

// ---- persistence (G16) --------------------------------------------------------
const store = new SessionStore(bridge)

/** Save the running session (cheap; the host copy is throttled to 1/s). */
function persist(force = false) {
  if (!audio || !gateway.sessionId) return
  const phase = session.state.phase
  if (phase !== 'armed' && phase !== 'live') return
  store.save(
    { session_id: gateway.sessionId, talk_id: talkId, mic_source: micSource, started_wall_ms: startedWallMs, audio: audio.progress(), model: session.snapshot() },
    { force },
  )
}

function makeAudioSession(sessionId: string, startedAt: number) {
  return new AudioSession(mic, gateway, sessionId, startedAt, {
    onStatus: () => updateStatusLine(),
    onHealthEvent: e => {
      if (e.type === 'broken') push(`mic BROKEN (${e.reason})`)
      if (e.type === 'resumed') push(`mic resumed after ${Math.round(e.at - e.brokenAt)}ms`)
      if (e.type === 'rearm') push(`re-arming mic #${e.attempt}`)
    },
  })
}

function sessionRunning() {
  panel.setRunning(true)
  statsTimer = setInterval(reportStats, STATS_EVERY_MS)
  // Audio progress moves every frame; keep the saved copy within ~1 s.
  saveTimer = setInterval(() => persist(), 1000)
}

/** The app restarted mid-session (reload, Android cold start, crash): carry on
 *  with the same session_id. The missing span is reported as app_restarted;
 *  cues from before are not trusted (the model starts the lens clean). */
async function resume(saved: PersistedSession) {
  const elapsed = Date.now() - saved.started_wall_ms
  micSource = saved.mic_source
  startedWallMs = saved.started_wall_ms
  talkId = saved.talk_id // a resumed session keeps its own talk
  gateway.resumeSession(saved.session_id, saved.talk_id, saved.mic_source, new Date(saved.started_wall_ms).toISOString())
  await ensureNotes(saved.talk_id)
  notes?.open(saved.talk_id, saved.session_id, 'app_restart')
  sessionStartedAt = performance.now() - elapsed
  audio = makeAudioSession(saved.session_id, sessionStartedAt)
  audio.resumeFrom(saved.audio, RESUME_SEQ_MARGIN)
  apply(session.restore(saved.model, performance.now()))
  const ok = await audio.start(saved.mic_source)
  push(`session ${saved.session_id} RECOVERED after restart (${Math.round(elapsed / 1000)} s since Start, audio saved to ${saved.audio.endMs} ms) · mic ${ok ? 'on' : 'FAILED'}`)
  render()
  sessionRunning()
}

mic.onFrame(frame => {
  micLevel = levelOf(frame.pcm)
  panel.setLevel(Math.max(-60, micLevel))
})

// ?audiolog=1 logs every frame (arrival time, size, level, host hints) for G4 measurements.
if (params.get('audiolog') === '1') {
  mic.onFrame(f => {
    const at = sessionStartedAt === null ? -1 : Math.round(f.receivedAt - sessionStartedAt)
    console.log(`[frame] t=${at} bytes=${f.pcm.length} db=${rmsDbfs(f.pcm).toFixed(1)} src=${f.source} role=${f.speakerRole} dir=${f.direction}`)
  })
}

function levelOf(pcm: Uint8Array) {
  // Cheap peak estimate for the meter; full RMS stats live in CaptureStats.
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength - (pcm.byteLength % 2))
  let peak = 0
  for (let i = 0; i < view.byteLength; i += 32) peak = Math.max(peak, Math.abs(view.getInt16(i, true)))
  return peak === 0 ? -120 : 20 * Math.log10(peak / 32768)
}

function reportStats(session: AudioSession | null = audio) {
  const s = mic.stats.snapshot()
  const up = session?.uplink.stats
  const tl = session?.timeline
  const ls = lens.stats
  const lensLine = ` | lens writes=${ls.writes} skipped=${ls.skipped} retries=${ls.retries} failures=${ls.failures} latency p50=${ls.latency.p50} p95=${ls.latency.p95} max=${ls.latency.max}ms`
  const summary = `${mic.stats.summary()}${lensLine}${up ? ` | uplink sent=${up.sent} queued=${up.queued} dropped=${up.dropped} gaps=${up.gapsReported} maxBuffered=${up.maxBuffered}` : ''}${tl ? ` | timeline seg=${tl.segmentId} end=${Math.round(tl.endMs)}ms lag=${Math.round(tl.lagMs)}ms resyncs=${tl.resyncs}` : ''}`
  console.log(`[audio] ${summary}${bridge.micFault ? ` (fault: ${bridge.dropped} dropped)` : ''}`)
  panel.setStats(summary.replaceAll(' | ', '\n').replaceAll(' ', '\n'))
  panel.setStatus(statusLine || `${header} · ${s.framesPerSecond} fps · ${s.levelDbfs} dBFS`)
}

async function start(source: MicSource = 'glasses') {
  if (audio || starting) return
  if (gateway.state !== 'open') return push('cannot start: gateway not connected')
  starting = true
  try {
    await ensureNotes(talkId)
  } finally {
    starting = false
  }
  if (audio) return
  const sessionId = gateway.startSession(talkId, source)
  notes?.open(talkId, sessionId)
  sessionStartedAt = performance.now()
  startedWallMs = Date.now()
  micSource = source
  audio = makeAudioSession(sessionId, sessionStartedAt)
  apply(session.start(sessionId))
  const ok = await audio.start(source)
  push(ok ? `session started · ${source} mic on` : `session started · ${source} mic FAILED`)
  render()
  sessionRunning()
}

async function end(): Promise<string | null> {
  if (!audio || sessionStartedAt === null) return lastEndedSessionId // a second End: the same session
  lastEndedSessionId = gateway.sessionId
  const current = audio
  audio = null
  const atMs = current.elapsedMs() // End pressed now
  if (saveTimer) clearInterval(saveTimer)
  store.clear() // ended: nothing to resume
  const { drained } = await current.stop()
  if (statsTimer) clearInterval(statsTimer)
  reportStats(current)
  gateway.endSession(atMs)
  notes?.close() // the service expires anything not yet shown
  sessionStartedAt = null
  updateStatusLine()
  panel.setRunning(false)
  push(`session ended${drained ? '' : ' (audio not fully sent)'}`)
  apply(session.end(atMs))
  return lastEndedSessionId
}

/** Mic problems outrank network problems: a dead mic loses audio for good,
 *  while a closed socket only delays it (the uplink buffers up to 10 s). */
function updateStatusLine() {
  session.setCapture(audio?.status === 'mic_disconnected' ? 'mic_disconnected' : 'ok')
  const next =
    audio?.status === 'mic_disconnected'
      ? 'Mic disconnected'
      : audio && gateway.state !== 'open'
        ? 'Reconnecting'
        : ''
  if (next === statusLine) return
  statusLine = next
  panel.setStatus(next || header)
  if (next) console.log(`[app] status: ${next}`)
  render()
}

function setMicFault(active: boolean) {
  bridge.micFault = active
  panel.setFault(active)
  push(`dev: mic fault ${active ? 'ON' : 'off'}`)
}

function handleDev(cmd: DevCommand) {
  switch (cmd) {
    case 'start':
      return void start('glasses')
    case 'start_phone':
      return void start('phone')
    case 'end':
      return void end()
    case 'mic_fault_on':
      return setMicFault(true)
    case 'mic_fault_off':
      return setMicFault(false)
    case 'mic_hard_stop':
      // Turns off the host's audio push behind MicCapture's back, like the host
      // dropping it. Health should detect it and re-arm through the real SDK.
      return void bridge.stopMic().then(ok => push(`dev: host mic push stopped (${ok})`))
    case 'mic_restart':
      return void mic.rearm().then(ok => push(`dev: mic re-armed (${ok})`))
    case 'stats':
      return reportStats()
    case 'phone_report':
      return reportPhone()
    case 'reload':
      // G16 test: a forced reload mid-session, like an Android WebView cold start.
      persist(true)
      return location.reload()
    case 'sim_fg_exit':
      return lifecycle('fg_exit')
    case 'sim_fg_enter':
      return lifecycle('fg_enter')
  }
}

// ---- boot --------------------------------------------------------------------
const saved = await store.load()
try {
  await gateway.connect()
} catch (err) {
  // Keeps retrying in the background (G17); the lens says "Service offline" meanwhile.
  header = `gateway offline (${GATEWAY_URL})`
  panel.setStatus(header)
  session.setLink('error')
  render()
  console.warn('[app]', (err as Error).message)
}
// Rehearse mode starts only from its button: no crash-recovery resume (the browser wouldn't let a page that
// was just opened use the microphone anyway) and no auto-start on a first open.
if (saved && REHEARSE) store.clear()
else if (saved) await resume(saved)
else if (gateway.state === 'open' && (AUTOSTART_PARAM === '1' || (!REHEARSE && AUTOSTART_PARAM !== '0' && !(await loadConnection(bridge))))) await start('glasses')

if (bridge.kind === 'fake') (globalThis as Record<string, unknown>).__lens = bridge
