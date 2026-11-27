// Speech activity and the one-second pause rule (PRD p.10), on the AUDIO
// timeline. Missing audio is a fault, never a pause.

export interface VadOptions {
  /** Absolute RMS floor (int16 units) below which nothing counts as speech. */
  minRms: number
  /** Speech must be this many times louder than the tracked noise floor. */
  noiseRatio: number
}

const SUBFRAME_SAMPLES = 320 // 20 ms at 16 kHz

/** Energy VAD with an adaptive noise floor. Good enough for a close mic; tune minRms per device. */
export class EnergyVad {
  noise = 120
  constructor(private opts: VadOptions = { minRms: 450, noiseRatio: 3 }) {}

  /** One boolean per 20 ms subframe. */
  classify(pcm: Uint8Array): boolean[] {
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
    const samples = Math.floor(pcm.byteLength / 2)
    const out: boolean[] = []
    for (let start = 0; start < samples; start += SUBFRAME_SAMPLES) {
      const end = Math.min(samples, start + SUBFRAME_SAMPLES)
      let sum = 0
      for (let i = start; i < end; i++) {
        const v = view.getInt16(i * 2, true)
        sum += v * v
      }
      const rms = Math.sqrt(sum / Math.max(1, end - start))
      const speech = rms >= Math.max(this.opts.minRms, this.noise * this.opts.noiseRatio)
      // Track the floor only on non-speech, slowly, so a long sentence never raises it.
      if (!speech) this.noise = this.noise * 0.97 + rms * 0.03
      out.push(speech)
    }
    return out
  }
}

export interface PauseOptions {
  /** Silence after the last speech frame that makes a pause (PRD: start with 1000 ms). */
  thresholdMs: number
  /** Continuous speech needed to count as speech (filters clicks and taps). */
  onsetMs: number
  /** Total speech before the first pause can fire, so the opening silence stays clean. */
  meaningfulSpeechMs: number
}

export const DEFAULT_PAUSE: PauseOptions = { thresholdMs: 1000, onsetMs: 60, meaningfulSpeechMs: 400 }

export type PauseEvent = { type: 'pause_start'; atMs: number } | { type: 'pause_end'; atMs: number } | { type: 'speech_start'; atMs: number }

export class PauseDetector {
  inPause = false
  totalSpeechMs = 0
  lastSpeechEndMs: number | null = null
  private run = 0
  private runStart: number | null = null
  private speechSincePause = false

  constructor(readonly opts: PauseOptions = DEFAULT_PAUSE) {}

  /** Feed one classified slice of audio in timeline order. */
  feed(startMs: number, durMs: number, speech: boolean): PauseEvent[] {
    const events: PauseEvent[] = []
    if (speech) {
      if (this.runStart === null) this.runStart = startMs
      const before = this.run
      this.run += durMs
      if (this.run >= this.opts.onsetMs) {
        if (before < this.opts.onsetMs) {
          // Onset confirmed: the whole run counts from its first frame.
          this.totalSpeechMs += this.run
          if (this.inPause) {
            this.inPause = false
            events.push({ type: 'pause_end', atMs: this.runStart })
          }
          if (!this.speechSincePause) events.push({ type: 'speech_start', atMs: this.runStart })
        } else {
          this.totalSpeechMs += durMs
        }
        this.lastSpeechEndMs = startMs + durMs
        this.speechSincePause = true
      }
      return events
    }
    this.run = 0
    this.runStart = null
    const now = startMs + durMs
    if (
      !this.inPause &&
      this.speechSincePause &&
      this.lastSpeechEndMs !== null &&
      this.totalSpeechMs >= this.opts.meaningfulSpeechMs &&
      now - this.lastSpeechEndMs >= this.opts.thresholdMs
    ) {
      this.inPause = true
      this.speechSincePause = false
      events.push({ type: 'pause_start', atMs: this.lastSpeechEndMs + this.opts.thresholdMs })
    }
    return events
  }

  /** Audio missing from `fromMs`. Ends an open pause; the next pause needs fresh speech. */
  gap(fromMs: number): PauseEvent[] {
    const events: PauseEvent[] = []
    if (this.inPause) {
      this.inPause = false
      events.push({ type: 'pause_end', atMs: fromMs })
    }
    this.run = 0
    this.runStart = null
    this.speechSincePause = false
    this.lastSpeechEndMs = null
    return events
  }
}
