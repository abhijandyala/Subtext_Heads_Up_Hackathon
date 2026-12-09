// Simulator tests: stream a recording into the live session as if it were the glasses' mic,
// in real time, 250 ms (8,000 bytes) per chunk, like the recorder's onFrameRecorded. Each chunk
// goes out when its last sample would have been captured, so timing drift doesn't build up.
import type { Clock } from './live.ts'

export const CHUNK_MS = 250
export const CHUNK_BYTES = (16000 * CHUNK_MS) / 1000 * 2

export class Replayer {
  timer: unknown = null
  stopped = false
  clock: Clock
  constructor(clock: Clock) {
    this.clock = clock
  }

  /** Streams `pcm` chunk by chunk, then calls `done`. */
  play(pcm: ArrayBuffer, push: (chunk: ArrayBuffer) => void, done: () => void) {
    const t0 = this.clock.now()
    let i = 0
    const next = () => {
      if (this.stopped) return
      const off = i * CHUNK_BYTES
      if (off >= pcm.byteLength) return done()
      push(pcm.slice(off, Math.min(off + CHUNK_BYTES, pcm.byteLength)))
      i += 1
      this.timer = this.clock.setTimeout(next, Math.max(0, t0 + (i + 1) * CHUNK_MS - this.clock.now()))
    }
    this.timer = this.clock.setTimeout(next, CHUNK_MS)
  }

  stop() {
    this.stopped = true
    if (this.timer) this.clock.clearTimeout(this.timer)
  }
}
