import { describe, expect, it } from 'vitest'
import { composeFrame } from './renderer'
import { GLANCE_FRAMES, scoreGlance } from './glance'

describe('G19 glance frames', () => {
  it('every word a reader must repeat is actually on the fitted lens', () => {
    for (const g of GLANCE_FRAMES) {
      const f = composeFrame(g.view)
      const shown = `${f.cue.text} ${f.mate.text}`.toLowerCase()
      for (const t of g.mustSay) expect(shown, `${g.id}: "${t}"`).toContain(t.toLowerCase())
      if (g.teammate) expect(f.mate.text.toLowerCase(), g.id).toContain(g.teammate.toLowerCase().split(/[-\s]/)[0])
    }
  })

  it('scores answers by their key words', () => {
    const neg = GLANCE_FRAMES.find(g => g.id === 'negation')!
    expect(scoreGlance(neg, 'pilot did not renew', 'Priya')).toEqual({ fact: true, teammate: true })
    expect(scoreGlance(neg, 'the pilot renewed', 'Priya')).toEqual({ fact: false, teammate: true })
    expect(scoreGlance(neg, 'pilot did not renew, from priya', '')).toEqual({ fact: true, teammate: true })
    const q = GLANCE_FRAMES.find(g => g.id === 'qualifier')!
    expect(scoreGlance(q, '30 paying customers', '')).toEqual({ fact: false, teammate: null })
  })
})
