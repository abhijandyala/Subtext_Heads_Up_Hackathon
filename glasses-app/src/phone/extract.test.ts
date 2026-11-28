// P2: what was read from the sample deck and script (public/fixtures, made by
// tools/fixtures/make-fixtures.ts). Node runs pdf.js's legacy build; the phone
// runs the browser build with a worker. Same extraction code.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ExtractError, nameFromFile, pasteToUnits, pdfToUnits, unitStatus, type PdfLib } from './extract'

const fixture = (name: string) => readFileSync(new URL(`../../public/fixtures/${name}`, import.meta.url))
const lib = async () => (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib

describe('P2 extraction', () => {
  it('reads the sample deck: 7 slides, slide 5 image only, slide 6 empty', async () => {
    const progress: number[] = []
    const units = await pdfToUnits(new Uint8Array(fixture('pitch-deck.pdf')), await lib(), n => progress.push(n))
    expect(units.map(u => [u.ref, unitStatus(u)])).toEqual([
      ['slide 1', 'text'],
      ['slide 2', 'text'],
      ['slide 3', 'text'],
      ['slide 4', 'text'],
      ['slide 5', 'image_only'],
      ['slide 6', 'empty'],
      ['slide 7', 'text'],
    ])
    expect(units[2].text).toBe('Traction\n13 paying customers this month.\nThree schools in the pilot.')
    expect(units[3].text).toContain('First customer within 48 hours at $30 per month.')
    expect(units.every(u => u.kind === 'slide')).toBe(true)
    expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('refuses a file that isn’t a PDF with a plain message', async () => {
    await expect(pdfToUnits(new TextEncoder().encode('hello, not a pdf'), await lib())).rejects.toBeInstanceOf(ExtractError)
  })

  it('splits pasted text into paragraphs, keeps the numbering, and sets speaker notes apart', () => {
    const units = pasteToUnits(fixture('script.txt').toString())
    expect(units.map(u => `${u.ref}:${u.kind}`)).toEqual(['para 1:paragraph', 'para 2:paragraph', 'para 3:paragraph', 'para 4:paragraph', 'notes 5:speaker_notes', 'para 6:paragraph', 'para 7:paragraph'])
    expect(units[5].text).toBe('Today we have 30 paying customers this month.')
    expect(units[4].text).toBe('slow down here and look at the judges.')
    expect(pasteToUnits('  one\r\n\r\n\r\n two   words \n')).toEqual([
      { ref: 'para 1', kind: 'paragraph', text: 'one', readable: true },
      { ref: 'para 2', kind: 'paragraph', text: 'two words', readable: true },
    ])
    expect(pasteToUnits('   \n\n  ')).toEqual([])
  })

  it('names a source from its file', () => {
    expect(nameFromFile('Pitch_deck-v3.pdf')).toBe('Pitch deck v3')
    expect(nameFromFile('.pdf')).toBe('Untitled')
  })
})
