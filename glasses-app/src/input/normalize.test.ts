import { describe, expect, it } from 'vitest'
import { normalizeInput } from './normalize'

// Envelopes below are copied from the simulator measurements in G0
// (docs/sdk-notes.md), plus the hardware variants reported by the community.
const at = 1000

describe('normalizeInput', () => {
  it('treats a sysEvent with no eventType as a tap (CLICK=0 omitted on the wire)', () => {
    expect(normalizeInput({ sysEvent: { eventSource: 1 }, receivedAt: at })).toEqual({
      kind: 'tap',
      source: 'temple_r',
      at,
    })
  })

  it('reads double tap and its ring source', () => {
    expect(normalizeInput({ sysEvent: { eventType: 3, eventSource: 2 }, receivedAt: at })).toMatchObject({
      kind: 'double_tap',
      source: 'ring',
    })
  })

  it('maps swipes on textEvent and never reads them as taps', () => {
    expect(normalizeInput({ textEvent: { eventType: 1, containerName: 'main' }, receivedAt: at })?.kind).toBe(
      'swipe_up',
    )
    expect(normalizeInput({ textEvent: { eventType: 2, containerName: 'main' }, receivedAt: at })?.kind).toBe(
      'swipe_down',
    )
  })

  it('accepts a tap delivered on textEvent (hardware variant)', () => {
    expect(normalizeInput({ textEvent: { containerName: 'status' }, receivedAt: at })?.kind).toBe('tap')
  })

  it('maps long press, release and lifecycle events', () => {
    const kinds = [9, 10, 4, 5, 6, 7].map(t => normalizeInput({ sysEvent: { eventType: t }, receivedAt: at })?.kind)
    expect(kinds).toEqual(['long_press', 'long_release', 'fg_enter', 'fg_exit', 'abnormal_exit', 'system_exit'])
  })

  it('ignores IMU samples and empty events', () => {
    expect(normalizeInput({ sysEvent: { eventType: 8 }, receivedAt: at })).toBeNull()
    expect(normalizeInput({ receivedAt: at })).toBeNull()
  })

  it('maps menu item selections', () => {
    expect(normalizeInput({ menuItemClickEvent: { itemID: 4 }, receivedAt: at })).toMatchObject({
      kind: 'menu_item',
      menuItemId: 4,
    })
  })
})
