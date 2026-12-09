// Live mode (Step 4): one pitch on the glasses, talking to the deployed speech-service.
//
//   glasses mic ──250 ms PCM──▶ pushAudio() ──32-byte header + PCM──▶ wss://…/session
//   lens ◀── view() ◀── G2 SessionModel ◀── cue_show / pause_start / … JSON ◀──┘
//
// The rules for what the lens shows are the Even G2 app's, copied into lib/g2/ (model.ts:
// cues wait for a pause, stale guard, cooldown, …), so both glasses behave the same.
// This file only adds the connection around them, as glasses-app/src/transport/gateway-client.ts
// does on G2:
//   - session_start on open; after a drop, reconnect with growing, randomized delays and send
//     session_start again with the same session_id and resumed: 'reconnect' (contract §G17);
//   - audio that can't be sent while the socket is down is dropped, not queued (a late cue is a
//     wrong cue), and reported with capture_gap once the socket is back. The next frame starts a
//     new segment whose sample_offset matches the time since Start, so the gap shows up as a jump;
//   - session_end on End, then the socket closes when the review arrives (or after 5 s).
// Nothing here touches wx, timers or the clock directly: the page passes them in, and the
// tests pass fakes (lib/live.test.ts).
import { SessionModel } from './g2/model.ts'
import { visibleMainCue, visibleNote } from './g2/derive.ts'
import { encodeAudioFrame, BYTES_PER_SAMPLE, SAMPLE_RATE } from './g2/audio-frame.ts'
import type { AdhvikToAbhi } from './g2/events.ts'
import type { LensView } from './view.ts'
import type { DemoPhase } from './demo.ts'

export interface SocketHandlers {
  onOpen(): void
  onMessage(data: string | ArrayBuffer): void
  /** The socket is gone (closed by either side, or failed to open). Called once. */
  onClose(code: number | null, reason: string): void
}

export interface SocketLike {
  send(data: string | ArrayBuffer): void
  close(): void
}

/** Opens a WebSocket with these upgrade headers (the token goes in Authorization). */
export type OpenSocket = (url: string, headers: Record<string, string>, on: SocketHandlers) => SocketLike

export interface Clock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(timer: unknown): void
}

export interface LiveOptions {
  /** wss://<speech-service domain>, no path. */
  server: string
  token: string
  talkId: string
  openSocket: OpenSocket
  clock: Clock
  /** Called after anything that may change the lens. */
  onChange?: () => void
  log?: (line: string) => void
  sessionId?: string
  /** Reconnect delays: first, doubling up to max, each scaled by 0.5–1.0 at random. */
  retryFirstMs?: number
  retryMaxMs?: number
  random?: () => number
  /** After End, close the socket this long after session_end if no review came. */
  endGraceMs?: number
}

export type LinkPhase = 'connecting' | 'open' | 'reconnecting' | 'closed'

const MAX_SEEN_IDS = 500

export class LiveSession {
  sessionId: string
  model = new SessionModel()
  link: LinkPhase = 'closed'
  /** Frames sent, frames dropped while the socket was down, and reconnects: for the debug line. */
  sent = 0
  dropped = 0
  reconnects = 0
  reviewed = false

  socket: SocketLike | null = null
  everOpened = false
  ended = false
  disposed = false
  attempts = 0
  retryTimer: unknown = null
  endTimer: unknown = null
  seen: string[] = []
  seenSet = new Set<string>()
  n = 0
  startedAt = 0
  // Audio timeline (contract audio-frame.ts): samples since Start, including dropped ones.
  seq = 0
  segmentId = 0
  sampleOffset = 0
  newSegment = false
  gapFromMs: number | null = null

  opts: LiveOptions

  constructor(opts: LiveOptions) {
    this.opts = opts
    this.sessionId = opts.sessionId ?? `rokid-${opts.clock.now().toString(36)}`
  }

  // ---- lifecycle -------------------------------------------------------------

  /** Start pressed (on Rokid: the cue page opened). Connects; the session itself starts when the
   *  socket first opens, so the lens says "Connecting" until then (G2's rules would say
   *  "Reconnecting" for a running session without a socket), and audio from before that
   *  moment isn't part of the session. */
  start() {
    this.connect()
  }

  /** End: tell the server, show "Ended", close once the review is in. A second End does nothing. */
  end() {
    if (this.ended) return
    this.ended = true
    this.clearRetry()
    const at = this.audioMs()
    this.sendJson({ type: 'session_end', session_id: this.sessionId, ended_wall: new Date(this.opts.clock.now()).toISOString(), at_ms: at })
    this.model.end(at)
    if (this.socket) this.endTimer = this.opts.clock.setTimeout(() => this.closeSocket(), this.opts.endGraceMs ?? 5000)
    else this.link = 'closed'
    this.changed()
  }

  /** The page is going away: stop everything, no more callbacks. */
  dispose() {
    if (!this.ended) this.end()
    this.disposed = true
    this.clearRetry()
    if (this.endTimer) this.opts.clock.clearTimeout(this.endTimer)
    this.closeSocket()
  }

  get phase(): DemoPhase {
    const p = this.model.state.phase
    return p === 'armed' || p === 'live' ? 'live' : p === 'ended' ? 'ended' : 'idle'
  }

  view(): LensView {
    return this.model.view()
  }

  /** Changes when a different cue or teammate note takes the lens: the page then shows
   *  every line again (a new cue on G2 always shows, even after a tap hid the last one). */
  contentKey(): string {
    return `${visibleMainCue(this.model.state)?.cue_id ?? ''}|${visibleNote(this.model.state)?.note_id ?? ''}`
  }

  /** Position on the audio timeline, in ms since Start. */
  audioMs(): number {
    return Math.round((this.sampleOffset * 1000) / SAMPLE_RATE)
  }

  // ---- audio -----------------------------------------------------------------

  /** One chunk from the recorder: 16 kHz mono s16le PCM. Returns false if it was dropped. */
  pushAudio(pcm: ArrayBuffer): boolean {
    if (this.ended) return false
    let bytes = new Uint8Array(pcm)
    if (bytes.length % BYTES_PER_SAMPLE) bytes = bytes.subarray(0, bytes.length - 1)
    const samples = bytes.length / BYTES_PER_SAMPLE
    if (!samples) return false
    if (!this.everOpened) return false
    if (this.link !== 'open' || !this.socket) {
      if (this.gapFromMs === null) this.gapFromMs = this.audioMs()
      this.newSegment = this.everOpened
      this.sampleOffset += samples
      this.dropped += 1
      return false
    }
    if (this.newSegment) {
      this.segmentId += 1
      this.newSegment = false
    }
    const frame = encodeAudioFrame(
      { source: 'glasses', speakerRole: 'unknown', direction: null, segmentId: this.segmentId, seq: this.seq, sampleOffset: this.sampleOffset, capturedMs: this.opts.clock.now() - this.startedAt },
      bytes,
    )
    this.seq += 1
    this.sampleOffset += samples
    this.sent += 1
    this.socket.send(frame.buffer as ArrayBuffer)
    return true
  }

  /** The recorder started, stopped or failed. "Mic disconnected" outranks every other status. */
  setMic(ok: boolean, reason = '') {
    const was = this.model.state.capture
    this.model.setCapture(ok ? 'ok' : 'mic_disconnected')
    if ((was === 'ok') !== ok || reason) {
      this.sendJson({ type: 'capture_status', session_id: this.sessionId, state: ok ? (was === 'ok' ? 'ok' : 'resumed') : 'broken', at_ms: this.audioMs(), ...(reason ? { reason } : {}) })
    }
    this.changed()
  }

  // ---- socket ----------------------------------------------------------------

  connect() {
    if (this.disposed || this.ended) return
    this.link = this.everOpened ? 'reconnecting' : 'connecting'
    this.model.setLink('connecting')
    const url = `${this.opts.server.replace(/\/+$/, '')}/session`
    let mine: SocketLike | null = null
    let done = false
    const isCurrent = () => !done && this.socket === mine
    mine = this.opts.openSocket(url, { Authorization: `Bearer ${this.opts.token}` }, {
      onOpen: () => {
        if (!isCurrent()) return
        const resumed = this.everOpened
        if (resumed) this.reconnects += 1
        else {
          this.startedAt = this.opts.clock.now()
          this.model.start(this.sessionId)
        }
        this.everOpened = true
        this.attempts = 0
        this.link = 'open'
        this.model.setLink('open')
        this.log(`[live] socket open${resumed ? ' (resumed)' : ''}`)
        this.sendJson({
          type: 'session_start',
          talk_id: this.opts.talkId,
          session_id: this.sessionId,
          started_wall: new Date(this.startedAt).toISOString(),
          audio: { encoding: 's16le', sample_rate: 16000, channels: 1 },
          mic_source: 'glasses',
          ...(resumed ? { resumed: 'reconnect' } : {}),
        })
        if (this.gapFromMs !== null) {
          this.sendJson({ type: 'capture_gap', session_id: this.sessionId, from_ms: this.gapFromMs, to_ms: this.audioMs(), reason: 'network' })
          this.gapFromMs = null
        }
        this.changed()
      },
      onMessage: data => {
        if (!isCurrent() || typeof data !== 'string') return
        let m: AdhvikToAbhi
        try {
          m = JSON.parse(data)
        } catch {
          return this.log('[live] unreadable message')
        }
        if (!m || typeof m !== 'object' || typeof m.type !== 'string') return
        if (m.msg_id) {
          if (this.seenSet.has(m.msg_id)) return
          this.seen.push(m.msg_id)
          this.seenSet.add(m.msg_id)
          if (this.seen.length > MAX_SEEN_IDS) this.seenSet.delete(this.seen.shift()!)
        }
        this.model.receive(m, this.opts.clock.now(), this.audioMs())
        if (m.type === 'session_review') {
          this.reviewed = true
          if (this.ended) this.closeSocket()
        }
        this.changed()
      },
      onClose: (code, reason) => {
        if (done) return
        done = true
        if (this.socket !== mine) return
        this.socket = null
        this.log(`[live] socket closed${code ? ` ${code}` : ''}${reason ? ` (${reason})` : ''}`)
        if (this.ended || this.disposed) {
          this.link = 'closed'
          this.model.setLink('closed')
        } else {
          this.link = 'reconnecting'
          this.model.setLink('closed')
          this.scheduleReconnect()
        }
        this.changed()
      },
    })
    this.socket = mine
  }

  scheduleReconnect() {
    if (this.retryTimer || this.disposed || this.ended) return
    const first = this.opts.retryFirstMs ?? 1000
    const max = this.opts.retryMaxMs ?? 15_000
    const base = Math.min(max, first * 2 ** this.attempts)
    const delay = Math.round(base * (0.5 + 0.5 * (this.opts.random ?? Math.random)()))
    this.attempts += 1
    this.log(`[live] reconnecting in ${delay} ms (attempt ${this.attempts})`)
    this.retryTimer = this.opts.clock.setTimeout(() => {
      this.retryTimer = null
      this.connect()
    }, delay)
  }

  clearRetry() {
    if (this.retryTimer) this.opts.clock.clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  closeSocket() {
    const s = this.socket
    this.socket = null
    this.link = 'closed'
    this.model.setLink('closed')
    if (s) {
      try {
        s.close()
      } catch {
        // already gone
      }
    }
    if (!this.disposed) this.changed()
  }

  sendJson(body: Record<string, unknown>) {
    if (!this.socket || this.link !== 'open') return
    this.n += 1
    this.socket.send(JSON.stringify({ v: 0, msg_id: `${this.sessionId}-${this.n}`, ...body }))
  }

  changed() {
    if (!this.disposed) this.opts.onChange?.()
  }

  log(line: string) {
    this.opts.log?.(line)
  }
}
