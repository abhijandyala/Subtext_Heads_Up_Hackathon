// Wraps a LensBridge and can make the mic "die" at the source: audio frames
// are swallowed while the fault is active, exactly as if the glasses stopped
// delivering them. Used to test capture health (G6) on the simulator, where
// we can't unplug anything. Dev builds only.
import type { AudioFrame, LensBridge, MicSource, Unsubscribe } from '../bridge/types'

export class FaultInjectingBridge implements LensBridge {
  micFault = false
  /** Frames swallowed so far, for logs. */
  dropped = 0

  constructor(private inner: LensBridge) {}

  get kind() {
    return this.inner.kind
  }

  createPage: LensBridge['createPage'] = page => this.inner.createPage(page)
  rebuildPage: LensBridge['rebuildPage'] = page => this.inner.rebuildPage(page)
  setText: LensBridge['setText'] = (slot, text, brightness) => this.inner.setText(slot, text, brightness)
  startMic = (source?: MicSource) => this.inner.startMic(source)
  stopMic = () => this.inner.stopMic()
  exit: LensBridge['exit'] = mode => this.inner.exit(mode)
  onInput: LensBridge['onInput'] = cb => this.inner.onInput(cb)
  getItem: LensBridge['getItem'] = key => this.inner.getItem(key)
  setItem: LensBridge['setItem'] = (key, value) => this.inner.setItem(key, value)

  onAudio(cb: (f: AudioFrame) => void): Unsubscribe {
    return this.inner.onAudio(frame => {
      if (this.micFault) {
        this.dropped += 1
        return
      }
      cb(frame)
    })
  }
}
