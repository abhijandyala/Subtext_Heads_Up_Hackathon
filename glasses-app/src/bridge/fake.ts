// In-memory LensBridge for unit tests and for running the app in a plain
// browser (?bridge=fake). Enforces the same rules the device does, so a test
// that passes here should not fail for "silly" reasons on the simulator.
import {
  validatePage,
  type AudioFrame,
  type Brightness,
  type LensBridge,
  type MicSource,
  type PageResult,
  type PageSpec,
  type RawInputEvent,
  type TextSlotSpec,
} from './types'

export interface FakeSlotState {
  spec: TextSlotSpec
  text: string
  brightness: Brightness
}

export type FakeCall =
  | { op: 'createPage'; result: PageResult }
  | { op: 'rebuildPage'; ok: boolean }
  | { op: 'setText'; slot: string; text: string; brightness?: Brightness; ok: boolean }
  | { op: 'startMic'; source: MicSource; ok: boolean }
  | { op: 'stopMic' }
  | { op: 'exit'; mode: 'confirm' | 'immediate' }

export class FakeBridge implements LensBridge {
  readonly kind = 'fake' as const
  readonly slots = new Map<string, FakeSlotState>()
  readonly calls: FakeCall[] = []
  readonly storage = new Map<string, string>()
  micOn = false
  micSource: MicSource | null = null
  exitRequested: 'confirm' | 'immediate' | null = null
  /** Set to make the next N setText calls fail, to test retry paths. */
  failNextSetText = 0

  private pageAttempted = false
  private pageCreated = false
  private inputListeners = new Set<(e: RawInputEvent) => void>()
  private changeListeners = new Set<() => void>()
  private audioListeners = new Set<(f: AudioFrame) => void>()

  async createPage(page: PageSpec): Promise<PageResult> {
    let result: PageResult
    if (validatePage(page)) result = 'invalid'
    else if (this.pageAttempted) result = this.pageCreated ? 'success' : 'error'
    else {
      result = 'success'
      for (const spec of page.slots) {
        this.slots.set(spec.name, { spec, text: spec.initialText ?? ' ', brightness: spec.brightness ?? 4 })
      }
      this.pageCreated = true
      this.changed()
    }
    this.pageAttempted = true
    this.calls.push({ op: 'createPage', result })
    return result
  }

  async rebuildPage(page: PageSpec): Promise<boolean> {
    const ok = this.pageCreated && !validatePage(page)
    if (ok) {
      this.slots.clear()
      for (const spec of page.slots) {
        this.slots.set(spec.name, { spec, text: spec.initialText ?? ' ', brightness: spec.brightness ?? 4 })
      }
      this.changed()
    }
    this.calls.push({ op: 'rebuildPage', ok })
    return ok
  }

  /** Simulated per-call latency for setText (hardware: ~83 ms), for scheduler tests. */
  setTextLatencyMs = 0
  /** Highest number of setText calls in flight at once. */
  maxConcurrentSetText = 0
  private inFlight = 0

  async setText(slot: string, text: string, brightness?: Brightness): Promise<boolean> {
    this.inFlight += 1
    this.maxConcurrentSetText = Math.max(this.maxConcurrentSetText, this.inFlight)
    try {
      if (this.setTextLatencyMs > 0) await new Promise(r => setTimeout(r, this.setTextLatencyMs))
      return this.applyText(slot, text, brightness)
    } finally {
      this.inFlight -= 1
    }
  }

  private applyText(slot: string, text: string, brightness?: Brightness): boolean {
    const state = this.slots.get(slot)
    let ok = !!state && this.pageCreated
    if (ok && this.failNextSetText > 0) {
      this.failNextSetText -= 1
      ok = false
    }
    if (ok && state) {
      state.text = text.length === 0 ? ' ' : text
      if (brightness !== undefined) state.brightness = brightness
      this.changed()
    }
    this.calls.push({ op: 'setText', slot, text, brightness, ok })
    return ok
  }

  async startMic(source: MicSource = 'glasses'): Promise<boolean> {
    // Real device: glasses mic silently fails before the page exists.
    const ok = this.pageCreated || source === 'phone'
    if (ok) {
      this.micOn = true
      this.micSource = source
    }
    this.calls.push({ op: 'startMic', source, ok })
    return ok
  }

  async stopMic(): Promise<boolean> {
    this.micOn = false
    this.micSource = null
    this.calls.push({ op: 'stopMic' })
    return true
  }

  async exit(mode: 'confirm' | 'immediate'): Promise<boolean> {
    this.exitRequested = mode
    this.calls.push({ op: 'exit', mode })
    return true
  }

  onInput(cb: (e: RawInputEvent) => void) {
    this.inputListeners.add(cb)
    return () => void this.inputListeners.delete(cb)
  }

  onAudio(cb: (f: AudioFrame) => void) {
    this.audioListeners.add(cb)
    return () => void this.audioListeners.delete(cb)
  }

  async getItem(key: string) {
    return this.storage.get(key) ?? ''
  }

  async setItem(key: string, value: string) {
    this.storage.set(key, value)
    return true
  }

  /** Called after anything on the lens changes (page built, text or brightness written). Rehearse mode
   *  draws the lens from this, exactly as the glasses received it. */
  onChange(cb: () => void) {
    this.changeListeners.add(cb)
    return () => void this.changeListeners.delete(cb)
  }

  private changed() {
    for (const cb of this.changeListeners) cb()
  }

  // ---- test helpers -------------------------------------------------------

  /** Deliver an input envelope, e.g. { sysEvent: { eventSource: 1 } } for a tap. */
  emitInput(e: Omit<RawInputEvent, 'receivedAt'> & { receivedAt?: number }) {
    const event: RawInputEvent = { receivedAt: performance.now(), ...e }
    for (const cb of this.inputListeners) cb(event)
  }

  /** Deliver PCM frames; ignored unless the mic is on, like the device. */
  emitAudio(pcm: Uint8Array, extra: Partial<Omit<AudioFrame, 'pcm'>> = {}) {
    if (!this.micOn) return
    const frame: AudioFrame = {
      pcm,
      source: this.micSource ?? 'glasses',
      direction: null,
      speakerRole: 'unknown',
      receivedAt: performance.now(),
      ...extra,
    }
    for (const cb of this.audioListeners) cb(frame)
  }

  /** Current text per slot, handy for assertions and debugging. */
  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.slots].map(([name, s]) => [name, s.text]))
  }
}

export function createFakeBridge(): LensBridge & FakeBridge {
  return new FakeBridge()
}
