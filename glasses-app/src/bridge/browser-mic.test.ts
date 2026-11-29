import { describe, expect, it } from 'vitest'
import { downsample, downsampler, toPcm16 } from './browser-mic'

describe('rehearse mode audio', () => {
  it('turns 48 kHz into 16 kHz with nothing lost between buffers', () => {
    const d = downsampler(48000)
    let total = 0
    for (let k = 0; k < 10; k++) total += downsample(d, new Float32Array(4096).fill(0.5)).length
    expect(total).toBe(Math.floor((10 * 4096) / 3))
    expect(downsample(d, new Float32Array(3).fill(0.5))[0]).toBeCloseTo(0.5)
  })

  it('handles a rate that is not a whole multiple (44.1 kHz)', () => {
    const d = downsampler(44100)
    const out = downsample(d, new Float32Array(44100).fill(-0.25))
    expect(out.length).toBe(16000)
    expect(out.every(x => Math.abs(x + 0.25) < 1e-6)).toBe(true)
  })

  it('writes 16-bit little-endian and clips', () => {
    const pcm = toPcm16(new Float32Array([0, 1, -1, 2]))
    const v = new DataView(pcm.buffer)
    expect([v.getInt16(0, true), v.getInt16(2, true), v.getInt16(4, true), v.getInt16(6, true)]).toEqual([0, 32767, -32768, 32767])
  })
})
