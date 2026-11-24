import { describe, expect, it } from 'vitest'
import { createFakeBridge } from '../bridge/fake'
import { lensPage } from './layout'
import { RenderScheduler } from './scheduler'

const HW_MS = 83 // hardware textContainerUpgrade (community measurement)

async function setup(latency = HW_MS) {
  const bridge = createFakeBridge()
  await bridge.createPage(lensPage())
  bridge.setTextLatencyMs = latency
  const logs: string[] = []
  const s = new RenderScheduler(bridge, { priority: ['cue', 'label', 'mate', 'status'], backoffMs: 50, log: l => logs.push(l) })
  const writes = () => bridge.calls.filter(c => c.op === 'setText')
  return { bridge, s, writes, logs }
}

describe('RenderScheduler', () => {
  it('writes once and measures latency', async () => {
    const { bridge, s, writes } = await setup()
    s.set('cue', 'First customer · 48 hours', 4)
    await s.idle()
    expect(writes()).toHaveLength(1)
    expect(bridge.snapshot().cue).toBe('First customer · 48 hours')
    expect(s.stats.latency.n).toBe(1)
    expect(s.stats.latency.last).toBeGreaterThanOrEqual(HW_MS - 5)
  })

  it('collapses 20 updates fired within 100 ms to the final state with at most a few writes (G10 done-when)', async () => {
    const { bridge, s, writes } = await setup()
    for (let i = 1; i <= 20; i++) {
      s.set('cue', `Update ${i}`, 4)
      await new Promise(r => setTimeout(r, 5))
    }
    await s.idle()
    expect(bridge.snapshot().cue).toBe('Update 20')
    expect(writes().length).toBeLessThanOrEqual(3)
    expect(bridge.maxConcurrentSetText).toBe(1)
  })

  it('never has more than one write in flight, across slots', async () => {
    const { bridge, s } = await setup(20)
    for (let i = 0; i < 10; i++) {
      s.set('cue', `c${i}`, 4)
      s.set('mate', `m${i}`, 3)
      s.set('status', `s${i}`, 2)
      s.set('label', `l${i}`, 2)
    }
    await s.idle()
    expect(bridge.maxConcurrentSetText).toBe(1)
    expect(bridge.snapshot()).toMatchObject({ cue: 'c9', mate: 'm9', status: 's9', label: 'l9' })
  })

  it('writes the cue before its label, the teammate line and status', async () => {
    const { s, writes } = await setup(10)
    s.set('status', 'Listening', 2)
    s.set('mate', 'Adhvik · Mention the pilot', 3)
    s.set('label', 'DECK · SLIDE 4', 2)
    s.set('cue', 'First customer · 48 hours', 4)
    await s.idle()
    // Everything set in the same tick competes on priority, whatever the call order.
    expect(writes().map(w => (w.op === 'setText' ? w.slot : ''))).toEqual(['cue', 'label', 'mate', 'status'])
  })

  it('a newer cue jumps ahead of queued lower-priority slots', async () => {
    const { s, writes } = await setup(20)
    s.set('status', 'Listening', 2)
    s.set('mate', 'Adhvik · Mention the pilot', 3)
    await new Promise(r => setTimeout(r, 5)) // status write is in flight now
    s.set('cue', 'First customer · 48 hours', 4)
    await s.idle()
    expect(writes().map(w => (w.op === 'setText' ? w.slot : ''))).toEqual(['mate', 'cue', 'status'])
  })

  it('skips writes that would not change the lens', async () => {
    const { s, writes } = await setup(5)
    s.set('cue', 'Same', 4)
    await s.idle()
    s.set('cue', 'Same', 4)
    s.set('cue', 'Same', 4)
    await s.idle()
    expect(writes()).toHaveLength(1)
    expect(s.stats.skipped).toBe(2)
  })

  it('treats a brightness-only change as a change', async () => {
    const { bridge, s, writes } = await setup(5)
    s.set('mate', 'Adhvik · Mention the pilot', 3)
    await s.idle()
    s.set('mate', 'Adhvik · Mention the pilot', 4)
    await s.idle()
    expect(writes()).toHaveLength(2)
    expect(bridge.slots.get('mate')?.brightness).toBe(4)
  })

  it('retries a failed write once', async () => {
    const { bridge, s } = await setup(5)
    bridge.failNextSetText = 1
    s.set('cue', 'Recovered', 4)
    await s.idle()
    expect(bridge.snapshot().cue).toBe('Recovered')
    expect(s.stats).toMatchObject({ retries: 1, failures: 0 })
  })

  it('backs off after two failures, logs it, and still gets there', async () => {
    const { bridge, s, logs } = await setup(5)
    bridge.failNextSetText = 2
    s.set('cue', 'Eventually', 4)
    await s.idle() // resolves while backing off
    expect(s.stats.failures).toBe(1)
    expect(logs[0]).toMatch(/failed twice/)
    await new Promise(r => setTimeout(r, 120))
    await s.idle()
    expect(bridge.snapshot().cue).toBe('Eventually')
  })

  it('redraws everything after reset() (page rebuilt)', async () => {
    const { s, writes } = await setup(5)
    s.set('cue', 'A', 4)
    s.set('status', 'B', 2)
    await s.idle()
    s.reset()
    await s.idle()
    expect(writes()).toHaveLength(4)
  })
})
