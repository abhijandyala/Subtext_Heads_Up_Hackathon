// G13: raw SDK envelopes → clean intents, synchronously (the host drops input
// while a handler is awaiting, so nothing here awaits).
//
// On top of normalizeInput (envelopes, implicit CLICK, double before click):
// - Drops exact duplicates (same kind and source) that arrive within
//   `duplicateMs`. Community reports say firmware sometimes repeats a sys event
//   50–100 ms apart; a person can't tap twice that fast without it being a
//   double tap, which the firmware reports as its own event.
// - Marks a double tap that arrives within `doubleAfterTapMs` of a tap with
//   `rollbackTap`, so the app can undo what that tap did. The simulator sends a
//   double tap on its own (no click first, measured in G0/G13); hardware may
//   not, and then this makes a double tap one intent instead of tap + double.
import type { RawInputEvent } from '../bridge/types'
import { normalizeInput, type InputIntent } from './normalize'

export interface AdaptedIntent extends InputIntent {
  /** Double tap only: a tap arrived just before it and probably belongs to it. */
  rollbackTap?: boolean
}

export interface InputAdapterOptions {
  duplicateMs?: number
  doubleAfterTapMs?: number
}

export const DUPLICATE_MS = 100
export const DOUBLE_AFTER_TAP_MS = 350

export interface AdapterStats {
  received: number
  ignored: number
  duplicates: number
  rollbacks: number
}

export class InputAdapter {
  readonly stats: AdapterStats = { received: 0, ignored: 0, duplicates: 0, rollbacks: 0 }
  private last: { kind: string; source: string; at: number } | null = null
  private lastTapAt = -Infinity
  private readonly duplicateMs: number
  private readonly doubleAfterTapMs: number

  constructor(opts: InputAdapterOptions = {}) {
    this.duplicateMs = opts.duplicateMs ?? DUPLICATE_MS
    this.doubleAfterTapMs = opts.doubleAfterTapMs ?? DOUBLE_AFTER_TAP_MS
  }

  /** Returns the intent to act on, or null (ignored type or duplicate). */
  accept(raw: RawInputEvent): AdaptedIntent | null {
    this.stats.received += 1
    const intent = normalizeInput(raw)
    if (!intent) {
      this.stats.ignored += 1
      return null
    }
    const prev = this.last
    if (prev && prev.kind === intent.kind && prev.source === intent.source && intent.at - prev.at < this.duplicateMs) {
      this.stats.duplicates += 1
      return null
    }
    this.last = { kind: intent.kind, source: intent.source, at: intent.at }

    if (intent.kind === 'tap') this.lastTapAt = intent.at
    if (intent.kind === 'double_tap' && intent.at - this.lastTapAt <= this.doubleAfterTapMs) {
      this.lastTapAt = -Infinity
      this.stats.rollbacks += 1
      return { ...intent, rollbackTap: true }
    }
    return intent
  }
}
