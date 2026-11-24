// PCM s16le helpers. The mic delivers 16 kHz mono 16-bit little-endian.
export const SAMPLE_RATE = 16000
export const BYTES_PER_SAMPLE = 2

/** Level below which a frame counts as silence for stats (not for pause
 *  detection, which is Adhvik's job). */
export const SILENCE_DBFS = -50

export const frameMs = (pcm: Uint8Array) => (pcm.length / BYTES_PER_SAMPLE / SAMPLE_RATE) * 1000

/** RMS level in dBFS (0 = full scale, −∞ = digital silence; clamped to −120). */
export function rmsDbfs(pcm: Uint8Array): number {
  const n = Math.floor(pcm.length / BYTES_PER_SAMPLE)
  if (n === 0) return -120
  const view = new DataView(pcm.buffer, pcm.byteOffset, n * BYTES_PER_SAMPLE)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const s = view.getInt16(i * BYTES_PER_SAMPLE, true) / 32768
    sum += s * s
  }
  const rms = Math.sqrt(sum / n)
  return rms === 0 ? -120 : Math.max(-120, 20 * Math.log10(rms))
}

/** Test helper: a sine tone or silence as PCM s16le. */
export function synthPcm(ms: number, freq = 0, amplitude = 0.3): Uint8Array {
  const n = Math.round((ms / 1000) * SAMPLE_RATE)
  const out = new Uint8Array(n * BYTES_PER_SAMPLE)
  const view = new DataView(out.buffer)
  for (let i = 0; i < n; i++) {
    const v = freq === 0 ? 0 : Math.round(Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE) * amplitude * 32767)
    view.setInt16(i * BYTES_PER_SAMPLE, v, true)
  }
  return out
}
