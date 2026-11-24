import { describe, expect, it } from 'vitest'
import { CaptureHealth, type HealthEvent } from './health'

function run(script: Array<['frame' | 'tick', number]>) {
  const events: HealthEvent[] = []
  const h = new CaptureHealth(e => events.push(e))
  h.start(0)
  for (const [kind, at] of script) (kind === 'frame' ? h.frame(at) : h.tick(at))
  return { h, events, types: events.map(e => e.type) }
}

/** Frames every `every` ms from `from` to `to`, with a tick after each. */
function steady(from: number, to: number, every = 100): Array<['frame' | 'tick', number]> {
  const out: Array<['frame' | 'tick', number]> = []
  for (let t = from; t <= to; t += every) out.push(['frame', t], ['tick', t + 1])
  return out
}

function ticks(from: number, to: number, every = 100): Array<['tick', number]> {
  const out: Array<['tick', number]> = []
  for (let t = from; t <= to; t += every) out.push(['tick', t])
  return out
}

describe('CaptureHealth', () => {
  it('stays healthy with simulator-style 64/128 ms jitter', () => {
    const script: Array<['frame' | 'tick', number]> = []
    let t = 100
    for (let i = 0; i < 100; i++) {
      script.push(['frame', t], ['tick', t + 30])
      t += i % 2 ? 64 : 128
    }
    const { types, h } = run(script)
    expect(types).toEqual([])
    expect(h.state).toBe('ok')
  })

  it('a short stall (BLE hiccup) recovers without ever being reported broken', () => {
    const { types } = run([...steady(100, 1000), ...ticks(1100, 1700), ['frame', 1750], ['tick', 1760]])
    expect(types).toEqual(['stalled', 'recovered_from_stall'])
  })

  it('frames stopping for >1.5 s → broken once, re-arm every 2 s, resumed on the next frame', () => {
    // last frame 1000 → broken at 2600 → re-arm at 4600 and 6600 → frame at 6750
    const { events, types, h } = run([...steady(100, 1000), ...ticks(1100, 6700), ['frame', 6750]])
    expect(types).toEqual(['stalled', 'broken', 'rearm', 'rearm', 'resumed'])
    const broken = events.find(e => e.type === 'broken')!
    expect(broken).toMatchObject({ reason: 'frames_stopped', lastFrameAt: 1000 })
    expect(broken.at).toBeGreaterThan(2500)
    expect(broken.at).toBeLessThanOrEqual(2600)
    expect(events.at(-1)).toMatchObject({ type: 'resumed', lastFrameAt: 1000 })
    expect(h.counts).toEqual({ stalls: 1, breaks: 1, rearms: 2, resumes: 1 })
  })

  it('reports broken when no audio ever arrives after Start', () => {
    const { events } = run(ticks(100, 2500))
    expect(events[0]).toMatchObject({ type: 'broken', reason: 'no_audio_after_start', lastFrameAt: null })
  })

  it('reports "broken" only once per outage, however long it lasts', () => {
    const { types } = run([...steady(100, 500), ...ticks(600, 30_000)])
    expect(types.filter(t => t === 'broken')).toHaveLength(1)
  })

  it('ignores everything after stop()', () => {
    const events: HealthEvent[] = []
    const h = new CaptureHealth(e => events.push(e))
    h.start(0)
    h.frame(100)
    h.stop()
    h.tick(10_000)
    h.frame(10_100)
    expect(events).toEqual([])
  })
})
