import { describe, expect, it } from 'vitest'
import { extractQuantities, formatQuantity, quantitiesEquivalent, quantitiesContradict, wordsToDigits, isUnfinished, keywords, oneLine } from '../src/text/normalize'

const q = (s: string) => extractQuantities(s)[0]

describe('numbers and units', () => {
  it('reads number words', () => {
    expect(wordsToDigits('forty-eight hours')).toBe('48 hours')
    expect(wordsToDigits('thirty dollars a month')).toBe('30 dollars a month')
    expect(wordsToDigits('one hundred and five clinics')).toBe('105 clinics')
  })
  it('two days satisfies 48 hours', () => {
    expect(quantitiesEquivalent(q('in two days'), q('within 48 hours'))).toBe(true)
  })
  it('a bare forty-eight does not satisfy 48 hours', () => {
    expect(quantitiesEquivalent(q('forty-eight'), q('48 hours'))).toBe(false)
  })
  it('48 days contradicts 48 hours', () => {
    expect(quantitiesContradict(q('48 days'), q('48 hours'))).toBe(true)
  })
  it('negation is kept', () => {
    expect(q('It did not take 48 hours').negated).toBe(true)
    expect(q('It took 48 hours').negated).toBe(false)
  })
  it('money with a rate', () => {
    const fact = q('$30 per month')
    expect(fact).toMatchObject({ kind: 'money', value: 30, per: 'month' })
    expect(formatQuantity(fact)).toBe('$30/month')
    expect(quantitiesEquivalent(q('thirty dollars a month'), fact)).toBe(true)
    expect(quantitiesContradict(q('We charge thirty per year'), fact)).toBe(true)
  })
  it('keeps bounds', () => {
    expect(formatQuantity(q('up to 30 clinics'))).toBe('up to 30 clinics')
  })
  it('counts with nouns', () => {
    expect(q('We now have 30 paying customers')).toMatchObject({ kind: 'count', value: 30, noun: 'customer' })
    expect(quantitiesContradict(q('13 customers'), q('30 paying customers'))).toBe(true)
  })
  it('durations format as written', () => {
    expect(formatQuantity(q('First customer within 48 hours'))).toBe('48 hours')
  })
})

describe('utterance shape', () => {
  it('detects unfinished thoughts', () => {
    expect(isUnfinished('We signed our first customer in')).toBe(true)
    expect(isUnfinished('We signed our first customer in.')).toBe(true)
    expect(isUnfinished('We signed our first customer in two days.')).toBe(false)
  })
  it('stems keywords with synonyms', () => {
    expect(keywords('Is anyone paying?')).toEqual(['pay'])
    expect(keywords('Our first clients signed up')).toEqual(['first', 'customer', 'sign'])
  })
})

describe('references are not amounts', () => {
  it('“slide two”, “page 3”, “step #4” give no quantity; real amounts nearby still do', () => {
    expect(extractQuantities('then a judge asks about pricing on slide two')).toEqual([])
    expect(extractQuantities('see page 3 and step #4')).toEqual([])
    expect(extractQuantities('on slide 2 we show 30 paying customers').map(x => x.value)).toEqual([30])
    expect(q('two introductions to schools')).toMatchObject({ kind: 'count', value: 2 })
  })
})


describe('one line', () => {
  it('turns line breaks and runs of spaces into one space', () => {
    expect(oneLine('WHEN YOU LOSE\nYOUR PLACE · skipped point')).toBe('WHEN YOU LOSE YOUR PLACE · skipped point')
    expect(oneLine('  A\r\n\tB  ')).toBe('A B')
  })
})
