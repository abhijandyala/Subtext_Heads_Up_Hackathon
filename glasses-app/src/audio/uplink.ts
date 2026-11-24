// Sends audio frames and audio-related control messages to the gateway, in
// order, without ever losing audio silently.
//
// - One ordered queue holds frames and control messages (capture_gap,
//   capture_status), so a gap report always precedes the audio after it.
// - Backpressure: frames wait in our queue while the socket's own buffer is
//   above `maxBufferedBytes`, or while the socket is closed.
// - The queue holds at most `maxQueueMs` of audio. Beyond that the OLDEST
//   frames are dropped and the loss is reported: a capture_gap goes out before
//   the next frame, which starts a new wire segment so the receiver sees a
//   legitimate jump instead of corrupted continuity.
// - seq is assigned at send time, so it is contiguous for everything sent.
import { encodeAudioFrame, samplesToMs, type AudioSpeakerRole } from '../contract/audio-frame'
import { CONTRACT_VERSION, type AbhiToAdhvik, type CaptureGap } from '../contract/events'
import type { MicSource } from '../bridge/types'
import type { GapReason, Placement } from './timeline'

export interface UplinkSink {
  send(msg: AbhiToAdhvik): boolean
  sendAudio(frame: Uint8Array): boolean
  isOpen(): boolean
  nextId(): string
  readonly bufferedAmount: number
}

export interface UplinkFrameMeta {
  source: MicSource
  speakerRole: AudioSpeakerRole
  direction: number | null
}

type Item =
  | { kind: 'frame'; placement: Placement; pcm: Uint8Array; meta: UplinkFrameMeta }
  | { kind: 'control'; msg: AbhiToAdhvik }

export interface UplinkOptions {
  maxQueueMs?: number
  maxBufferedBytes?: number
}

export interface UplinkStats {
  sent: number
  dropped: number
  queued: number
  maxQueued: number
  maxBuffered: number
  gapsReported: number
}

export class AudioUplink {
  readonly stats: UplinkStats = { sent: 0, dropped: 0, queued: 0, maxQueued: 0, maxBuffered: 0, gapsReported: 0 }
  private queue: Item[] = []
  private queuedFrames = 0
  private seq = 0
  private wireSegment = -1
  private lastTimelineSegment: number | null = null
  /** Audio dropped from the queue, waiting to be reported before the next frame. */
  private dropped: { fromMs: number; toMs: number; whileClosed: boolean } | null = null
  private readonly maxQueueFrames: number
  private readonly maxBufferedBytes: number

  constructor(
    private sink: UplinkSink,
    readonly sessionId: string,
    opts: UplinkOptions = {},
  ) {
    this.maxQueueFrames = Math.max(1, Math.round((opts.maxQueueMs ?? 10_000) / 100))
    this.maxBufferedBytes = opts.maxBufferedBytes ?? 64 * 1024
  }

  enqueueFrame(placement: Placement, pcm: Uint8Array, meta: UplinkFrameMeta) {
    if (placement.gap) this.enqueueGap(placement.gap.fromMs, placement.gap.toMs, placement.gap.reason)
    this.queue.push({ kind: 'frame', placement, pcm, meta })
    this.queuedFrames += 1
    while (this.queuedFrames > this.maxQueueFrames) this.dropOldestFrame()
    this.stats.maxQueued = Math.max(this.stats.maxQueued, this.queuedFrames)
    this.flush()
  }

  enqueueControl(msg: AbhiToAdhvik) {
    this.queue.push({ kind: 'control', msg })
    this.flush()
  }

  enqueueGap(fromMs: number, toMs: number, reason: GapReason) {
    if (toMs <= fromMs) return
    this.enqueueControl(this.gapMessage(fromMs, toMs, reason))
  }

  /** Sends as much as the socket accepts right now. Safe to call often. */
  flush() {
    while (this.queue.length > 0 && this.sink.isOpen()) {
      const item = this.queue[0]
      if (item.kind === 'control') {
        if (!this.sink.send(item.msg)) break
        if (item.msg.type === 'capture_gap') this.stats.gapsReported += 1
        this.queue.shift()
        continue
      }
      if (this.sink.bufferedAmount > this.maxBufferedBytes) break
      if (!this.sendFrame(item)) break
      this.queue.shift()
      this.queuedFrames -= 1
    }
    this.stats.queued = this.queuedFrames
    this.stats.maxBuffered = Math.max(this.stats.maxBuffered, this.sink.bufferedAmount)
  }

  /** Resolves true once everything queued has left our queue and the socket buffer. */
  async drain(timeoutMs = 2000, pollMs = 20): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      this.flush()
      if (this.queue.length === 0 && this.sink.bufferedAmount === 0) return true
      if (Date.now() >= deadline) return false
      await new Promise(r => setTimeout(r, pollMs))
    }
  }

  private sendFrame(item: Extract<Item, { kind: 'frame' }>): boolean {
    // Report queue losses before the audio that follows them.
    if (this.dropped) {
      const { fromMs, toMs, whileClosed } = this.dropped
      if (!this.sink.send(this.gapMessage(fromMs, toMs, whileClosed ? 'network' : 'queue_overflow'))) return false
      this.stats.gapsReported += 1
      this.dropped = null
      this.wireSegment += 1
      this.lastTimelineSegment = item.placement.segmentId
    } else if (item.placement.segmentId !== this.lastTimelineSegment) {
      this.wireSegment += 1
      this.lastTimelineSegment = item.placement.segmentId
    }

    const bytes = encodeAudioFrame(
      {
        source: item.meta.source,
        speakerRole: item.meta.speakerRole,
        direction: item.meta.direction,
        segmentId: this.wireSegment,
        seq: this.seq,
        sampleOffset: item.placement.sampleOffset,
        capturedMs: item.placement.capturedMs,
      },
      item.pcm,
    )
    if (!this.sink.sendAudio(bytes)) return false
    this.seq += 1
    this.stats.sent += 1
    return true
  }

  private dropOldestFrame() {
    const i = this.queue.findIndex(it => it.kind === 'frame')
    if (i < 0) return
    const [item] = this.queue.splice(i, 1) as Array<Extract<Item, { kind: 'frame' }>>
    this.queuedFrames -= 1
    this.stats.dropped += 1
    const fromMs = samplesToMs(item.placement.sampleOffset)
    const toMs = samplesToMs(item.placement.sampleOffset + item.placement.samples)
    const whileClosed = !this.sink.isOpen()
    this.dropped = this.dropped
      ? { fromMs: Math.min(this.dropped.fromMs, fromMs), toMs: Math.max(this.dropped.toMs, toMs), whileClosed: this.dropped.whileClosed || whileClosed }
      : { fromMs, toMs, whileClosed }
  }

  private gapMessage(fromMs: number, toMs: number, reason: GapReason): CaptureGap {
    return {
      v: CONTRACT_VERSION,
      type: 'capture_gap',
      msg_id: this.sink.nextId(),
      session_id: this.sessionId,
      from_ms: Math.round(fromMs),
      to_ms: Math.round(toMs),
      reason,
    }
  }
}
