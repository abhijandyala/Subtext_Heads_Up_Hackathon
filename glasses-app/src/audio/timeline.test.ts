import { describe, expect, it } from 'vitest'
import { synthPcm } from './pcm'
import { AudioTimeline } from './timeline'

const frame = synthPcm(100) // 1,600 samples
const T0 = 10_000 // performance.now() at Start

describe('AudioTimeline', () => {
  it('first frame is wall-aligned: a frame arriving 600 ms after Start covers 500–600 ms', () => {
    const tl = new AudioTimeline(T0)
    const p = tl.place(frame, T0 + 600)
    expect(p).toMatchObject({ segmentId: 0, sampleOffset: 8000, samples: 1600 })
    expect(p.gap).toBeUndefined()
  })

  it('ignores arrival jitter: simulator 64/128 ms alternation stays contiguous', () => {
    const tl = new AudioTimeline(T0)
    let t = T0 + 100
    const offsets: number[] = []
    for (let i = 0; i < 40; i++) {
      offsets.push(tl.place(frame, t).sampleOffset)
      t += i % 2 === 0 ? 128 : 64 // averages 96 ms, slightly faster than real time
    }
    expect(offsets.every((o, i) => o === i * 1600)).toBe(true)
    expect(tl.segmentId).toBe(0)
    expect(tl.endMs).toBe(4000)
  })

  it('newSegment() jumps to wall-clock time and reports the gap', () => {
    const tl = new AudioTimeline(T0)
    tl.place(frame, T0 + 100) // 0–100
    tl.place(frame, T0 + 200) // 100–200
    tl.newSegment('mic_lost')
    const p = tl.place(frame, T0 + 2200) // covers 2100–2200
    expect(p.segmentId).toBe(1)
    expect(p.sampleOffset).toBe(2100 * 16)
    expect(p.gap).toEqual({ fromMs: 200, toMs: 2100, reason: 'mic_lost' })
  })

  it('reports the lead-in as a gap when audio never arrived after Start', () => {
    const tl = new AudioTimeline(T0)
    tl.newSegment('mic_lost') // health: no audio after start
    const p = tl.place(frame, T0 + 3000)
    expect(p).toMatchObject({ segmentId: 0, sampleOffset: 2900 * 16 })
    expect(p.gap).toEqual({ fromMs: 0, toMs: 2900, reason: 'mic_lost' })
  })

  it('does not report a normal mic start-up delay', () => {
    const tl = new AudioTimeline(T0)
    expect(tl.place(frame, T0 + 400).gap).toBeUndefined()
  })

  it('never overlaps: a new segment cannot start before the previous one ended', () => {
    const tl = new AudioTimeline(T0)
    for (let i = 1; i <= 10; i++) tl.place(frame, T0 + 50 * i) // burst: 1 s of audio in 0.5 s
    tl.newSegment('mic_lost')
    const p = tl.place(frame, T0 + 600)
    expect(p.sampleOffset).toBe(16_000) // after the 1 s already received, not at wall time 0.5 s
    expect(p.gap).toBeUndefined() // zero-length jump is not a gap …
    expect(p.segmentId).toBe(1) // … but the restart still opens a new segment
  })

  it('resyncs when frames were lost without a stall (lag sustained > 1 s for 0.5 s)', () => {
    const tl = new AudioTimeline(T0)
    let t = T0
    for (let i = 0; i < 10; i++) tl.place(frame, (t += 100)) // 0–1 s, in sync
    t += 1500 // 15 frames never arrive, then steady flow resumes
    const placed = []
    for (let i = 0; i < 8; i++) placed.push(tl.place(frame, (t += 100)))
    const resync = placed.find(p => p.gap)
    expect(resync?.gap?.reason).toBe('mic_stalled')
    expect(resync!.gap!.toMs - resync!.gap!.fromMs).toBeCloseTo(1500, -2)
    expect(tl.resyncs).toBe(1)
    expect(tl.lagMs).toBeLessThan(1)
  })

  it('does not resync on a late burst that catches up (BLE batching)', () => {
    const tl = new AudioTimeline(T0)
    let t = T0
    for (let i = 0; i < 10; i++) tl.place(frame, (t += 100))
    t += 1200 // nothing for 1.2 s …
    for (let i = 0; i < 12; i++) tl.place(frame, (t += 2)) // … then 12 frames at once
    for (let i = 0; i < 10; i++) tl.place(frame, (t += 100))
    expect(tl.resyncs).toBe(0)
    expect(tl.segmentId).toBe(0)
  })
})
