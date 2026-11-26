// One live session's audio path: mic frames → health → timeline → ordered
// uplink. Health decides when the mic is broken (not quiet), reports it to
// the gateway, re-arms the host's audio push, and opens a new segment with a
// reported gap when audio returns.
import type { MicSource } from '../bridge/types'
import { CONTRACT_VERSION } from '../contract/events'
import type { MicCapture } from './capture'
import { CaptureHealth, type HealthEvent, type HealthOptions } from './health'
import { AudioTimeline, type TimelineOptions } from './timeline'
import { AudioUplink, type UplinkOptions, type UplinkSink } from './uplink'

export interface AudioProgress {
  endMs: number
  segmentId: number
  seq: number
  wireSegment: number
}

/** What the wearer should be told about capture. */
export type CaptureStatus = 'listening' | 'mic_disconnected'

export interface AudioSessionOptions {
  timeline?: TimelineOptions
  uplink?: UplinkOptions
  health?: HealthOptions
  /** Timer period for flushing and health checks. */
  tickMs?: number
  now?: () => number
  onStatus?: (status: CaptureStatus) => void
  onHealthEvent?: (e: HealthEvent) => void
  log?: (line: string) => void
}

export class AudioSession {
  readonly timeline: AudioTimeline
  readonly uplink: AudioUplink
  readonly health: CaptureHealth
  status: CaptureStatus = 'listening'
  private unsubscribe: (() => void) | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly now: () => number
  private readonly log: (line: string) => void

  constructor(
    private mic: MicCapture,
    private sink: UplinkSink,
    readonly sessionId: string,
    readonly startedAt: number,
    private opts: AudioSessionOptions = {},
  ) {
    this.now = opts.now ?? (() => performance.now())
    this.log = opts.log ?? (line => console.log(line))
    this.timeline = new AudioTimeline(startedAt, opts.timeline)
    this.uplink = new AudioUplink(sink, sessionId, opts.uplink)
    this.health = new CaptureHealth(e => this.onHealth(e), opts.health)

    this.unsubscribe = mic.onFrame(frame => {
      this.health.frame(frame.receivedAt) // may emit 'resumed' first
      const placement = this.timeline.place(frame.pcm, frame.receivedAt)
      this.uplink.enqueueFrame(placement, frame.pcm, {
        source: frame.source,
        speakerRole: frame.speakerRole,
        direction: frame.direction,
      })
    })
    this.timer = setInterval(() => {
      this.health.tick(this.now())
      this.uplink.flush()
    }, opts.tickMs ?? 100)
  }

  async start(source: MicSource): Promise<boolean> {
    this.health.start(this.now())
    const ok = await this.mic.start(source)
    if (!ok) this.log(`[audio] mic start refused (${source}); health will report and keep re-arming`)
    return ok
  }

  /** The gateway socket came back (G17): resend audio that may have died with the old one. */
  socketReopened() {
    this.uplink.socketReopened()
  }

  /** Back in the foreground (G16). The host may have stopped pushing audio
   *  while we were away (Android suspends the WebView), so re-enable it and
   *  start a new segment: if frames stopped, the missing span is reported as
   *  app_backgrounded; if they kept flowing (iOS), no gap is reported. */
  foregrounded() {
    this.timeline.newSegment('app_backgrounded')
    void this.mic.rearm()
  }

  /** What an app restart needs to continue this session's audio. */
  progress(): AudioProgress {
    return { endMs: Math.round(this.timeline.endMs), segmentId: this.timeline.segmentId, ...this.uplink.position }
  }

  /** Continue a persisted session after an app restart. `seqMargin` skips seq
   *  numbers that may have been sent after the last save. */
  resumeFrom(p: AudioProgress, seqMargin: number) {
    this.timeline.resumeAt(p.endMs, p.segmentId, 'app_restarted')
    this.uplink.resumeFrom(p.seq + seqMargin, p.wireSegment)
  }

  /** ms since session start, on the same clock as the audio timeline. */
  elapsedMs(at = this.now()): number {
    return Math.round(at - this.startedAt)
  }

  /** Lets the frame in flight arrive (≤ `tailMs`) so audio up to the End press
   *  isn't cut off, stops the mic, then waits (bounded) for queued audio to leave. */
  async stop(drainTimeoutMs = 2000, tailMs = 150): Promise<{ drained: boolean }> {
    if (this.status === 'listening') {
      await new Promise<void>(resolve => {
        const timer = setTimeout(done, tailMs)
        const off = this.mic.onFrame(done)
        function done() {
          clearTimeout(timer)
          off()
          resolve()
        }
      })
    }
    this.health.stop()
    await this.mic.stop()
    this.unsubscribe?.()
    this.unsubscribe = null
    const drained = await this.uplink.drain(drainTimeoutMs)
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    return { drained }
  }

  private onHealth(e: HealthEvent) {
    this.opts.onHealthEvent?.(e)
    switch (e.type) {
      case 'broken':
        this.log(`[audio] capture BROKEN (${e.reason}) at ${this.elapsedMs(e.at)}ms`)
        this.uplink.enqueueControl({
          v: CONTRACT_VERSION,
          type: 'capture_status',
          msg_id: this.sink.nextId(),
          session_id: this.sessionId,
          state: 'broken',
          at_ms: this.elapsedMs(e.at),
          reason: e.reason,
        })
        this.timeline.newSegment('mic_lost')
        this.setStatus('mic_disconnected')
        return
      case 'rearm':
        this.log(`[audio] re-arming mic (attempt ${e.attempt})`)
        void this.mic.rearm()
        return
      case 'resumed':
        this.log(`[audio] capture RESUMED after ${Math.round(e.at - e.brokenAt)}ms broken`)
        this.uplink.enqueueControl({
          v: CONTRACT_VERSION,
          type: 'capture_status',
          msg_id: this.sink.nextId(),
          session_id: this.sessionId,
          state: 'resumed',
          at_ms: this.elapsedMs(e.at),
        })
        this.setStatus('listening')
        return
      default:
        return // stalled / recovered_from_stall: internal only
    }
  }

  private setStatus(status: CaptureStatus) {
    if (status === this.status) return // "Mic disconnected" is shown once per outage
    this.status = status
    this.opts.onStatus?.(status)
  }
}
