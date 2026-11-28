import { describe, expect, it } from 'vitest'
import { properNouns, talkKeyterms } from '../src/live/keyterms'
import type { Prepared } from '../src/prep/model'

describe('keyterms: the talk’s own words for the recognizer', () => {
  it('finds names and product names, not sentence starts or everyday words', () => {
    expect(properNouns('Speaking cues for Even G2. A private memory jog when a prepared speaker pauses.')).toEqual(['Even G2'])
    expect(properNouns('Our pilot runs at Lincoln High with Priya Shah; Telegram notes arrive at a pause.')).toEqual(['Lincoln High', 'Priya Shah', 'Telegram'])
    expect(properNouns('Today we have 30 paying customers. We are asking for two introductions.')).toEqual([])
  })
  it('puts the talk’s name and the team first, then the material’s names, at most 50', () => {
    const p = {
      team: [{ presenter_id: 'p-a', name: 'Abhi' }, { presenter_id: 'p-b', name: 'Adhvik' }],
      sections: [{ title: 'Speaking cues for Even G2', points: [{ label: 'Memory jog', summary: 'Even G2 gives prepared speakers a jog.', details: [{ excerpt: 'Works with Even G2 and Telegram.' }] }] }],
    } as unknown as Prepared
    const k = talkKeyterms(p, 'Speaking cues · pitch')
    expect(k.slice(0, 4)).toEqual(['Speaking Cues', 'Pitch', 'Abhi', 'Adhvik'])
    // Even when the talk's own name isn't in its title, the deck's opening title supplies it.
    expect(talkKeyterms(p, 'Pitch to the judges')).toContain('Speaking Cues')
    expect(k).toContain('Even G2')
    expect(k).toContain('Telegram')
    expect(k.length).toBeLessThanOrEqual(50)
  })
})
