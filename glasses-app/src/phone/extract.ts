// Section 3 P2: turn material into text units, on the phone. The file itself
// never leaves the device: only these units go to our service (PRD p.23).
//
// PDF: one unit per page. A page with text is readable. A page with pictures
// but no text is "image only · can't read" (readable: false). A page with
// neither is "empty" (readable, no text). PRD p.6: unreadable ≠ empty.
// Landscape documents are decks, so their pages are called slides.
//
// Pasted text: blank lines separate paragraphs ("para N"). A paragraph that
// starts with "Notes:" is the speaker's own notes, kept apart from slide text.

export type UnitKind = 'slide' | 'page' | 'paragraph' | 'speaker_notes'
export interface Unit {
  ref: string
  kind: UnitKind
  text: string
  readable: boolean
}

export const MAX_PAGES = 300
const MAX_UNIT_TEXT = 20_000

/** The slice of pdf.js this needs (the browser build or Node's legacy build). */
export interface PdfLib {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; disableFontFace?: boolean; verbosity?: number }): { promise: Promise<PdfDoc>; destroy(): Promise<void> }
  OPS: Record<string, number>
}
interface PdfDoc {
  numPages: number
  getPage(n: number): Promise<PdfPage>
}
interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number }
  getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>
  getOperatorList(): Promise<{ fnArray: number[] }>
}

export class ExtractError extends Error {}

/** Lines tidied: runs of spaces collapsed, blank lines dropped. */
const tidy = (s: string) =>
  s
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')

export async function pdfToUnits(data: Uint8Array, lib: PdfLib, onPage?: (done: number, total: number) => void): Promise<Unit[]> {
  let doc: PdfDoc
  // verbosity 0: errors only (pdf.js warns about fonts it doesn't need for text).
  const task = lib.getDocument({ data, isEvalSupported: false, disableFontFace: true, verbosity: 0 })
  try {
    doc = await task.promise
  } catch (err) {
    const name = (err as { name?: string })?.name
    throw new ExtractError(name === 'PasswordException' ? 'This PDF is password-protected. Remove the password and try again.' : 'This file couldn’t be opened as a PDF.')
  }
  try {
    if (doc.numPages > MAX_PAGES) throw new ExtractError(`This PDF has ${doc.numPages} pages; the limit is ${MAX_PAGES}.`)
    const imageOps = new Set(
      ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageXObjectRepeat', 'paintImageMaskXObjectGroup', 'paintInlineImageXObjectGroup', 'paintImageMaskXObjectRepeat']
        .map(k => lib.OPS[k])
        .filter((v): v is number => typeof v === 'number'),
    )
    const pages: Array<{ text: string; hasImage: boolean; landscape: boolean }> = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const vp = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const text = tidy(content.items.map(i => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join(''))
      const hasImage = text ? false : (await page.getOperatorList()).fnArray.some(f => imageOps.has(f))
      pages.push({ text, hasImage, landscape: vp.width > vp.height })
      onPage?.(n, doc.numPages)
    }
    const deck = pages.filter(p => p.landscape).length > pages.length / 2
    return pages.map((p, i) => ({
      ref: `${deck ? 'slide' : 'page'} ${i + 1}`,
      kind: deck ? 'slide' : 'page',
      text: p.text.slice(0, MAX_UNIT_TEXT),
      // No text but a picture: we can't read it. No text and no picture: empty, but read fine.
      readable: !!p.text || !p.hasImage,
    }))
  } finally {
    await task.destroy().catch(() => {})
  }
}

export function pasteToUnits(text: string): Unit[] {
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(tidy)
    .filter(Boolean)
  return blocks.map((b, i) => {
    const notes = /^notes?\s*:\s*/i.exec(b)
    return notes
      ? { ref: `notes ${i + 1}`, kind: 'speaker_notes' as const, text: b.slice(notes[0].length).slice(0, MAX_UNIT_TEXT), readable: true }
      : { ref: `para ${i + 1}`, kind: 'paragraph' as const, text: b.slice(0, MAX_UNIT_TEXT), readable: true }
  })
}

/** What a unit looks like on the phone: its text, or why there is none. */
export function unitStatus(u: Unit): 'text' | 'image_only' | 'empty' {
  if (!u.readable) return 'image_only'
  return u.text.trim() ? 'text' : 'empty'
}

/** A name for a source from its file name: "Pitch_deck-v3.pdf" → "Pitch deck v3". */
export function nameFromFile(file: string): string {
  const base = file.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return (base || 'Untitled').slice(0, 120)
}
