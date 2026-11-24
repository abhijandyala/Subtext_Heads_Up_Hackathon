import { describe, expect, it } from 'vitest'
import { createFakeBridge } from '../bridge/fake'
import type { PageSpec } from '../bridge/types'
import { MicCapture } from './capture'
import { CaptureStats } from './capture-stats'
import { rmsDbfs, synthPcm } from './pcm'

const page: PageSpec = { slots: [{ name: 'main', x: 0, y: 0, width: 576, height: 288, capture: true }] }

describe('pcm', () => {
  it('measures level: silence, a 0.3 sine (~−13.5 dBFS) and full scale', () => {
    expect(rmsDbfs(synthPcm(100))).toBe(-120)
    expect(rmsDbfs(synthPcm(100, 440, 0.3))).toBeCloseTo(-13.5, 0)
    expect(rmsDbfs(synthPcm(100, 440, 1))).toBeCloseTo(-3, 0)
  })

  it('produces 3,200 bytes per 100 ms', () => {
    expect(synthPcm(100).length).toBe(3200)
  })
})

describe('CaptureStats', () => {
  it('reports cadence, sizes, realtime ratio and silent runs', () => {
    const s = new CaptureStats()
    for (let i = 0; i < 10; i++) s.add({ pcm: synthPcm(100, 440), receivedAt: i * 100, speakerRole: 'self' })
    for (let i = 10; i < 30; i++) s.add({ pcm: synthPcm(100), receivedAt: i * 100, speakerRole: 'unknown' })
    const snap = s.snapshot()
    expect(snap.frames).toBe(30)
    expect(snap.sizes).toEqual({ 3200: 30 })
    expect(snap.intervalP50).toBe(100)
    expect(snap.framesPerSecond).toBe(10)
    expect(snap.realtimeRatio).toBe(1)
    expect(snap.silentFrames).toBe(20)
    expect(snap.silentRun).toBe(20)
    expect(snap.speakerRoles).toEqual({ self: 10, unknown: 20 })
  })
})

describe('MicCapture', () => {
  it('refuses to start before the page exists, then works after', async () => {
    const bridge = createFakeBridge()
    const mic = new MicCapture(bridge)
    expect(await mic.start()).toBe(false)
    await bridge.createPage(page)
    expect(await mic.start()).toBe(true)
    expect(bridge.micOn).toBe(true)
  })

  it('stays wanted after a refused start, so a later re-arm can succeed', async () => {
    const bridge = createFakeBridge()
    const mic = new MicCapture(bridge)
    expect(await mic.start()).toBe(false)
    expect(mic.running).toBe(true)
    await bridge.createPage(page)
    expect(await mic.rearm()).toBe(true)
    expect(bridge.micOn).toBe(true)
  })

  it('forwards frames only while running and counts them', async () => {
    const bridge = createFakeBridge()
    await bridge.createPage(page)
    const mic = new MicCapture(bridge)
    const got: number[] = []
    mic.onFrame(f => got.push(f.pcm.length))
    await mic.start()
    bridge.emitAudio(synthPcm(100))
    bridge.emitAudio(synthPcm(100))
    await mic.stop()
    bridge.emitAudio(synthPcm(100))
    expect(got).toEqual([3200, 3200])
    expect(mic.stats.snapshot().frames).toBe(2)
  })

  it('passes the requested source to the host', async () => {
    const bridge = createFakeBridge()
    await bridge.createPage(page)
    const mic = new MicCapture(bridge)
    await mic.start('phone')
    expect(bridge.micSource).toBe('phone')
  })
})
