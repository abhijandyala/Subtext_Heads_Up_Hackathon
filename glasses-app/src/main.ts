// App entry. Lens layout (G8–G10), audio path (G4–G6) and the session state
// machine (G11–G12): every input goes into SessionModel, and the lens shows
// exactly session.view(). The raw event feed lives on the phone dev panel.
import { bridgeKindFromUrl, createLensBridge, type MicSource } from './bridge'
import { DOUBLE_AFTER_TAP_MS, InputAdapter } from './input/adapter'
import { ExitFlow } from './session/exit'
import { GatewayClient, type DevCommand } from './transport/gateway-client'
import type { AdhvikToAbhi } from './contract/events'
import { MicCapture } from './audio/capture'
import { AudioSession } from './audio/audio-session'
import { rmsDbfs } from './audio/pcm'
import { FaultInjectingBridge } from './dev/fault-bridge'
import { mountDevPanel } from './app/dev-panel'
import { Lens } from './lens/lens'
import { SLOT_ORDER } from './lens/layout'
import { SessionModel, type Change } from './session/model'

const params = new URLSearchParams(location.search)
const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL ?? 'ws://localhost:8787/session'
const AUTOSTART = params.get('autostart') !== '0'
const STATS_EVERY_MS = 2000
/** Presenter wearing these glasses. Set by prep (section 3); null = accept all cues. */
const WEARER = params.get('wearer') ?? import.meta.env.VITE_WEARER_ID ?? null

const bridge = new FaultInjectingBridge(await createLensBridge(bridgeKindFromUrl()))
const lens = new Lens(bridge)
const result = await lens.create()
console.log(`[app] page created: ${result} (bridge=${bridge.kind})`)

// ---- lens content: the session state machine (G11–G12) --------------------------
let header = 'gateway: connecting'
/** Wearer-facing capture/network problem (G6), mirrored on the phone panel. */
let statusLine = ''
const session = new SessionModel({ wearerPresenterId: WEARER })
const t0 = performance.now()
const stamp = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`

/** `requestedAt` = when the triggering event arrived, so the lens scheduler's
 *  latency covers event → text on the glasses. */
function render(requestedAt?: number) {
  lens.show(session.view(), requestedAt)
}

/** Log what the model decided, tell Adhvik about taps (UI only, never "spoken"), redraw. */
function apply(changes: Change[], requestedAt?: number) {
  for (const c of changes) {
    if (c.type !== 'phase' && c.type !== 'pause') push(`  ${c.target} ${c.id ?? ''} ${c.type}${c.detail ? ` (${c.detail})` : ''}`)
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
const panel = mountDevPanel(document.getElementById('app')!, {
  onStart: source => void start(source),
  onEnd: () => void end(),
  onMicFault: active => setMicFault(active),
})

// ---- gateway -----------------------------------------------------------------
const gateway = new GatewayClient(GATEWAY_URL, { acceptTeammateNotes: true, acceptDevCommands: true })
gateway.onState(state => {
  header = `gateway: ${state}${gateway.sessionId ? ` · ${gateway.sessionId}` : ''}`
  panel.setStatus(header)
  session.setLink(state)
  updateStatusLine()
  render()
})
gateway.onMessage(m => {
  const at = performance.now()
  push(describe(m))
  apply(session.receive(m, at), at)
})
gateway.onTeammateNote(n => {
  const at = performance.now()
  push(`note ${n.sender.name} · ${n.text}`)
  apply(session.receiveNote(n, at), at)
})
lens.onWrite((slot, text) => {
  // How long each cue took from its event to the glasses.
  if (slot === 'cue' && text.trim()) push(`lens cue shown (${lens.stats.latency.last} ms after event)`)
  // Dev gateway only: report what the glasses show so scenario expects can be checked.
  const shown = Object.fromEntries(SLOT_ORDER.map(s => [s, lens.shownText(s) ?? null]))
  gateway.sendDevReport('dev_lens', { session_id: gateway.sessionId, shown, focus: session.view().focus })
})
gateway.onDevCommand(cmd => handleDev(cmd))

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
    case 'abnormal_exit': {
      const action = exitFlow.lifecycle(intent.kind)
      push(`lifecycle ${intent.kind} → ${action}`)
      if (action === 'shutdown') void shutdown()
      return
    }
  }
})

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

mic.onFrame(frame => panel.setLevel(Math.max(-60, levelOf(frame.pcm))))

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
  if (audio) return
  if (gateway.state !== 'open') return push('cannot start: gateway not connected')
  const sessionId = gateway.startSession('talk-demo', source)
  sessionStartedAt = performance.now()
  audio = new AudioSession(mic, gateway, sessionId, sessionStartedAt, {
    onStatus: () => updateStatusLine(),
    onHealthEvent: e => {
      if (e.type === 'broken') push(`mic BROKEN (${e.reason})`)
      if (e.type === 'resumed') push(`mic resumed after ${Math.round(e.at - e.brokenAt)}ms`)
      if (e.type === 'rearm') push(`re-arming mic #${e.attempt}`)
    },
  })
  apply(session.start(sessionId))
  const ok = await audio.start(source)
  push(ok ? `session started · ${source} mic on` : `session started · ${source} mic FAILED`)
  render()
  panel.setRunning(true)
  statsTimer = setInterval(reportStats, STATS_EVERY_MS)
}

async function end() {
  if (!audio || sessionStartedAt === null) return
  const current = audio
  audio = null
  const atMs = current.elapsedMs() // End pressed now
  const { drained } = await current.stop()
  if (statsTimer) clearInterval(statsTimer)
  reportStats(current)
  gateway.endSession(atMs)
  sessionStartedAt = null
  updateStatusLine()
  panel.setRunning(false)
  push(`session ended${drained ? '' : ' (audio not fully sent)'}`)
  apply(session.end(atMs))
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
  }
}

// ---- boot --------------------------------------------------------------------
try {
  await gateway.connect()
  if (AUTOSTART) await start('glasses')
} catch (err) {
  header = `gateway offline (${GATEWAY_URL})`
  panel.setStatus(header)
  session.setLink('error')
  render()
  console.warn('[app]', (err as Error).message)
}

if (bridge.kind === 'fake') (globalThis as Record<string, unknown>).__lens = bridge
