import { describe, expect, it } from 'vitest'
import { layoutLine } from './g2-lens'

// Pen positions read off simulator lens screenshots (evidence/rehearse/mirror-*-simulator.png).
const at = (text: string) => layoutLine(text, 12).filter(g => g.ch !== ' ').map(g => g.x)

describe('rehearse lens: glyphs land where the simulator puts them', () => {
  it('steps depend on the next letter (AN is 13 px, not 12)', () => {
    expect(at('ANSWER · SLIDE 3')).toEqual([12, 25, 37, 48, 64, 74, 91, 101, 113, 122, 128, 140, 156])
  })
  it('spaces step by what follows them', () => {
    expect(at('WHEN YOU LOSE YOUR PLACE · skipped point')).toEqual([12, 28, 40, 50, 67, 80, 92, 110, 118, 130, 142, 156, 169, 181, 193, 211, 223, 232, 245, 256, 271, 280, 290, 300, 304, 315, 325, 335, 353, 363, 374, 378, 388])
  })
  it('numbers and punctuation', () => {
    expect(at('First customer · 48 hours, $30/month')).toEqual([12, 22, 26, 32, 42, 54, 64, 75, 85, 92, 103, 118, 129, 140, 150, 162, 180, 190, 201, 212, 218, 229, 239, 252, 264, 275, 282, 297, 308, 318, 325])
  })
})
