// Render scheduler: gets the lens to the latest desired state quickly and
// correctly, however bursty the events are.
//
// - Latest wins: each slot keeps only its newest desired text/brightness.
// - One write in flight at a time (the BLE render queue is slow: ~83 ms per
//   textContainerUpgrade on hardware); the most important dirty slot goes next.
// - A write that would not change what is shown is skipped.
// - Every write's boolean result is checked (an ID/name mismatch silently
//   no-ops); a failed write is retried once, then backed off.
// - Latency = from the moment a slot became dirty to the write that made it
//   current, i.e. "event received → right text on the lens".
import type { Brightness, LensBridge } from '../bridge/types'

export interface SchedulerOptions {
  /** Slots in the order they should be written when several are dirty. */
  priority: string[]
  /** Retries right after a failed write (default 1). */
  retries?: number
  /** Wait after a write failed twice before trying that slot again. */
  backoffMs?: number
  now?: () => number
  log?: (line: string) => void
}

interface SlotState {
  text: string
  brightness: Brightness
}

export interface SchedulerStats {
  requests: number
  writes: number
  skipped: number
  failures: number
  retries: number
  /** ms from "slot became dirty" to "write that made it current resolved". */
  latency: { n: number; p50: number; p95: number; max: number; last: number }
}

const LATENCY_WINDOW = 200

export class RenderScheduler {
  private desired = new Map<string, SlotState>()
  private shown = new Map<string, SlotState>()
  private dirtySince = new Map<string, number>()
  private blockedUntil = new Map<string, number>()
  private inFlight = false
  private idleWaiters: Array<() => void> = []
  private latencies: number[] = []
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private readonly counts = { requests: 0, writes: 0, skipped: 0, failures: 0, retries: 0 }
  private readonly now: () => number
  private readonly log: (line: string) => void

  constructor(
    private bridge: LensBridge,
    private opts: SchedulerOptions,
  ) {
    this.now = opts.now ?? (() => performance.now())
    this.log = opts.log ?? (line => console.warn(line))
  }

  /** Request that `slot` show this text. Returns immediately. */
  set(slot: string, text: string, brightness: Brightness, requestedAt = this.now()) {
    this.counts.requests += 1
    const want = { text, brightness }
    this.desired.set(slot, want)
    if (this.isCurrent(slot)) {
      this.counts.skipped += 1
      this.dirtySince.delete(slot)
    } else if (!this.dirtySince.has(slot)) {
      this.dirtySince.set(slot, requestedAt)
    }
    this.schedulePump()
  }

  private pumpScheduled = false
  /** Start writing on the next microtask, so every slot set in the same tick
   *  (a whole frame) competes on priority instead of the first one winning. */
  private schedulePump() {
    if (this.pumpScheduled) return
    this.pumpScheduled = true
    queueMicrotask(() => {
      this.pumpScheduled = false
      void this.pump()
    })
  }

  /** Forget what is on the lens (after a page rebuild everything is blank). */
  reset() {
    this.shown.clear()
    for (const slot of this.desired.keys()) if (!this.dirtySince.has(slot)) this.dirtySince.set(slot, this.now())
    this.schedulePump()
  }

  /** Resolves once every slot shows its latest desired state (or is backing off). */
  idle(): Promise<void> {
    if (!this.inFlight && !this.pumpScheduled && this.nextSlot() === null) return Promise.resolve()
    return new Promise(resolve => this.idleWaiters.push(resolve))
  }

  get stats(): SchedulerStats {
    const sorted = [...this.latencies].sort((a, b) => a - b)
    const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0)
    const r = (n: number) => Math.round(n * 10) / 10
    return {
      ...this.counts,
      latency: { n: sorted.length, p50: r(pct(0.5)), p95: r(pct(0.95)), max: r(sorted.at(-1) ?? 0), last: r(this.latencies.at(-1) ?? 0) },
    }
  }

  private writeListeners = new Set<(slot: string, text: string, at: number) => void>()
  /** Called after every successful write (slot, text now on the lens, time). */
  onWrite(cb: (slot: string, text: string, at: number) => void): () => void {
    this.writeListeners.add(cb)
    return () => void this.writeListeners.delete(cb)
  }

  /** Text currently confirmed on the lens, per slot. */
  shownText(slot: string): string | undefined {
    return this.shown.get(slot)?.text
  }

  private isCurrent(slot: string): boolean {
    const want = this.desired.get(slot)
    const have = this.shown.get(slot)
    return !!want && !!have && want.text === have.text && want.brightness === have.brightness
  }

  private nextSlot(): string | null {
    const t = this.now()
    const dirty = [...this.dirtySince.keys()].filter(s => !this.isCurrent(s) && (this.blockedUntil.get(s) ?? 0) <= t)
    if (dirty.length === 0) return null
    const rank = (s: string) => {
      const i = this.opts.priority.indexOf(s)
      return i < 0 ? this.opts.priority.length : i
    }
    return dirty.sort((a, b) => rank(a) - rank(b))[0]
  }

  private async pump(): Promise<void> {
    if (this.inFlight) return
    this.inFlight = true
    try {
      for (let slot = this.nextSlot(); slot !== null; slot = this.nextSlot()) {
        const want = this.desired.get(slot)!
        let ok = await this.write(slot, want)
        for (let attempt = 0; !ok && attempt < (this.opts.retries ?? 1); attempt++) {
          this.counts.retries += 1
          ok = await this.write(slot, want)
        }
        if (!ok) {
          this.counts.failures += 1
          const backoff = this.opts.backoffMs ?? 500
          this.blockedUntil.set(slot, this.now() + backoff)
          this.log(`[lens] write to "${slot}" failed twice; retrying in ${backoff} ms`)
          this.scheduleRetry(backoff)
          continue
        }
        this.shown.set(slot, want)
        const at = this.now()
        for (const cb of this.writeListeners) cb(slot, want.text, at)
        // Only "done" if nothing newer arrived while this write was in flight.
        if (this.isCurrent(slot)) {
          const since = this.dirtySince.get(slot)
          if (since !== undefined) this.record(this.now() - since)
          this.dirtySince.delete(slot)
        }
      }
    } finally {
      this.inFlight = false
    }
    if (this.nextSlot() === null) this.idleWaiters.splice(0).forEach(r => r())
  }

  private async write(slot: string, want: SlotState): Promise<boolean> {
    this.counts.writes += 1
    try {
      return await this.bridge.setText(slot, want.text, want.brightness)
    } catch {
      return false
    }
  }

  private record(ms: number) {
    this.latencies.push(ms)
    if (this.latencies.length > LATENCY_WINDOW) this.latencies.shift()
  }

  private scheduleRetry(ms: number) {
    if (this.retryTimer) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.pump()
    }, ms)
  }
}
