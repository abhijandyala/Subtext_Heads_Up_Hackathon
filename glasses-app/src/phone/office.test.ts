// P3: PowerPoint (slides and speaker notes kept apart) and Word, from the sample fixtures
// (tools/fixtures/make-fixtures.ts). The phone runs the same code with the browser builds.
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import { describe, expect, it } from 'vitest'
import { ExtractError, unitStatus } from './extract'
import { docxToUnits, formatOf, pptxToUnits } from './office'

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../public/fixtures/${name}`, import.meta.url)))

describe('P3 PowerPoint and Word', () => {
  it('reads the sample deck: slides in order, notes apart, the picture slide unreadable, the empty slide empty', async () => {
    const units = await pptxToUnits(fixture('pitch-deck.pptx'), JSZip)
    expect(units.map(u => [u.ref, u.kind, unitStatus(u)])).toEqual([
      ['slide 1', 'slide', 'text'],
      ['slide 2', 'slide', 'text'],
      ['slide 3', 'slide', 'text'],
      ['notes 3', 'speaker_notes', 'text'],
      ['slide 4', 'slide', 'text'],
      ['notes 4', 'speaker_notes', 'text'],
      ['slide 5', 'slide', 'image_only'],
      ['slide 6', 'slide', 'empty'],
      ['slide 7', 'slide', 'text'],
    ])
    expect(units[2].text).toBe('Traction\n13 paying customers this month.\nThree schools in the pilot.')
    expect(units[3].text).toBe('Say thirty, not thirteen: the script is newer.') // the notes' body only: no slide number
    expect(units.some(u => /^\d+$/.test(u.text.split('\n').at(-1) ?? ''))).toBe(false) // slide numbers aren't content
  })

  it('reads the sample script from Word: paragraphs, with "Notes:" kept as the speaker’s', async () => {
    const units = await docxToUnits(fixture('script.docx').buffer.slice(0) as ArrayBuffer, mammoth)
    expect(units).toHaveLength(7)
    expect(units[5]).toMatchObject({ ref: 'para 6', kind: 'paragraph', text: 'Today we have 30 paying customers this month.' })
    expect(units[4]).toMatchObject({ ref: 'notes 5', kind: 'speaker_notes', text: 'slow down here and look at the judges.' })
  })

  it('refuses the wrong file with a plain message', async () => {
    await expect(pptxToUnits(fixture('pitch-deck.pdf'), JSZip)).rejects.toThrow(ExtractError)
    await expect(docxToUnits(fixture('pitch-deck.pdf').buffer.slice(0) as ArrayBuffer, mammoth)).rejects.toThrow(ExtractError)
    expect([formatOf('Deck v3.PPTX'), formatOf('script.docx'), formatOf('a.pdf'), formatOf('notes.key')]).toEqual(['pptx', 'docx', 'pdf', null])
  })
})
