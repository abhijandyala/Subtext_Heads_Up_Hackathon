import { describe, expect, it } from 'vitest'
import { InputAdapter } from './adapter'

const tap = (at: number, eventSource = 1) => ({ sysEvent: { eventSource }, receivedAt: at })
const dbl = (at: number, eventSource = 1) => ({ sysEvent: { eventType: 3, eventSource }, receivedAt: at })

describe('InputAdapter', () => {
  it('drops a firmware duplicate 50–100 ms later, keeps real repeats', () => {
    const a = new InputAdapter()
    expect(a.accept(tap(0))?.kind).toBe('tap')
    expect(a.accept(tap(60))).toBeNull()
    expect(a.accept(tap(150))?.kind).toBe('tap') // 150 ms after the accepted tap: a real second tap
    expect(a.stats.duplicates).toBe(1)
  })

  it('does not treat the same gesture from another source as a duplicate', () => {
    const a = new InputAdapter()
    a.accept(tap(0, 1))
    expect(a.accept(tap(20, 2))?.source).toBe('ring')
  })

  it('never folds a double tap into a tap or vice versa', () => {
    const a = new InputAdapter()
    expect(a.accept(dbl(0))?.kind).toBe('double_tap')
    expect(a.accept(tap(30))?.kind).toBe('tap')
  })

  it('marks a double tap right after a tap for rollback (hardware that sends click first)', () => {
    const a = new InputAdapter()
    a.accept(tap(0))
    expect(a.accept(dbl(250))).toMatchObject({ kind: 'double_tap', rollbackTap: true })
    expect(a.stats.rollbacks).toBe(1)
  })

  it('a lone double tap (simulator behaviour) or a late one is not rolled back', () => {
    const a = new InputAdapter()
    expect(a.accept(dbl(0))?.rollbackTap).toBeUndefined()
    a.accept(tap(1000))
    expect(a.accept(dbl(1500))?.rollbackTap).toBeUndefined()
  })

  it('one tap can be rolled back only once', () => {
    const a = new InputAdapter()
    a.accept(tap(0))
    expect(a.accept(dbl(200))?.rollbackTap).toBe(true)
    expect(a.accept(dbl(330))?.rollbackTap).toBeUndefined()
  })

  it('ignores IMU and unknown events', () => {
    const a = new InputAdapter()
    expect(a.accept({ sysEvent: { eventType: 8 }, receivedAt: 0 })).toBeNull()
    expect(a.accept({ receivedAt: 0 })).toBeNull()
    expect(a.stats.ignored).toBe(2)
  })
})
