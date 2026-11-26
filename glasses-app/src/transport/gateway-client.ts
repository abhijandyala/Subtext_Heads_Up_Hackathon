// App-side connection to Adhvik's service (or the fake gateway).
// Validates inbound messages, drops duplicate msg_ids, and owns the
// session_start / session_end handshake. Reconnect logic arrives in G17.
import { CONTRACT_VERSION, type AbhiToAdhvik, type AdhvikToAbhi, type TeammateNote } from '../contract/events'
import { validateInbound, validateMessage } from '../contract/validate'

export type ConnectionState = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

/** Dev-only remote control from the fake gateway (not part of the contract). */
export const DEV_COMMANDS = ['start', 'start_phone', 'end', 'mic_fault_on', 'mic_fault_off', 'mic_hard_stop', 'mic_restart', 'stats'] as const
export type DevCommand = (typeof DEV_COMMANDS)[number]

export interface GatewayClientOptions {
  /** Accept teammate_note on this socket. Only for the fake gateway; real notes
   *  come from our own Telegram backend (section 2). */
  acceptTeammateNotes?: boolean
  /** Accept `{type:'dev', cmd}` remote-control messages. Fake gateway only. */
  acceptDevCommands?: boolean
  /** Inject for tests; defaults to the global WebSocket. */
  WebSocketImpl?: typeof WebSocket
  log?: (line: string) => void
}

type Listener<T> = (value: T) => void

const MAX_SEEN_IDS = 5000

export class GatewayClient {
  state: ConnectionState = 'idle'
  sessionId: string | null = null
  private ws: WebSocket | null = null
  private counter = 0
  private seen = new Set<string>()
  private ended = false
  private messageListeners = new Set<Listener<AdhvikToAbhi>>()
  private noteListeners = new Set<Listener<TeammateNote>>()
  private stateListeners = new Set<Listener<ConnectionState>>()
  private devListeners = new Set<Listener<DevCommand>>()
  private readonly log: (line: string) => void

  constructor(
    readonly url: string,
    private opts: GatewayClientOptions = {},
  ) {
    this.log = opts.log ?? (line => console.log(line))
  }

  connect(): Promise<void> {
    const Impl = this.opts.WebSocketImpl ?? globalThis.WebSocket
    this.setState('connecting')
    return new Promise((resolve, reject) => {
      const ws = new Impl(this.url)
      ws.binaryType = 'arraybuffer'
      this.ws = ws
      ws.onopen = () => {
        this.setState('open')
        resolve()
      }
      ws.onerror = () => {
        this.setState('error')
        reject(new Error(`cannot reach gateway at ${this.url}`))
      }
      ws.onclose = () => this.setState('closed')
      ws.onmessage = ev => this.receive(ev.data)
    })
  }

  /** Sends session_start. Call once per Start press. */
  startSession(talkId: string, micSource: 'glasses' | 'phone' = 'glasses'): string {
    this.sessionId = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    this.ended = false
    this.send({
      v: CONTRACT_VERSION,
      type: 'session_start',
      msg_id: this.nextId(),
      talk_id: talkId,
      session_id: this.sessionId,
      started_wall: new Date().toISOString(),
      audio: { encoding: 's16le', sample_rate: 16000, channels: 1 },
      mic_source: micSource,
    })
    return this.sessionId
  }

  /** Idempotent: a second End is a no-op, as the contract requires. */
  endSession(atMs: number) {
    if (!this.sessionId || this.ended) return
    this.ended = true
    this.send({
      v: CONTRACT_VERSION,
      type: 'session_end',
      msg_id: this.nextId(),
      session_id: this.sessionId,
      ended_wall: new Date().toISOString(),
      at_ms: atMs,
    })
  }

  /** Fills v and msg_id; validates before sending so contract bugs fail here. */
  send(msg: AbhiToAdhvik): boolean {
    const check = validateMessage(msg)
    if (!check.ok) {
      this.log(`[gateway] refusing to send invalid ${msg.type}: ${check.error}`)
      return false
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  /** Dev-only report to the fake gateway (not part of the contract), e.g. what
   *  the lens shows, so scenario `expect` lines can be checked live. */
  sendDevReport(type: 'dev_lens' | 'dev_input', payload: Record<string, unknown>): boolean {
    if (!this.opts.acceptDevCommands || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify({ v: CONTRACT_VERSION, type, msg_id: this.nextId(), ...payload }))
    return true
  }

  sendAudio(frame: Uint8Array): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(frame)
    return true
  }

  nextId(): string {
    this.counter += 1
    return `app-${this.counter}`
  }

  isOpen(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN
  }

  /** Bytes queued in the socket but not yet sent; used for backpressure (G5). */
  get bufferedAmount(): number {
    return this.ws?.bufferedAmount ?? 0
  }

  close() {
    this.ws?.close()
  }

  onMessage(cb: Listener<AdhvikToAbhi>) {
    this.messageListeners.add(cb)
    return () => void this.messageListeners.delete(cb)
  }

  onTeammateNote(cb: Listener<TeammateNote>) {
    this.noteListeners.add(cb)
    return () => void this.noteListeners.delete(cb)
  }

  onDevCommand(cb: Listener<DevCommand>) {
    this.devListeners.add(cb)
    return () => void this.devListeners.delete(cb)
  }

  onState(cb: Listener<ConnectionState>) {
    this.stateListeners.add(cb)
    return () => void this.stateListeners.delete(cb)
  }

  private receive(data: unknown) {
    if (typeof data !== 'string') return this.log('[gateway] ignoring binary frame from server')
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      return this.log('[gateway] ignoring non-JSON message')
    }

    const id = (parsed as { msg_id?: unknown })?.msg_id
    if (typeof id === 'string') {
      if (this.seen.has(id)) return
      this.seen.add(id)
      if (this.seen.size > MAX_SEEN_IDS) this.seen.delete(this.seen.values().next().value as string)
    }

    if ((parsed as { type?: unknown })?.type === 'dev') {
      const cmd = (parsed as { cmd?: unknown }).cmd as DevCommand
      if (!this.opts.acceptDevCommands) return this.log('[gateway] dev command not accepted on this socket')
      if (!DEV_COMMANDS.includes(cmd)) return this.log(`[gateway] unknown dev command ${String(cmd)}`)
      for (const cb of this.devListeners) cb(cmd)
      return
    }

    if ((parsed as { type?: unknown })?.type === 'teammate_note') {
      if (!this.opts.acceptTeammateNotes) return this.log('[gateway] teammate_note not accepted on this socket')
      const check = validateMessage(parsed)
      if (!check.ok || check.message.type !== 'teammate_note') return this.log(`[gateway] bad teammate_note`)
      for (const cb of this.noteListeners) cb(check.message)
      return
    }

    const check = validateInbound(parsed)
    if (!check.ok) return this.log(`[gateway] rejected message: ${check.error}`)
    for (const cb of this.messageListeners) cb(check.message)
  }

  private setState(state: ConnectionState) {
    this.state = state
    for (const cb of this.stateListeners) cb(state)
  }
}
