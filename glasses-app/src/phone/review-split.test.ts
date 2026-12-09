// Rokid Step 5: the review's "Numbers you got wrong" and "Points you missed", split from missed_points.
import { describe, expect, it } from 'vitest'
import { splitMissed } from './review'

const item = (text: string) => ({ text, utterance_ids: [], sources: [] })

describe('splitMissed', () => {
  it('puts a wrong figure (speech-service: You said "…"; slide says …) in its own list, in order', () => {
    const r = splitMissed([
      item('Traction · Weekly orders'),
      item('You said "1,500 orders" at 00:42; slide 5 says 1,200 orders a week.'),
      item('Unit economics · $96 lifetime value wasn’t said'),
      item('You said "$20" at 01:10; slide 6 says CAC of $14.'),
    ])
    expect(r.wrongNumbers.map(i => i.text)).toEqual(['You said "1,500 orders" at 00:42; slide 5 says 1,200 orders a week.', 'You said "$20" at 01:10; slide 6 says CAC of $14.'])
    expect(r.missed.map(i => i.text)).toEqual(['Traction · Weekly orders', 'Unit economics · $96 lifetime value wasn’t said'])
  })
  it('nothing missed: both empty', () => {
    expect(splitMissed([])).toEqual({ wrongNumbers: [], missed: [] })
  })
})

describe('the server still words a wrong figure the way splitMissed expects', () => {
  it('speech-service/src/review/review.ts pushes `You said "…"` into missed_points', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('../../../speech-service/src/review/review.ts', import.meta.url), 'utf8')
    expect(src).toContain('missed.push({ text: `You said "${c.said}"')
  })
})
