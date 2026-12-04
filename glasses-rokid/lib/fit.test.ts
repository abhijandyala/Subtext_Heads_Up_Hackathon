import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { ELLIPSIS, FONTS, LINE_WIDTH, SAFETY_PX, charsPerLine, fitLine, measure } from './fit.ts'

// Cases adapted from the G2 tests (glasses-app/src/lens/fit.test.ts), with the
// Rokid fonts and widths. Widths below 456 px stand in for tighter lines.
const cue = FONTS.cue
const note = FONTS.mate
const label = FONTS.label
const W = LINE_WIDTH

describe('measure', () => {
  test('matches what aix preview drew on December 4, 2026', () => {
    // 24 px monospace: 31 characters on a 456 px line (30 + "…" when cut).
    assert.equal(charsPerLine(cue), 31)
    assert.equal(charsPerLine(FONTS.status), 63)
    assert.equal(charsPerLine(label), 63)
    assert.equal(charsPerLine(note), 54)
    assert.equal(Math.round(measure('0', cue) * 100) / 100, 14.45)
    // A real sentence at 15 px: 382.7 px in the preview.
    assert.equal(Math.round(measure('Mention the Riverside Clinic pilot before you get to pricing', note) * 10) / 10, 382.7)
  })

  test('unknown characters count as a full em, so estimates err wide', () => {
    assert.equal(measure('漢', note), 15)
  })
})

describe('fitLine', () => {
  test('leaves text that fits untouched', () => {
    const r = fitLine('First customer · 48 hours', 'cue', cue)
    assert.equal(r.text, 'First customer · 48 hours')
    assert.equal(r.fitted, true)
    assert.deepEqual(r.steps, [])
  })

  test('tidies whitespace', () => {
    assert.equal(fitLine('  First   customer\n· 48 hours ', 'cue', cue).text, 'First customer · 48 hours')
  })

  test('keeps the negation and the number: "It did not take 48 hours"', () => {
    const r = fitLine('It did not take 48 hours to sign our very first paying customer after the launch', 'cue', cue)
    assert.ok(r.width <= W - SAFETY_PX)
    assert.match(r.text, /\bnot\b/)
    assert.match(r.text, /48 (hours|hrs)/)
    assert.equal(r.lostProtected, false)
  })

  test('keeps a bound: "up to 30"', () => {
    const r = fitLine('Pilot capacity this quarter · up to 30 clinics across the whole northern region', 'cue', cue)
    assert.match(r.text, /up to 30 clinics/)
    assert.ok(r.width <= W - SAFETY_PX)
  })

  test('keeps qualifiers like "paid" and "recurring"', () => {
    const r = fitLine('Our very first paid customer signed a recurring contract worth 30 dollars a month', 'cue', cue)
    assert.match(r.text, /\bpaid\b/)
    assert.match(r.text, /\brecurring\b/)
    assert.match(r.text, /\b30 dollars\b/)
  })

  test('abbreviates before dropping words: "$30 per month" → "$30/month"', () => {
    const r = fitLine('Recurring revenue is $30 per month', 'cue', cue)
    assert.equal(r.text, 'Recurring revenue is $30/month')
    assert.equal(r.steps[0], 'abbreviate:/month')
  })

  test('shortens the topic, keeps the value, leaves no dangling word', () => {
    const r = fitLine('Paying customers this month · 13, up from 4 in the previous quarter after the pilot', 'cue', cue)
    assert.match(r.text, /13, up from 4/)
    assert.ok(r.width <= W - SAFETY_PX)
    for (const seg of r.text.split(' · ')) assert.doesNotMatch(seg, /(\s&|\b(this|and|to|of|the|in|after))$/, r.text)
  })

  test('drops an unprotected topic segment when only the value fits', () => {
    const r = fitLine('Monthly recurring revenue from the enterprise pilot · $30/month', 'cue', cue, { width: 200 })
    assert.match(r.text, /\$30\/month/)
    assert.ok(r.width <= 200 - SAFETY_PX)
  })

  test('teammate notes keep the sender and become an excerpt ending in "…"', () => {
    const r = fitLine('Alexandria · Please remember to thank the organisers and the two judges from the morning panel', 'note', note, { keepPrefix: 'Alexandria · ' })
    assert.ok(r.text.startsWith('Alexandria · Please remember'), r.text)
    assert.ok(r.text.endsWith(ELLIPSIS), r.text)
    assert.ok(r.width <= W - SAFETY_PX)
  })

  test('a note excerpt never cuts off a late negation', () => {
    const r = fitLine('Adhvik · Talk about pricing and the clinic rollout first but please do not mention the Riverside pilot yet', 'note', note, { keepPrefix: 'Adhvik · ', width: 360 })
    assert.ok(r.text.startsWith('Adhvik · '))
    assert.match(r.text, /\bnot\b/)
    assert.ok(r.steps.includes('excerpt-would-cut-protected'), r.steps.join())
  })

  test('a very long sender name is shortened so the note still shows', () => {
    const r = fitLine('Alexandria-Catherine-Montgomery-Smythe · Thank the judges and the organisers of the morning panel', 'note', note, { keepPrefix: 'Alexandria-Catherine-Montgomery-Smythe · ', width: 300 })
    assert.ok(r.steps.includes('shorten-prefix'))
    assert.match(r.text, /^Alexandria[^ ]*\. · Thank/)
  })

  test('shortens labels and keeps the slide reference', () => {
    const r = fitLine('SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY AFTERNOON', 'label', label, { width: 250 })
    assert.match(r.text, /PARA(GRAPH)? 6/)
    assert.ok(r.width <= 250 - SAFETY_PX)
  })
})

describe('fitLine property: always fits, never silently loses protected words', () => {
  let seed = 42
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
  const WORDS = 'customers pilot pricing clinic launch revenue signed renewed quarter market team product demo judges panel rollout contract year growth churn'.split(' ')
  const FILL = ['the', 'a', 'very', 'just', 'really', 'our', 'with', 'from', 'after', 'before', 'and']
  const PROTECTED = ['48 hours', '$30/month', 'not', 'never', 'up to 30', '13%', "didn't", 'paid 13 customers', '2.5M', 'zero']
  const KINDS = [
    ['cue', FONTS.cue],
    ['note', FONTS.mate],
    ['status', FONTS.status],
    ['label', FONTS.label],
  ] as const

  test('holds for 2,000 random sentences at random widths', () => {
    for (let n = 0; n < 2000; n++) {
      const parts: string[] = []
      const must: string[] = []
      const len = 4 + Math.floor(rand() * 16)
      for (let i = 0; i < len; i++) {
        const r = rand()
        if (r < 0.15) {
          const p = pick(PROTECTED)
          parts.push(p)
          must.push(...p.split(' ').filter(t => /\d|^not$|never|didn't|paid|zero|%|\$/.test(t)))
        } else parts.push(r < 0.5 ? pick(FILL) : pick(WORDS))
      }
      const text = rand() < 0.4 ? `${pick(WORDS)} ${pick(WORDS)} · ${parts.join(' ')}` : parts.join(' ')
      const width = 140 + Math.floor(rand() * (W - 140))
      const [kind, font] = pick([...KINDS])
      const r = fitLine(text, kind, font, { width })
      assert.ok(measure(r.text, font) <= width - SAFETY_PX, `${text} @${width} → ${r.text}`)
      if (!r.lostProtected) for (const token of must) assert.ok(r.text.includes(token), `${text} @${width} → ${r.text} lost ${token}`)
    }
  })
})
