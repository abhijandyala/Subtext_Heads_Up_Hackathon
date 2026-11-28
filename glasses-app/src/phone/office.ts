// Section 3 P3: PowerPoint and Word, on the phone. Like PDFs, the file never leaves the device:
// only the text units go to our service (PRD p.23).
//
// PPTX is a zip. Slides are listed in ppt/presentation.xml (that is their order), each slide's text
// is in ppt/slides/slideN.xml, and its speaker notes are in the notes slide its rels point to. A
// slide becomes "slide N"; its notes become "notes N" (kind speaker_notes), kept apart from the
// slide's own words. A slide with a picture but no text is "image only · can't read".
// DOCX: Word's paragraphs (mammoth), then the same rules as pasted text.
import { ExtractError, pasteToUnits, type Unit } from './extract'

const MAX_UNIT_TEXT = 20_000

/** The slice of JSZip this needs. */
export interface ZipLib {
  loadAsync(data: ArrayBuffer | Uint8Array): Promise<{ file(path: string): { async(type: 'string'): Promise<string> } | null }>
}
/** The slice of mammoth this needs. */
export interface DocxLib {
  extractRawText(input: { arrayBuffer: ArrayBuffer; buffer: Uint8Array }): Promise<{ value: string }>
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')

/** The text of each paragraph (<a:p>) in a piece of DrawingML, one line each. */
function paragraphs(xml: string): string[] {
  const out: string[] = []
  for (const p of xml.match(/<a:p[\s>][\s\S]*?<\/a:p>/g) ?? []) {
    const line = [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\s*\/>/g)].map(m => (m[0].startsWith('<a:br') ? ' ' : decode(m[1]))).join('')
    const t = line.replace(/\s+/g, ' ').trim()
    if (t) out.push(t)
  }
  return out
}

/** Shapes (<p:sp>) with their placeholder type, if any. */
function shapes(xml: string): Array<{ ph: string | null; text: string[] }> {
  return (xml.match(/<p:sp[\s>][\s\S]*?<\/p:sp>/g) ?? []).map(sp => ({ ph: /<p:ph\b[^>]*\btype="([^"]+)"/.exec(sp)?.[1] ?? (/<p:ph\b/.test(sp) ? 'body' : null), text: paragraphs(sp) }))
}

const SKIP = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg'])
const relsOf = (xml: string) => new Map([...xml.matchAll(/<Relationship\b[^>]*>/g)].map(m => [/\bId="([^"]+)"/.exec(m[0])?.[1] ?? '', { target: /\bTarget="([^"]+)"/.exec(m[0])?.[1] ?? '', type: /\bType="([^"]+)"/.exec(m[0])?.[1] ?? '' }]))
/** "slides/slide3.xml" relative to ppt/ (or "../notesSlides/x.xml" relative to ppt/slides/). */
const resolve = (base: string, target: string) => {
  const parts = (target.startsWith('/') ? target.slice(1) : `${base}/${target}`).split('/')
  const out: string[] = []
  for (const p of parts) if (p === '..') out.pop()
  else if (p && p !== '.') out.push(p)
  return out.join('/')
}

export async function pptxToUnits(data: ArrayBuffer | Uint8Array, zipLib: ZipLib): Promise<Unit[]> {
  let zip: Awaited<ReturnType<ZipLib['loadAsync']>>
  try {
    zip = await zipLib.loadAsync(data)
  } catch {
    throw new ExtractError('That file isn’t a PowerPoint (.pptx) file. Save it as .pptx, or export a PDF.')
  }
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? null
  const pres = await read('ppt/presentation.xml')
  const presRels = await read('ppt/_rels/presentation.xml.rels')
  if (!pres || !presRels) throw new ExtractError('That file isn’t a PowerPoint (.pptx) file. Save it as .pptx, or export a PDF.')
  const rels = relsOf(presRels)
  const slidePaths = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map(m => rels.get(m[1])?.target).filter((t): t is string => !!t).map(t => resolve('ppt', t))
  const units: Unit[] = []
  for (const [i, path] of slidePaths.entries()) {
    const n = i + 1
    const xml = (await read(path)) ?? ''
    const text = shapes(xml)
      .filter(s => !s.ph || !SKIP.has(s.ph))
      .flatMap(s => s.text)
      .join('\n')
      .slice(0, MAX_UNIT_TEXT)
    const picture = /<p:pic[\s>]|<a:blip\b/.test(xml)
    units.push({ ref: `slide ${n}`, kind: 'slide', text, readable: !!text || !picture })
    // Speaker notes: the notes slide's body placeholder only (not the slide image or its number).
    const slideRels = await read(path.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels'))
    const notesRel = slideRels ? [...relsOf(slideRels).values()].find(r => r.type.endsWith('/notesSlide')) : undefined
    if (notesRel) {
      const notesXml = (await read(resolve(path.replace(/\/[^/]+$/, ''), notesRel.target))) ?? ''
      const notes = shapes(notesXml)
        .filter(s => s.ph === 'body')
        .flatMap(s => s.text)
        .join('\n')
        .slice(0, MAX_UNIT_TEXT)
      if (notes) units.push({ ref: `notes ${n}`, kind: 'speaker_notes', text: notes, readable: true })
    }
  }
  if (!slidePaths.length) throw new ExtractError('That presentation has no slides.')
  return units
}

export async function docxToUnits(data: ArrayBuffer, lib: DocxLib): Promise<Unit[]> {
  let text: string
  try {
    // The browser build reads `arrayBuffer`, the Node build (tests) `buffer`.
    text = (await lib.extractRawText({ arrayBuffer: data, buffer: new Uint8Array(data) })).value
  } catch {
    throw new ExtractError('That file isn’t a Word (.docx) file. Save it as .docx, or paste the text.')
  }
  const units = pasteToUnits(text)
  if (!units.length) throw new ExtractError('That document has no text.')
  return units
}

/** Which reader a picked file needs, from its name (phones often give no MIME type). */
export function formatOf(fileName: string): 'pdf' | 'pptx' | 'docx' | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase()
  return ext === 'pdf' ? 'pdf' : ext === 'pptx' ? 'pptx' : ext === 'docx' ? 'docx' : null
}
