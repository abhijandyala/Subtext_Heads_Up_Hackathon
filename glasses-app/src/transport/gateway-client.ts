// App-side connection to Adhvik's service (or the fake gateway).
// Validates inbound messages, drops duplicate msg_ids, and owns the
// session_start / session_end handshake.
//
// G17: when the socket drops (not closed by us), it reconnects with backoff
// (250 ms doubling to 2 s: a talk can't wait long). On the new socket it re-announces a running
// session (session_start with the same session_id and resumed: 'reconnect')
// before anything else, so the audio and messages that follow land in the
// right session. msg_id dedupe survives reconnects.
import { CONTRACT_VERSION, type AbhiToAdhvik, type AdhvikToAbhi, type TeammateNote } from '../contract/events'
import { validateInbound, validateMessage } from '../contract/validate'
import { redactGatewayUrl } from './gateway-url'

export type ConnectionState = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

/** Dev-only remote control from the fake gateway (not part of the contract). */
export const DEV_COMMANDS = ['start', 'start_phone', 'end', 'phone_report', 'mic_fault_on', 'mic_fault_off', 'mic_hard_stop', 'mic_restart', 'stats', 'reload', 'sim_fg_exit', 'sim_fg_enter'] as const
export type DevCommand = (typeof DEV_COMMANDS)[number]

export interface GatewayClientOptions {
  /** Accept teammate_note on this socket. Only for the fake gateway; real notes
   *  come from our own Telegram backend (section 2). */
  acceptTeammateNotes?: boolean
  /** Accept `{type:'dev', cmd}` remote-control messages. Fake gateway only. */
  acceptDevCommands?: boolean
  /** Reconnect after an unexpected close. Default on. */
  reconnect?: false | { initialMs?: number; maxMs?: number }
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
  private closedByUs = false
  private everOpened = false
  private attempts = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private start: { talkId: string; micSource: 'glasses' | 'phone'; startedWall: string } | null = null
  private pendingResume: 'app_restart' | null = null
  private devQueue: string[] = []
  /** Successful reconnects so far (for logs and tests). */
  reconnects = 0
  private messageListeners = new Set<Listener<AdhvikToAbhi>>()
  private noteListeners = new Set<Listener<TeammateNote>>()
  private stateListeners = new Set<Listener<ConnectionState>>()
  private devListeners = new Set<Listener<DevCommand>>()
  private devRouteListeners = new Set<Listener<string>>()
  private devTapListeners = new Set<Listener<string>>()
  private readonly log: (line: string) => void

  constructor(
    readonly url: string,
    private opts: GatewayClientOptions = {},
  ) {
    this.log = opts.log ?? (line => console.log(line))
  }

  /** First connection. Rejects if it fails, but keeps retrying in the
   *  background (unless reconnect is off), so the app comes online later. */
  connect(): Promise<void> {
    this.closedByUs = false
    return this.openSocket()
  }

  private openSocket(): Promise<void> {
    const Impl = this.opts.WebSocketImpl ?? globalThis.WebSocket
    this.setState('connecting')
    return new Promise((resolve, reject) => {
      const ws = new Impl(this.url)
      ws.binaryType = 'arraybuffer'
      this.ws = ws
      let opened = false
      ws.onopen = () => {
        opened = true
        this.attempts = 0
        if (this.everOpened) this.reconnects += 1
        const isReconnect = this.everOpened
        this.everOpened = true
        // Re-announce a running session before anything else is sent.
        if (this.sessionId && !this.ended && (isReconnect || this.pendingResume)) this.sendStart(this.pendingResume ?? 'reconnect')
        this.pendingResume = null
        this.flushDev()
        this.setState('open')
        resolve()
      }
      ws.onerror = () => {
        if (!opened) reject(new Error(`cannot reach gateway at ${redactGatewayUrl(this.url)}`))
      }
      ws.onclose = () => {
        if (this.ws !== ws) return
        this.setState(opened ? 'closed' : 'error')
        this.scheduleReconnect()
      }
      ws.onmessage = ev => this.receive(ev.data)
    })
  }

  private scheduleReconnect() {
    if (this.closedByUs || this.opts.reconnect === false || this.retryTimer) return
    const cfg = this.opts.reconnect || {}
    const delay = Math.min(cfg.maxMs ?? 2000, (cfg.initialMs ?? 250) * 2 ** this.attempts)
    this.attempts += 1
    this.log(`[gateway] reconnecting in ${delay} ms (attempt ${this.attempts})`)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.openSocket().catch(() => {})
    }, delay)
  }

  /** Sends session_start. Call once per Start press. */
  startSession(talkId: string, micSource: 'glasses' | 'phone' = 'glasses'): string {
    this.sessionId = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    this.ended = false
    this.start = { talkId, micSource, startedWall: new Date().toISOString() }
    this.sendStart()
    return this.sessionId
  }

  /** After an app restart mid-session (G16): continue the persisted session.
   *  Announced now if connected, otherwise as soon as the socket opens. */
  resumeSession(sessionId: string, talkId: string, micSource: 'glasses' | 'phone', startedWall: string) {
    this.sessionId = sessionId
    this.ended = false
    this.start = { talkId, micSource, startedWall }
    if (this.isOpen()) this.sendStart('app_restart')
    else this.pendingResume = 'app_restart'
  }

  private sendStart(resumed?: 'reconnect' | 'app_restart') {
    if (!this.sessionId || !this.start) return
    this.send({
      v: CONTRACT_VERSION,
      type: 'session_start',
      msg_id: this.nextId(),
      talk_id: this.start.talkId,
      session_id: this.sessionId,
      started_wall: this.start.startedWall,
      audio: { encoding: 's16le', sample_rate: 16000, channels: 1 },
      mic_source: this.start.micSource,
      ...(resumed ? { resumed } : {}),
    })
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
  sendDevReport(type: 'dev_lens' | 'dev_input' | 'dev_phone', payload: Record<string, unknown>): boolean {
    if (!this.opts.acceptDevCommands) return false
    const json = JSON.stringify({ v: CONTRACT_VERSION, type, msg_id: this.nextId(), wall: Date.now(), ...payload })
    if (!this.isOpen()) {
      // Kept through an outage so the dev gateway can check what the lens showed meanwhile.
      this.devQueue.push(json)
      if (this.devQueue.length > 300) this.devQueue.shift()
      return false
    }
    this.ws!.send(json)
    return true
  }

  private flushDev() {
    for (const json of this.devQueue.splice(0)) this.ws?.send(json)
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
    this.closedByUs = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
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

  /** Dev-only: the fake gateway asks the phone screen to show a route (section 3 screenshots). */
  /** P9: `tap:<label>` presses the phone screen's button or link with that label (fake gateway only). */
  onDevTap(cb: Listener<string>) {
    this.devTapListeners.add(cb)
    return () => void this.devTapListeners.delete(cb)
  }

  onDevRoute(cb: Listener<string>) {
    this.devRouteListeners.add(cb)
    return () => void this.devRouteListeners.delete(cb)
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
      // Section 3 evidence: `route:#/talk/x` moves the phone screen (fake gateway only).
      if (typeof cmd === 'string' && /^route:#\/[\w/%.:?=&-]*$/.test(cmd)) {
        for (const cb of this.devRouteListeners) cb((cmd as string).slice(6))
        return
      }
      if (typeof cmd === 'string' && /^tap:[^\n]{1,100}$/.test(cmd)) {
        for (const cb of this.devTapListeners) cb((cmd as string).slice(4))
        return
      }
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
