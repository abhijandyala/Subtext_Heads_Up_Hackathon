// Rehearse mode. A plain browser tab (no Even app, no simulator) has no glasses, so it uses the stand-in
// lens plus this device's own microphone: a talk can be rehearsed or demoed from a laptop or phone browser,
// with the cues on the phone screen's lens picture. Audio goes out in the glasses' format, 16 kHz mono
// PCM s16le, so the speech service can't tell the difference. With the G2 or the simulator this is never used.
import { FakeBridge } from './fake'
import type { MicSource } from './types'

const TARGET_RATE = 16000

export interface Downsampler {
  ratio: number
  rest: Float32Array
}

export const downsampler = (inputRate: number): Downsampler => ({ ratio: inputRate / TARGET_RATE, rest: new Float32Array(0) })

/** Downsample by averaging each window of `ratio` input samples (a simple low-pass), keeping the leftover
 *  for the next buffer so nothing is lost or repeated between buffers. */
export function downsample(d: Downsampler, input: Float32Array): Float32Array {
  const buf = new Float32Array(d.rest.length + input.length)
  buf.set(d.rest)
  buf.set(input, d.rest.length)
  const n = Math.floor(buf.length / d.ratio)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * d.ratio)
    const b = Math.max(a + 1, Math.floor((i + 1) * d.ratio))
    let sum = 0
    for (let j = a; j < b; j++) sum += buf[j]
    out[i] = sum / (b - a)
  }
  d.rest = buf.slice(Math.floor(n * d.ratio))
  return out
}

/** Float samples (−1…1) to PCM s16le. */
export function toPcm16(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2)
  const view = new DataView(out.buffer)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true)
  }
  return out
}

export class BrowserMicBridge extends FakeBridge {
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private node: ScriptProcessorNode | null = null

  override async startMic(source: MicSource = 'phone'): Promise<boolean> {
    if (!this.stream) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        const ctx = new AudioContext()
        await ctx.resume()
        const d = downsampler(ctx.sampleRate)
        // ScriptProcessor is old but runs everywhere (Safari included) without a separate worklet file.
        const node = ctx.createScriptProcessor(4096, 1, 1)
        node.onaudioprocess = e => {
          const pcm = toPcm16(downsample(d, e.inputBuffer.getChannelData(0)))
          if (pcm.length) this.emitAudio(pcm)
        }
        ctx.createMediaStreamSource(this.stream).connect(node)
        node.connect(ctx.destination) // its output is silence; Chrome only runs it while connected
        this.ctx = ctx
        this.node = node
      } catch (err) {
        console.warn('[mic] this device’s microphone is unavailable:', err)
        this.release()
        return false
      }
    }
    return super.startMic(source)
  }

  override async stopMic(): Promise<boolean> {
    this.release()
    return super.stopMic()
  }

  private release() {
    this.node?.disconnect()
    this.stream?.getTracks().forEach(t => t.stop())
    void this.ctx?.close().catch(() => {})
    this.node = null
    this.stream = null
    this.ctx = null
  }
}
