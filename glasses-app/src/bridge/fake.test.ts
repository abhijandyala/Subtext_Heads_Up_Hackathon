import { describe, expect, it } from 'vitest'
import { createFakeBridge } from './fake'
import type { PageSpec } from './types'

const page: PageSpec = {
  slots: [
    { name: 'cue', x: 0, y: 150, width: 576, height: 32, brightness: 4 },
    { name: 'status', x: 0, y: 250, width: 576, height: 32, brightness: 2, capture: true },
  ],
}

describe('FakeBridge', () => {
  it('creates a valid page once and exposes slot text', async () => {
    const b = createFakeBridge()
    expect(await b.createPage(page)).toBe('success')
    expect(await b.setText('cue', 'First customer · 48 hours')).toBe(true)
    expect(b.snapshot().cue).toBe('First customer · 48 hours')
  })

  it('rejects pages the device would reject', async () => {
    const noCapture = { slots: page.slots.map(s => ({ ...s, capture: false })) }
    expect(await createFakeBridge().createPage(noCapture)).toBe('invalid')

    const offLens = { slots: [{ ...page.slots[1], y: 280, height: 32 }] }
    expect(await createFakeBridge().createPage(offLens)).toBe('invalid')

    const five = { slots: [0, 1, 2, 3, 4].map(i => ({ ...page.slots[0], name: `s${i}`, capture: i === 0 })) }
    expect(await createFakeBridge().createPage(five)).toBe('invalid')
  })

  it('fails setText on an unknown slot instead of silently doing nothing', async () => {
    const b = createFakeBridge()
    await b.createPage(page)
    expect(await b.setText('nope', 'x')).toBe(false)
  })

  it('refuses the glasses mic before the page exists, like the device', async () => {
    const b = createFakeBridge()
    expect(await b.startMic()).toBe(false)
    await b.createPage(page)
    expect(await b.startMic()).toBe(true)
  })

  it('only delivers audio while the mic is on', async () => {
    const b = createFakeBridge()
    await b.createPage(page)
    const got: number[] = []
    b.onAudio(f => got.push(f.pcm.length))
    b.emitAudio(new Uint8Array(3200))
    await b.startMic()
    b.emitAudio(new Uint8Array(3200))
    await b.stopMic()
    b.emitAudio(new Uint8Array(3200))
    expect(got).toEqual([3200])
  })

  it('supports scripted setText failures', async () => {
    const b = createFakeBridge()
    await b.createPage(page)
    b.failNextSetText = 1
    expect(await b.setText('cue', 'a')).toBe(false)
    expect(await b.setText('cue', 'b')).toBe(true)
  })
})
