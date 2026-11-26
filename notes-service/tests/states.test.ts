import { describe, expect, it } from 'vitest'
import { canMove, canRevise, FINAL_STATES, NOTE_STATES } from '../src/states.ts'

describe('note states', () => {
  it('follows the delivery path', () => {
    expect(canMove('received', 'delivered')).toBe(true)
    expect(canMove('delivered', 'shown')).toBe(true)
    expect(canMove('shown', 'hidden')).toBe(true)
    expect(canMove('hidden', 'shown')).toBe(true) // double-tap recall
    expect(canMove('shown', 'spoken')).toBe(true)
    expect(canMove('received', 'pending')).toBe(true)
    expect(canMove('pending', 'delivered')).toBe(true)
  })

  it('never goes back from a final state', () => {
    for (const from of FINAL_STATES) for (const to of NOTE_STATES) expect(canMove(from, to)).toBe(false)
    for (const s of FINAL_STATES) expect(canRevise(s)).toBe(false)
  })

  it('only expires notes that were never shown', () => {
    expect(canMove('received', 'expired')).toBe(true)
    expect(canMove('delivered', 'expired')).toBe(true)
    expect(canMove('shown', 'expired')).toBe(false)
    expect(canMove('hidden', 'expired')).toBe(false)
  })

  it('treats hidden as not used: it can still be recalled or said', () => {
    expect(canMove('hidden', 'spoken')).toBe(true)
    expect(FINAL_STATES.has('hidden')).toBe(false)
  })

  it('only rejects a note on arrival', () => {
    expect(NOTE_STATES.filter(s => canMove(s, 'rejected'))).toEqual(['received'])
  })
})
