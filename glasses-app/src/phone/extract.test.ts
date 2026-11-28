// P2: what was read from the sample deck and script (public/fixtures, made by
// tools/fixtures/make-fixtures.ts). Node runs pdf.js's legacy build; the phone
// runs the browser build with a worker. Same extraction code.
import { readFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, degrees, type PDFFont, type PDFPage } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { ExtractError, nameFromFile, pasteToUnits, pdfToUnits, unitStatus, type PdfLib } from './extract'

const fixture = (name: string) => readFileSync(new URL(`../../public/fixtures/${name}`, import.meta.url))
const lib = async () => (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib

// Small PDFs drawn the way slide exporters draw them: each call is its own text object at an
// exact position (as Keynote, PowerPoint and Google Slides exports do), read by the real pdf.js.
interface TextOpts { size?: number; bold?: boolean; tc?: number; rise?: number; matrix?: string; font?: string }
interface Draw {
  /** Draws text at (x, y); returns where it ends. */
  text(s: string, x: number, y: number, o?: TextOpts): number
  page: PDFPage
  doc: PDFDocument
}
async function pdfOf(...pages: Array<(d: Draw) => void | Promise<void>>): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const reg = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const draw of pages) {
    let page = doc.addPage([960, 540])
    const ops: string[] = []
    const keys = new Map<PDFFont, string>()
    const d: Draw = {
      doc,
      get page() {
        return page
      },
      set page(p) {
        page = p
      },
      text(s, x, y, o = {}) {
        const f = o.bold ? bold : reg
        const size = o.size ?? 24
        if (!keys.has(f)) keys.set(f, page.node.newFontDictionary(f.name, f.ref).toString())
        const state = `${o.tc ? `${o.tc} Tc ` : ''}${o.rise ? `${o.rise} Ts ` : ''}`
        ops.push(`BT ${o.font ?? keys.get(f)} ${size} Tf ${state}${o.matrix ?? `1 0 0 1 ${x} ${y}`} Tm ${o.font ? s : f.encodeText(s)} Tj ET`)
        return x + f.widthOfTextAtSize(s, size) + (o.tc ?? 0) * s.length
      },
    }
    await draw(d)
    if (ops.length) page.node.addContentStream(doc.context.register(doc.context.flateStream(ops.join('\n'))))
  }
  return doc.save()
}
const read = async (data: Uint8Array) => pdfToUnits(data, await lib())
const texts = async (data: Uint8Array) => (await read(data)).map(u => u.text)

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

  // ── Hardening: realistic exports (see the PDF test set in the extraction report) ──

  it('joins runs that touch, even across a font change, and spaces runs with a gap', async () => {
    const data = await pdfOf(d => {
      // A bold part of a word, a fallback-font accent, a bold number with a plain unit.
      let x = d.text('Pay', 64, 400, { bold: true })
      d.text('ing customers grew', x, 400)
      x = d.text('Caf', 64, 350)
      x = d.text('é', x, 350, { bold: true })
      d.text(' owner signed', x, 350)
      x = d.text('13', 64, 300, { bold: true })
      x = d.text('% growth,', x, 300)
      d.text('$1.2M ARR', x + 20, 300, { bold: true })
      // Every glyph its own run (subset-font switching): the second "l" and the dots are real.
      x = 64
      for (const [i, ch] of [...'Hello all...'].entries()) x = ch === ' ' ? x + 7 : d.text(ch, x, 250, { bold: i % 2 === 1 })
      // A label box and a number box that touch are still two things.
      x = d.text('Paying customers', 64, 200)
      d.text('13', x, 200, { bold: true })
    })
    expect(await texts(data)).toEqual(['Paying customers grew\nCafé owner signed\n13% growth, $1.2M ARR\nHello all...\nPaying customers 13'])
  })

  it('reads a small raised or lowered number as a footnote mark or subscript, not part of the number', async () => {
    const data = await pdfOf(d => {
      let x = d.text('We have 30', 64, 400)
      x = d.text('1', x, 412, { size: 14 })
      d.text(' paying customers.', x, 400)
      x = d.text('Retention 92%', 64, 350)
      x = d.text('2', x, 350, { size: 14, rise: 12 })
      d.text(' after 90 days.', x, 350)
      x = d.text('Cuts CO', 64, 300)
      x = d.text('2', x, 295, { size: 14 })
      d.text(' per talk.', x, 300)
    })
    expect(await texts(data)).toEqual(['We have 30¹ paying customers.\nRetention 92%² after 90 days.\nCuts CO₂ per talk.'])
  })

  it('reads text drawn on top of itself (a shadow, fake bold) once', async () => {
    const data = await pdfOf(d => {
      d.text('Shadowed title', 66, 438, { size: 40, bold: true })
      d.text('Shadowed title', 64, 440, { size: 40, bold: true })
      for (const dx of [0, 0.3, 0.6]) d.text('Fake bold line', 64 + dx, 360)
      d.text('Fake bold line', 64, 300)
    })
    expect(await texts(data)).toEqual(['Shadowed title\nFake bold line\nFake bold line'])
  })

  it('reads letter-spaced headings as words', async () => {
    const data = await pdfOf(d => {
      d.text('TRACTION', 64, 460, { size: 28, bold: true, tc: 8 })
      let x = 64
      for (const ch of 'OUR TEAM') x = d.text(ch, x, 400, { size: 28, bold: true }) + 9
      d.text('A A A battery not included', 64, 340)
    })
    expect(await texts(data)).toEqual(['TRACTION\nOUR TEAM\nA A A battery not included'])
  })

  it('puts a slide drawn out of order back in reading order, and leaves side-by-side columns alone', async () => {
    const data = await pdfOf(
      d => {
        // Bullets drawn bottom-up, the title last, a footer first: z-order, not reading order.
        d.text('Draft', 64, 30, { size: 10 })
        for (const [i, b] of ['• Finally they carry on', '• Then a cue appears', '• First, the speaker pauses'].entries()) d.text(b, 64, 272 + i * 44)
        d.text('How it works', 64, 440, { size: 40, bold: true })
      },
      d => {
        d.text('Before and after', 64, 460, { size: 36, bold: true })
        for (const [i, l] of ['Before', 'Scripts scroll', 'Order derails'].entries()) d.text(l, 64, 390 - i * 32)
        for (const [i, l] of ['After', 'Cues follow you', 'Any order works'].entries()) d.text(l, 500, 390 - i * 32)
      },
    )
    expect(await texts(data)).toEqual([
      'How it works\n• First, the speaker pauses\n• Then a cue appears\n• Finally they carry on\nDraft',
      'Before and after\nBefore\nScripts scroll\nOrder derails\nAfter\nCues follow you\nAny order works',
    ])
  })

  it('reads a rotated page in the order it is shown', async () => {
    const data = await pdfOf(d => {
      d.page.setSize(540, 960)
      d.page.setRotation(degrees(90)) // shown as landscape; text drawn bottom line first
      d.text('Bottom line', 0, 0, { matrix: '0 1 -1 0 224 64' })
      d.text('Middle line', 0, 0, { matrix: '0 1 -1 0 180 64' })
      d.text('Rotated title', 0, 0, { size: 40, bold: true, matrix: '0 1 -1 0 100 64' })
    })
    const [u] = await read(data)
    expect(u.ref).toBe('slide 1')
    expect(u.text).toBe('Rotated title\nMiddle line\nBottom line')
  })

  it('drops lone page numbers and a footer repeated across the deck, so a picture slide with them is image only', async () => {
    const sample = await PDFDocument.load(fixture('pitch-deck.pdf'))
    const slide = (title: string, n: number) => (d: Draw) => {
      d.text(title, 64, 440, { size: 40, bold: true })
      d.text(`${title} in one line.`, 64, 360)
      d.text('Northwind Labs · Confidential', 64, 24, { size: 8 })
      d.text(String(n), 900, 24, { size: 8 })
    }
    const data = await pdfOf(slide('Problem', 1), slide('Answer', 2), slide('Market', 3), async d => {
      // The sample deck's picture slide, with the deck's footer and page number on it.
      const [pic] = await d.doc.copyPages(sample, [4])
      d.doc.removePage(3)
      d.page = d.doc.addPage(pic)
      d.text('Northwind Labs · Confidential', 64, 24, { size: 8 })
      d.text('Page 4 of 4', 860, 24, { size: 8 })
    })
    const units = await read(data)
    expect(units.map(u => u.text)).toEqual(['Problem\nProblem in one line.', 'Answer\nAnswer in one line.', 'Market\nMarket in one line.', ''])
    expect(unitStatus(units[3])).toBe('image_only')
    // Numbers that are content stay: a big stat, and a number that isn't this page's.
    const stats = await pdfOf(d => {
      d.text('Paying customers', 64, 440)
      d.text('13', 64, 30, { size: 40, bold: true })
      d.text('7', 900, 24, { size: 8 })
    })
    expect(await texts(stats)).toEqual(['Paying customers\n13 7'])
  })

  it('keeps a footer that is on only a couple of pages, and drops icon-font bullet glyphs', async () => {
    const data = await pdfOf(
      d => {
        d.text('Bullets', 64, 440, { size: 40, bold: true })
        // ZapfDingbats with a ToUnicode map to a private-use code point, as Wingdings bullets come out.
        const cmap = d.doc.context.flateStream('/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /P def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <6C> <F0B7> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end')
        const font = d.doc.context.register(d.doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'ZapfDingbats', ToUnicode: d.doc.context.register(cmap) }))
        const key = d.page.node.newFontDictionary('Wing', font).toString()
        d.text('<6C>', 64, 380, { size: 20, font: key })
        d.text('Fast setup', 100, 380)
        d.text('Northwind Labs · Confidential', 64, 24, { size: 8 })
      },
      d => {
        d.text('Close', 64, 440, { size: 40, bold: true })
        d.text('Northwind Labs · Confidential', 64, 24, { size: 8 })
      },
    )
    expect(await texts(data)).toEqual(['Bullets\nFast setup\nNorthwind Labs · Confidential', 'Close\nNorthwind Labs · Confidential'])
  })
})

