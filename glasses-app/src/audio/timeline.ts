// Places every captured frame on the session's audio timeline (contract §3,
// audio-frame.ts): sample offsets since session start, grouped in segments.
//
// Rules
// - Inside a segment, offsets advance by exactly the samples received, so
//   arrival jitter (the simulator alternates 64/128 ms) never bends time.
// - A new segment starts after a mic loss, a restart, or a resync; it begins at
//   the offset matching wall-clock time, and the jump is reported as a gap.
// - Resync: if frames were lost without a full stall, the sample timeline
//   falls behind wall-clock. When it stays more than `resyncLagMs` behind for
//   `resyncSustainMs`, start a new segment. A late burst that catches up quickly
//   (BLE batching) does not trigger it.
// - A new segment never starts before the previous one ended (no overlap).
import { SAMPLE_RATE, BYTES_PER_SAMPLE } from './pcm'

export type GapReason = 'mic_stalled' | 'mic_lost' | 'app_backgrounded' | 'app_restarted' | 'network' | 'queue_overflow'

export interface Placement {
  segmentId: number
  /** samples since session start */
  sampleOffset: number
  samples: number
  /** ms since session start when the app received the frame */
  capturedMs: number
  /** Set on the first frame of a new segment (not the very first segment). */
  gap?: { fromMs: number; toMs: number; reason: GapReason }
}

export interface TimelineOptions {
  resyncLagMs?: number
  resyncSustainMs?: number
}

const msToSamples = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000)
const samplesToMs = (s: number) => (s * 1000) / SAMPLE_RATE

export class AudioTimeline {
  segmentId = 0
  /** Lag of the sample clock behind wall-clock at the last frame, in ms. */
  lagMs = 0
  resyncs = 0
  private nextOffset: number | null = null
  private pending: GapReason | null = null
  private lagSince: number | null = null
  private readonly resyncLagMs: number
  private readonly resyncSustainMs: number

  constructor(
    /** performance.now() at Start */
    readonly startedAt: number,
    opts: TimelineOptions = {},
  ) {
    this.resyncLagMs = opts.resyncLagMs ?? 1000
    this.resyncSustainMs = opts.resyncSustainMs ?? 500
  }

  /** The next frame begins a new segment, and the jump is reported with this
   *  reason. Before the first frame, it makes the missing lead-in a reported
   *  gap (audio never arrived after Start). */
  newSegment(reason: GapReason) {
    this.pending = reason
  }

  /** After an app restart mid-session: continue the persisted timeline. The
   *  next frame opens a new segment and the time since `endMs` is reported as
   *  a gap with `reason`. */
  resumeAt(endMs: number, segmentId: number, reason: GapReason) {
    this.nextOffset = msToSamples(endMs)
    this.segmentId = segmentId
    this.pending = reason
  }

  /** End of the audio received so far, in ms since session start. */
  get endMs(): number {
    return this.nextOffset === null ? 0 : samplesToMs(this.nextOffset)
  }

  place(pcm: Uint8Array, receivedAt: number): Placement {
    const samples = Math.floor(pcm.length / BYTES_PER_SAMPLE)
    const capturedMs = receivedAt - this.startedAt
    // Where this frame would start if it ended exactly when it arrived.
    const wallStart = Math.max(0, msToSamples(capturedMs) - samples)

    let start: number
    let gap: Placement['gap']

    if (this.nextOffset === null) {
      start = wallStart // first frame of the session
      if (this.pending && start > 0) gap = { fromMs: 0, toMs: samplesToMs(start), reason: this.pending }
      this.pending = null
    } else if (this.pending) {
      start = Math.max(wallStart, this.nextOffset)
      // A restart with no lost time still opens a new segment, but isn't a gap.
      if (start > this.nextOffset) {
        gap = { fromMs: samplesToMs(this.nextOffset), toMs: samplesToMs(start), reason: this.pending }
      }
      this.segmentId += 1
      this.pending = null
      this.lagSince = null
    } else {
      start = this.nextOffset
      const lagMs = samplesToMs(wallStart - this.nextOffset)
      if (lagMs > this.resyncLagMs) {
        this.lagSince ??= receivedAt
        if (receivedAt - this.lagSince >= this.resyncSustainMs) {
          gap = { fromMs: samplesToMs(this.nextOffset), toMs: samplesToMs(wallStart), reason: 'mic_stalled' }
          start = wallStart
          this.segmentId += 1
          this.resyncs += 1
          this.lagSince = null
        }
      } else {
        this.lagSince = null
      }
    }

    this.nextOffset = start + samples
    this.lagMs = samplesToMs(wallStart - start)
    return { segmentId: this.segmentId, sampleOffset: start, samples, capturedMs, gap }
  }
}
