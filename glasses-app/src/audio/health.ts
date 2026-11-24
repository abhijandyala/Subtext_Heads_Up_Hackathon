// Capture health: is the mic delivering frames? (PRD p.9, p.23: a missing
// audio stream is a fault, never a thoughtful pause.)
//
// Silence still produces frames (measured in G4), so "no frames" means the
// capture path is broken, not that the speaker is quiet.
//
//   starting ──first frame──▶ ok ──no frame 300 ms──▶ stalled ──1.5 s──▶ broken
//      │                       ▲                         │                 │
//      └──no frame 2 s──▶ broken                frame ───┘     frame ──────┘ (resumed)
//
// While broken, `rearm` fires every 2 s so the caller can re-enable the host's
// audio push (needed after Android suspends the WebView, or a host hiccup).
// Pure logic with explicit timestamps; the caller drives tick().

export type HealthState = 'idle' | 'starting' | 'ok' | 'stalled' | 'broken'
export type BrokenReason = 'no_audio_after_start' | 'frames_stopped'

export type HealthEvent =
  | { type: 'stalled'; at: number; lastFrameAt: number }
  | { type: 'broken'; at: number; reason: BrokenReason; lastFrameAt: number | null }
  | { type: 'rearm'; at: number; attempt: number }
  | { type: 'resumed'; at: number; brokenAt: number; lastFrameAt: number | null }
  | { type: 'recovered_from_stall'; at: number; stalledFor: number }

export interface HealthOptions {
  stallMs?: number
  brokenMs?: number
  startupGraceMs?: number
  rearmEveryMs?: number
}

export class CaptureHealth {
  state: HealthState = 'idle'
  /** Counts for the session log. */
  readonly counts = { stalls: 0, breaks: 0, rearms: 0, resumes: 0 }
  private startedAt = 0
  private lastFrameAt: number | null = null
  private stalledAt: number | null = null
  private brokenAt: number | null = null
  private lastRearmAt = 0
  private rearmAttempt = 0
  private readonly stallMs: number
  private readonly brokenMs: number
  private readonly startupGraceMs: number
  private readonly rearmEveryMs: number

  constructor(
    private emit: (e: HealthEvent) => void,
    opts: HealthOptions = {},
  ) {
    this.stallMs = opts.stallMs ?? 300
    this.brokenMs = opts.brokenMs ?? 1500
    this.startupGraceMs = opts.startupGraceMs ?? 2000
    this.rearmEveryMs = opts.rearmEveryMs ?? 2000
  }

  start(at: number) {
    this.state = 'starting'
    this.startedAt = at
    this.lastFrameAt = null
    this.stalledAt = null
    this.brokenAt = null
  }

  stop() {
    this.state = 'idle'
  }

  /** Call for every frame the mic delivers. */
  frame(at: number) {
    if (this.state === 'idle') return
    if (this.state === 'broken') {
      this.counts.resumes += 1
      this.emit({ type: 'resumed', at, brokenAt: this.brokenAt!, lastFrameAt: this.lastFrameAt })
      this.brokenAt = null
      this.rearmAttempt = 0
    } else if (this.state === 'stalled') {
      this.emit({ type: 'recovered_from_stall', at, stalledFor: at - this.stalledAt! })
    }
    this.state = 'ok'
    this.stalledAt = null
    this.lastFrameAt = at
  }

  /** Call regularly (every ~100 ms). */
  tick(at: number) {
    switch (this.state) {
      case 'starting':
        if (at - this.startedAt > this.startupGraceMs) this.toBroken(at, 'no_audio_after_start')
        return
      case 'ok':
        if (at - this.lastFrameAt! > this.stallMs) {
          this.state = 'stalled'
          this.stalledAt = at
          this.counts.stalls += 1
          this.emit({ type: 'stalled', at, lastFrameAt: this.lastFrameAt! })
        }
        return
      case 'stalled':
        if (at - this.lastFrameAt! > this.brokenMs) this.toBroken(at, 'frames_stopped')
        return
      case 'broken':
        if (at - this.lastRearmAt >= this.rearmEveryMs) {
          this.lastRearmAt = at
          this.rearmAttempt += 1
          this.counts.rearms += 1
          this.emit({ type: 'rearm', at, attempt: this.rearmAttempt })
        }
        return
      default:
        return
    }
  }

  private toBroken(at: number, reason: BrokenReason) {
    this.state = 'broken'
    this.brokenAt = at
    this.lastRearmAt = at // first re-arm one interval later
    this.counts.breaks += 1
    this.emit({ type: 'broken', at, reason, lastFrameAt: this.lastFrameAt })
  }
}
