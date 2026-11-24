// App entry. Still a probe: shows input intents and a raw feed of gateway
// events on the lens. The real lens layout (G8) and cue rules (G11–G12)
// replace the feed; this only proves the connection end to end.
import { bridgeKindFromUrl, createLensBridge } from './bridge'
import { normalizeInput } from './input/normalize'
import { GatewayClient } from './transport/gateway-client'
import type { AdhvikToAbhi } from './contract/events'

const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL ?? 'ws://localhost:8787/session'
const FEED_LINES = 6

const bridge = await createLensBridge(bridgeKindFromUrl())
const result = await bridge.createPage({
  slots: [{ name: 'main', x: 0, y: 0, width: 576, height: 288, padding: 4, capture: true, initialText: 'Connecting…' }],
})
console.log(`[app] page created: ${result} (bridge=${bridge.kind})`)

let header = 'gateway: connecting'
let simulated = false
const feed: string[] = []
const t0 = performance.now()
const stamp = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`

function render() {
  const top = `${simulated ? 'SIM · ' : ''}${header}`
  void bridge.setText('main', [top, ...feed.slice(-FEED_LINES)].join('\n'))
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

const gateway = new GatewayClient(GATEWAY_URL, { acceptTeammateNotes: true })
gateway.onState(state => {
  header = `gateway: ${state}${gateway.sessionId ? ` · ${gateway.sessionId}` : ''}`
  render()
})
gateway.onMessage(m => push(describe(m)))
gateway.onTeammateNote(n => push(`note ${n.sender.name} · ${n.text}`))

bridge.onInput(raw => {
  const intent = normalizeInput(raw)
  if (intent) push(`input ${intent.kind}`)
})

try {
  await gateway.connect()
  // No Start button yet (phone UI is section 3): start a session on connect.
  gateway.startSession('talk-demo')
  header = `gateway: open · ${gateway.sessionId}`
  render()
} catch (err) {
  header = `gateway offline (${GATEWAY_URL})`
  render()
  console.warn('[app]', (err as Error).message)
}

const status = document.getElementById('app')
if (status) status.textContent = `Companion app running (${bridge.kind} bridge, gateway ${GATEWAY_URL}).`
if (bridge.kind === 'fake') (globalThis as Record<string, unknown>).__lens = bridge
