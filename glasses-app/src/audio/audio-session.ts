// One live session's audio path: mic frames → timeline → ordered uplink.
// Capture health (G6) plugs in here too.
import type { MicSource } from '../bridge/types'
import type { MicCapture } from './capture'
import { AudioTimeline, type TimelineOptions } from './timeline'
import { AudioUplink, type UplinkOptions, type UplinkSink } from './uplink'

export interface AudioSessionOptions {
  timeline?: TimelineOptions
  uplink?: UplinkOptions
  /** How often queued audio is retried while the socket is busy/closed. */
  flushEveryMs?: number
  now?: () => number
}

export class AudioSession {
  readonly timeline: AudioTimeline
  readonly uplink: AudioUplink
  private unsubscribe: (() => void) | null = null
  private flushTimer: ReturnType<typeof setInterval> | null = null
  private readonly now: () => number

  constructor(
    private mic: MicCapture,
    sink: UplinkSink,
    readonly sessionId: string,
    readonly startedAt: number,
    opts: AudioSessionOptions = {},
  ) {
    this.now = opts.now ?? (() => performance.now())
    this.timeline = new AudioTimeline(startedAt, opts.timeline)
    this.uplink = new AudioUplink(sink, sessionId, opts.uplink)
    this.unsubscribe = mic.onFrame(frame => {
      const placement = this.timeline.place(frame.pcm, frame.receivedAt)
      this.uplink.enqueueFrame(placement, frame.pcm, {
        source: frame.source,
        speakerRole: frame.speakerRole,
        direction: frame.direction,
      })
    })
    this.flushTimer = setInterval(() => this.uplink.flush(), opts.flushEveryMs ?? 100)
  }

  async start(source: MicSource): Promise<boolean> {
    return this.mic.start(source)
  }

  /** ms since session start, on the same clock as the audio timeline. */
  elapsedMs(): number {
    return Math.round(this.now() - this.startedAt)
  }

  /** Lets the frame in flight arrive (≤ `tailMs`) so audio up to the End press
   *  isn't cut off, stops the mic, then waits (bounded) for queued audio to leave. */
  async stop(drainTimeoutMs = 2000, tailMs = 150): Promise<{ drained: boolean }> {
    await new Promise<void>(resolve => {
      const timer = setTimeout(done, tailMs)
      const off = this.mic.onFrame(done)
      function done() {
        clearTimeout(timer)
        off()
        resolve()
      }
    })
    await this.mic.stop()
    this.unsubscribe?.()
    this.unsubscribe = null
    const drained = await this.uplink.drain(drainTimeoutMs)
    if (this.flushTimer) clearInterval(this.flushTimer)
    this.flushTimer = null
    return { drained }
  }
}
