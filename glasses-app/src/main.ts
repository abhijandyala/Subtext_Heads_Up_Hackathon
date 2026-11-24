// App entry. Real lens layout (G8) and audio path (G4–G6). The lens content
// comes from a temporary NaiveView until the session state machine (G11–G12);
// the raw event feed lives on the phone dev panel.
import { bridgeKindFromUrl, createLensBridge, type MicSource } from './bridge'
import { normalizeInput } from './input/normalize'
import { GatewayClient, type DevCommand } from './transport/gateway-client'
import type { AdhvikToAbhi } from './contract/events'
import { MicCapture } from './audio/capture'
import { AudioSession } from './audio/audio-session'
import { rmsDbfs } from './audio/pcm'
import { FaultInjectingBridge } from './dev/fault-bridge'
import { mountDevPanel } from './app/dev-panel'
import { NaiveView } from './app/naive-view'
import { Lens } from './lens/lens'

const params = new URLSearchParams(location.search)
const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL ?? 'ws://localhost:8787/session'
const AUTOSTART = params.get('autostart') !== '0'
const STATS_EVERY_MS = 2000

const bridge = new FaultInjectingBridge(await createLensBridge(bridgeKindFromUrl()))
const lens = new Lens(bridge)
const result = await lens.create()
console.log(`[app] page created: ${result} (bridge=${bridge.kind})`)

// ---- lens content (temporary NaiveView until G11–G12) -------------------------
let header = 'gateway: connecting'
/** Wearer-facing capture/network status (G6). Shown once per outage, not re-pushed. */
let statusLine = ''
const naive = new NaiveView()
const t0 = performance.now()
const stamp = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`

/** `requestedAt` = when the triggering event arrived, so the lens scheduler's
 *  latency covers event → text on the glasses. */
function render(requestedAt?: number) {
  naive.status = statusLine || null
  naive.idleStatus = audio ? 'Listening' : gateway.state === 'open' ? 'Ready' : 'Connecting'
  lens.show(naive.view(), requestedAt)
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
  updateStatusLine()
})
gateway.onMessage(m => {
  const at = performance.now()
  push(describe(m))
  naive.onMessage(m)
  render(at)
})
gateway.onTeammateNote(n => {
  const at = performance.now()
  push(`note ${n.sender.name} · ${n.text}`)
  naive.onTeammateNote(n)
  render(at)
})
// Log how long each cue took from its event to the glasses.
lens.onWrite((slot, text) => {
  if (slot === 'cue' && text.trim()) push(`lens cue shown (${lens.stats.latency.last} ms after event)`)
})
gateway.onDevCommand(cmd => handleDev(cmd))

bridge.onInput(raw => {
  const intent = normalizeInput(raw)
  if (intent) push(`input ${intent.kind}`)
})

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
  naive.reset()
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
  naive.reset()
  render()
}

/** Mic problems outrank network problems: a dead mic loses audio for good,
 *  while a closed socket only delays it (the uplink buffers up to 10 s). */
function updateStatusLine() {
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
  statusLine = 'Service offline'
  render()
  console.warn('[app]', (err as Error).message)
}

if (bridge.kind === 'fake') (globalThis as Record<string, unknown>).__lens = bridge
