// App entry. Still a probe for the lens (a raw event feed): the real lens
// layout (G8) and cue rules (G11–G12) replace it. Audio capture is real.
import { bridgeKindFromUrl, createLensBridge, type MicSource } from './bridge'
import { normalizeInput } from './input/normalize'
import { GatewayClient, type DevCommand } from './transport/gateway-client'
import type { AdhvikToAbhi } from './contract/events'
import { MicCapture } from './audio/capture'
import { AudioSession } from './audio/audio-session'
import { rmsDbfs } from './audio/pcm'
import { FaultInjectingBridge } from './dev/fault-bridge'
import { mountDevPanel } from './app/dev-panel'

const params = new URLSearchParams(location.search)
const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL ?? 'ws://localhost:8787/session'
const AUTOSTART = params.get('autostart') !== '0'
const FEED_LINES = 6
const STATS_EVERY_MS = 2000

const bridge = new FaultInjectingBridge(await createLensBridge(bridgeKindFromUrl()))
const result = await bridge.createPage({
  slots: [{ name: 'main', x: 0, y: 0, width: 576, height: 288, padding: 4, capture: true, initialText: 'Connecting…' }],
})
console.log(`[app] page created: ${result} (bridge=${bridge.kind})`)

// ---- lens debug feed ---------------------------------------------------------
let header = 'gateway: connecting'
let micLine = 'mic: off'
/** Wearer-facing capture/network status (G6). Shown once per outage, not re-pushed. */
let statusLine = ''
let simulated = false
const feed: string[] = []
const t0 = performance.now()
const stamp = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`

function render() {
  const top = `${simulated ? 'SIM · ' : ''}${header}`
  const lines = [top, statusLine ? `>> ${statusLine}` : micLine, ...feed.slice(-FEED_LINES)]
  void bridge.setText('main', lines.join('\n'))
}

function push(line: string) {
  feed.push(`${stamp()} ${line}`)
  console.log(`[app] ${line}`)
  render()
}

function describe(m: AdhvikToAbhi): string {
  switch (m.type) {
    case 'cue_show':
    case 'cue_update':
      if (m.simulated) simulated = true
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
gateway.onMessage(m => push(describe(m)))
gateway.onTeammateNote(n => push(`note ${n.sender.name} · ${n.text}`))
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
  const summary = `${mic.stats.summary()}${up ? ` | uplink sent=${up.sent} queued=${up.queued} dropped=${up.dropped} gaps=${up.gapsReported} maxBuffered=${up.maxBuffered}` : ''}${tl ? ` | timeline seg=${tl.segmentId} end=${Math.round(tl.endMs)}ms lag=${Math.round(tl.lagMs)}ms resyncs=${tl.resyncs}` : ''}`
  console.log(`[audio] ${summary}${bridge.micFault ? ` (fault: ${bridge.dropped} dropped)` : ''}`)
  panel.setStats(summary.replaceAll(' | ', '\n').replaceAll(' ', '\n'))
  micLine = `mic: ${mic.source} · ${s.framesPerSecond} fps · ${s.levelDbfs} dBFS${up ? ` · sent ${up.sent}` : ''}`
  render()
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
  const ok = await audio.start(source)
  push(ok ? `session started · ${source} mic on` : `session started · ${source} mic FAILED`)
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
  render()
  console.warn('[app]', (err as Error).message)
}

if (bridge.kind === 'fake') (globalThis as Record<string, unknown>).__lens = bridge
