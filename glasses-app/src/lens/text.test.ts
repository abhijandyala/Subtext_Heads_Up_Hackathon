import { describe, expect, it } from 'vitest'
import glyphs from './glyphs.json'
import { LINE_HEIGHT, isLensSafe, measureText, sanitize } from './text'

describe('glyph table (from the G7 simulator audit)', () => {
  it('covers every lens-safe character with a positive advance', () => {
    for (let code = 0x20; code <= 0xff; code++) {
      const ch = String.fromCharCode(code)
      if (isLensSafe(ch)) expect(glyphs.advances[ch as keyof typeof glyphs.advances], `U+${code.toString(16)}`).toBeGreaterThan(0)
    }
  })

  it('records the 27 px line pitch', () => {
    expect(LINE_HEIGHT).toBe(27)
  })

  it('agrees with the hardware notes: ` ¨ ¯ ´ µ ¸ render blank', () => {
    expect(glyphs.blank).toEqual(expect.arrayContaining(['`', '¨', '¯', '´', 'µ', '¸']))
    for (const ch of '`¨¯´µ¸') expect(isLensSafe(ch)).toBe(false)
  })
})

describe('sanitize', () => {
  it('keeps plain cue text untouched', () => {
    expect(sanitize('First customer · 48 hours')).toEqual({ text: 'First customer · 48 hours', dropped: [] })
  })

  it('never drops digits, currency or letters', () => {
    expect(sanitize('$30/month · £20 · ¥500 · 12%').text).toBe('$30/month · £20 · ¥500 · 12%')
    expect(sanitize('€30 per seat').text).toBe('EUR 30 per seat')
    expect(sanitize('Łódź · Ørsted · Šimon · Œuvre').text).toBe('Lódz · Ørsted · Simon · OEuvre')
  })

  it('maps typography to safe equivalents', () => {
    expect(sanitize('It’s “done” — 3…5 → next • ok').text).toBe('It\'s "done" - 3...5 -> next · ok')
    expect(sanitize('≤ 30 ✓').text).toBe('<= 30 yes')
  })

  it('flattens to one line and tidies spaces', () => {
    expect(sanitize('two\nlines\t here  ').text).toBe('two lines here')
  })

  it('drops unknown symbols and reports them', () => {
    expect(sanitize('Pilot 🚀 live')).toEqual({ text: 'Pilot live', dropped: ['🚀'] })
  })

  it('never drops a letter from any Latin script block', () => {
    // Latin Extended-A: every letter must survive as some letter.
    for (let code = 0x100; code <= 0x17f; code++) {
      const ch = String.fromCharCode(code)
      const r = sanitize(`a${ch}b`)
      expect(r.dropped, `U+${code.toString(16)} ${ch}`).toEqual([])
      expect(r.text.length, ch).toBeGreaterThan(2)
    }
  })

  it('only ever outputs lens-safe characters', () => {
    const nasty = 'Ω≈ç√∫˜µ≤≥÷ åß∂ƒ©˙∆˚¬…æ œ∑´®†¥¨ˆøπ“‘ ¡™£¢∞§¶•ªº–≠ `¨¯´µ¸ 漢字 😀'
    for (const ch of sanitize(nasty).text) expect(isLensSafe(ch), ch).toBe(true)
  })
})

describe('measureText', () => {
  // Widths measured on the simulator lens in G7 (bar-to-bar, real rendering).
  const MEASURED: Array<[string, number]> = [
    ['First customer · 48 hours', 216],
    ['Recurring revenue · $30/month', 270],
    ['Adhvik · Mention the pilot', 218],
    ['20 s left · move to ask', 194],
    ['DECK · SLIDE 4', 125],
    ['Margin · no figure in materials', 252],
    ['AVATAR Type WAVE Yo', 191],
    ["You're next · customer results", 254],
  ]
  it.each(MEASURED)('"%s" is within 2 px of the %d px the simulator rendered', (text, px) => {
    expect(Math.abs(measureText(text) - px)).toBeLessThanOrEqual(2)
  })

  it('is zero for empty text', () => {
    expect(measureText('')).toBe(0)
  })
})
