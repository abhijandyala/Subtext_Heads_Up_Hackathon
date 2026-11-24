// Mic capture on top of LensBridge. Owns start/stop ordering (the glasses
// mic only works after the startup page exists) and measures every frame.
import type { AudioFrame, LensBridge, MicSource, Unsubscribe } from '../bridge/types'
import { CaptureStats } from './capture-stats'

type FrameListener = (frame: AudioFrame) => void

export class MicCapture {
  stats = new CaptureStats()
  source: MicSource = 'glasses'
  running = false
  private unsubscribe: Unsubscribe | null = null
  private listeners = new Set<FrameListener>()

  constructor(private bridge: LensBridge) {}

  /** Starts the mic. Resolves false if the host refused (e.g. page not created,
   *  permission missing). `running` means "the session wants audio": it stays
   *  true after a refusal so capture health can keep re-arming, and frames are
   *  forwarded whenever they do arrive. */
  async start(source: MicSource = this.source): Promise<boolean> {
    this.source = source
    this.stats = new CaptureStats()
    this.unsubscribe ??= this.bridge.onAudio(frame => this.receive(frame))
    this.running = true
    return this.bridge.startMic(source)
  }

  /** Re-enables the host's audio push without resetting stats or listeners.
   *  Used after a stall or when the app returns to the foreground (G6/G16). */
  async rearm(): Promise<boolean> {
    if (!this.running) return false
    return this.bridge.startMic(this.source)
  }

  async stop(): Promise<void> {
    this.running = false
    await this.bridge.stopMic()
  }

  onFrame(cb: FrameListener): Unsubscribe {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }

  dispose() {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.listeners.clear()
  }

  private receive(frame: AudioFrame) {
    if (!this.running) return
    this.stats.add(frame)
    for (const cb of this.listeners) cb(frame)
  }
}
