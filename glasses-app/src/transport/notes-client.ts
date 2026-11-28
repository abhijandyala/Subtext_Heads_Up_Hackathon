// T5 (section 2): the app's second socket, to our own notes-service (the
// "notes relay", docs/notes-relay.md). Real Telegram notes arrive here and go
// into SessionModel; what the lens did with them goes back, so the bot can tell
// the sender.
//
// - Opens at Start (or resume) and closes at End, like the gateway session.
// - Reconnects with the gateway's backoff (250 ms doubling to 2 s) and says
//   relay_hello again, with resumed: 'reconnect'.
// - Acks every teammate_note with `delivered`, even a repeat: the service
//   resends until it hears that, and the model ignores same-revision repeats.
// - Reports made while the socket is down wait in order and go out after the
//   next relay_ready.
import { validateMessage } from '../contract/validate'
import type { TeammateHandoff, TeammateNote, TeammateNoteWithdrawn } from '../contract/events'

export type NotesState = 'off' | 'connecting' | 'open' | 'closed' | 'refused'
export type NoteReport = 'delivered' | 'shown' | 'hidden' | 'spoken'

export interface NotesClientOptions {
  reconnect?: false | { initialMs?: number; maxMs?: number }
  /** How long End keeps trying to tell the service when the socket is down. */
  closeTimeoutMs?: number
  WebSocketImpl?: typeof WebSocket
  log?: (line: string) => void
}

const MAX_QUEUED = 200

export class NotesClient {
  state: NotesState = 'off'
  /** Last refusal from the service (bad token, unknown talk, …). */
  error: string | null = null
  reconnects = 0
  private ws: WebSocket | null = null
  private session: { talkId: string; sessionId: string } | null = null
  private resumed: 'reconnect' | 'app_restart' | null = null
  private ready = false
  private ending = false
  private everOpened = false
  private attempts = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private endTimer: ReturnType<typeof setTimeout> | null = null
  private counter = 0
  private queue: Array<Record<string, unknown>> = []
  private noteListeners = new Set<(n: TeammateNote) => void>()
  private withdrawListeners = new Set<(w: TeammateNoteWithdrawn & { reason?: string }) => void>()
  private readonly handoffListeners = new Set<(h: TeammateHandoff) => void>()
  private stateListeners = new Set<(s: NotesState) => void>()
  private readonly log: (line: string) => void

  constructor(
    readonly url: string,
    private readonly appToken: string,
    private readonly opts: NotesClientOptions = {},
  ) {
    this.log = opts.log ?? (line => console.log(line))
  }

  onNote(fn: (n: TeammateNote) => void) {
    this.noteListeners.add(fn)
  }
  onWithdrawn(fn: (w: TeammateNoteWithdrawn & { reason?: string }) => void) {
    this.withdrawListeners.add(fn)
  }
  /** T14: a teammate says they're taking over. */
  onHandoff(fn: (h: TeammateHandoff) => void) {
    this.handoffListeners.add(fn)
  }
  onState(fn: (s: NotesState) => void) {
    this.stateListeners.add(fn)
  }

  /** Start (or, after an app restart, resume) the live route for this session. */
  open(talkId: string, sessionId: string, resumed?: 'app_restart') {
    this.clearTimers()
    this.ws?.close()
    this.session = { talkId, sessionId }
    this.resumed = resumed ?? null
    this.ending = false
    this.everOpened = false
    this.error = null
    this.queue = []
    this.attempts = 0
    this.connect()
  }

  /** End: tell the service (it expires anything not yet shown) and stop. */
  close() {
    if (!this.session || this.ending) return
    this.ending = true
    if (this.ready) return this.finish()
    // Down at End: keep trying briefly so the service still hears it.
    this.endTimer = setTimeout(() => this.stop('closed'), this.opts.closeTimeoutMs ?? 30_000)
  }

  /** What the lens did with a note. Queued while disconnected. */
  report(noteId: string, revision: number, state: NoteReport) {
    if (!this.session) return
    const msg = { type: 'note_state', session_id: this.session.sessionId, note_id: noteId, revision, state }
    if (this.ready) this.send(msg)
    else if (this.queue.push(msg) > MAX_QUEUED) this.queue.shift()
  }

  private connect() {
    const Impl = this.opts.WebSocketImpl ?? globalThis.WebSocket
    this.setState('connecting')
    const ws = new Impl(this.url)
    this.ws = ws
    this.ready = false
    ws.onopen = () => {
      if (this.ws !== ws || !this.session) return
      this.attempts = 0
      if (this.everOpened) this.reconnects += 1
      const resumed = this.everOpened ? 'reconnect' : this.resumed
      this.everOpened = true
      this.send({ type: 'relay_hello', talk_id: this.session.talkId, session_id: this.session.sessionId, app_token: this.appToken, ...(resumed ? { resumed } : {}) })
    }
    ws.onmessage = ev => {
      if (this.ws === ws) this.receive(String(ev.data))
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ready = false
      if (this.state === 'refused' || !this.session) return
      this.setState('closed')
      this.scheduleReconnect()
    }
    ws.onerror = () => {}
  }

  private receive(raw: string) {
    let m: Record<string, unknown>
    try {
      m = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return this.log('[notes] bad JSON from the service')
    }
    switch (m.type) {
      case 'relay_ready':
        this.ready = true
        this.setState('open')
        for (const q of this.queue.splice(0)) this.send(q)
        if (this.ending) this.finish()
        return
      case 'relay_error':
        this.error = String(m.reason ?? 'refused')
        this.log(`[notes] refused by the service: ${this.error}`)
        this.stop('refused')
        return
      case 'teammate_note': {
        const check = validateMessage(m)
        if (!check.ok || check.message.type !== 'teammate_note') return this.log(`[notes] bad teammate_note: ${check.ok ? 'wrong type' : check.error}`)
        const n = check.message
        if (n.session_id !== this.session?.sessionId) return this.log(`[notes] note for another session ignored`)
        this.send({ type: 'note_state', session_id: n.session_id, note_id: n.note_id, revision: n.revision, state: 'delivered' })
        for (const fn of this.noteListeners) fn(n)
        return
      }
      case 'teammate_note_withdrawn': {
        const check = validateMessage(m)
        if (!check.ok || check.message.type !== 'teammate_note_withdrawn') return this.log('[notes] bad teammate_note_withdrawn')
        if (check.message.session_id !== this.session?.sessionId) return
        const reason = typeof m.reason === 'string' ? m.reason : undefined
        for (const fn of this.withdrawListeners) fn({ ...check.message, ...(reason ? { reason } : {}) })
        return
      }
      case 'teammate_handoff': {
        const check = validateMessage(m)
        if (!check.ok || check.message.type !== 'teammate_handoff') return this.log('[notes] bad teammate_handoff')
        if (check.message.session_id !== this.session?.sessionId) return
        for (const fn of this.handoffListeners) fn(check.message)
        return
      }
      default:
        this.log(`[notes] unknown message ${String(m.type)}`)
    }
  }

  private finish() {
    if (this.session) this.send({ type: 'session_closed', session_id: this.session.sessionId })
    this.stop('off')
  }

  private stop(state: NotesState) {
    this.clearTimers()
    this.session = null
    this.ready = false
    const ws = this.ws
    this.ws = null
    this.setState(state)
    ws?.close()
  }

  private scheduleReconnect() {
    if (this.opts.reconnect === false || this.retryTimer || !this.session) return
    const cfg = this.opts.reconnect || {}
    const delay = Math.min(cfg.maxMs ?? 2000, (cfg.initialMs ?? 250) * 2 ** this.attempts)
    this.attempts += 1
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (this.session) this.connect()
    }, delay)
  }

  private clearTimers() {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.endTimer) clearTimeout(this.endTimer)
    this.retryTimer = this.endTimer = null
  }

  private send(body: Record<string, unknown>) {
    if (this.ws?.readyState !== 1) return false
    this.ws.send(JSON.stringify({ v: 0, msg_id: `an-${Date.now().toString(36)}-${++this.counter}`, ...body }))
    return true
  }

  private setState(s: NotesState) {
    if (s === this.state) return
    this.state = s
    for (const fn of this.stateListeners) fn(s)
  }
}
