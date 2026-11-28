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
interface PdfTextItem {
  str?: string
  hasEOL?: boolean
  transform?: number[]
  width?: number
  height?: number
}
interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number; transform?: number[] }
  getTextContent(): Promise<{ items: PdfTextItem[] }>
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

// ── Page text from pdf.js items ──
// pdf.js gives text runs ("items") in drawing order, with their position. It already
// puts spaces inside a run and marks line ends. The rest is done here, from positions:
//  · two runs that touch (a font change mid-word, a bold digit, a fallback glyph) join
//    with no space: "Pay"+"ing" → "Paying", not "Pay ing";
//  · a small raised/lowered digit is a footnote or a subscript: "30"+"1" → "30¹", not "301";
//  · text drawn twice on top of itself (shadow, fake bold) is read once;
//  · letter-spaced headings ("T R A C T I O N") are read as words;
//  · when a text box is drawn after one below it, lines go top to bottom;
//  · lone page numbers, and small header/footer lines repeated on most pages, are dropped.

/** One pdf.js run, placed as the reader sees the page (y grows downward). */
interface Run {
  str: string
  x: number
  y: number
  /** Text direction (unit vector). */
  dx: number
  dy: number
  /** Advance along the direction, and font size. */
  w: number
  size: number
  ws: boolean
}
interface Line {
  text: string
  x0: number
  x1: number
  top: number
  bottom: number
  size: number
}

const mul = (a: number[], b: number[]) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]

function toRun(it: PdfTextItem, view: number[]): Run {
  const str = it.str ?? ''
  const m = mul(view, it.transform ?? [1, 0, 0, 1, 0, 0])
  const len = Math.hypot(m[0], m[1]) || 1
  const size = Math.hypot(m[2], m[3]) || it.height || 1
  return { str, x: m[4], y: m[5], dx: m[0] / len, dy: m[1] / len, w: it.width ?? 0, size, ws: !str.trim() }
}

/** Where b starts relative to the end of a: gap along a's line, and rise above a's baseline. */
function offset(a: Run, b: Run) {
  const ox = b.x - a.x
  const oy = b.y - a.y
  const same = Math.abs(a.dx - b.dx) < 0.02 && Math.abs(a.dy - b.dy) < 0.02
  return { same, gap: ox * a.dx + oy * a.dy - a.w, rise: ox * a.dy - oy * a.dx }
}

const SUP: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }
const SUB: Record<string, string> = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' }
/** "T R A C T I O N": one run of single letters with a space between each (tracking, not words). */
const TRACKED = /^(?:[\p{L}\p{N}] ){2,}[\p{L}\p{N}]$/u
const PAGE_NO = /^(?:(?:page|slide|p\.)\s*)?(\d{1,3})(?:\s*(?:\/|of)\s*\d{1,3})?$/i
/** Private-use glyphs (icon-font bullets such as Wingdings' U+F0B7) and invisible marks. */
const JUNK = /[\uE000-\uF8FF\u00AD\u200B\u2060\uFEFF]/g

/** The runs of one line as text: a space only where the page shows a gap. */
function joinRuns(runs: Run[]): string {
  let out = ''
  let prev: Run | null = null
  let spaced = false
  for (const r of runs) {
    if (r.ws) {
      spaced = true
      continue
    }
    let s = TRACKED.test(r.str) ? r.str.replace(/ /g, '') : r.str
    if (prev) {
      const { same, gap, rise } = offset(prev, r)
      // Right after the text it marks, smaller, raised or lowered: a footnote mark or a subscript.
      if (same && r.size < 0.85 * prev.size && gap > -0.15 * prev.size && gap < 0.3 * prev.size && /^\d+$/.test(s)) {
        if (rise > 0.2 * prev.size && rise < prev.size) s = [...s].map(c => SUP[c]).join('')
        else if (rise < -0.1 * prev.size && rise > -0.8 * prev.size) s = [...s].map(c => SUB[c]).join('')
      }
      const em = Math.max(prev.size, r.size)
      const touching = same && gap > -0.15 * em && gap < 0.1 * em && Math.abs(rise) < em
      // Separate text boxes that happen to touch: a word against a number ("Paying customers" + "13") is two things.
      const wordMeetsNumber = (/[A-Za-z]$/.test(out) && /^\d/.test(s)) || (/\d$/.test(out) && /^[A-Za-z]{2}/.test(s))
      if (spaced || !touching || wordMeetsNumber || /\s$/.test(prev.str) || /^\s/.test(r.str)) out += ' '
    }
    out += s
    prev = r
    spaced = false
  }
  return out
}

function toLine(runs: Run[]): Line {
  let x0 = Infinity
  let x1 = -Infinity
  let top = Infinity
  let bottom = -Infinity
  let size = 0
  for (const r of runs) {
    if (r.ws) continue
    // Corners of the run's box: baseline start/end, pushed down 0.2em and up 0.8em ("up" = (dy, -dx)).
    for (const along of [0, r.w])
      for (const up of [-0.2 * r.size, 0.8 * r.size]) {
        const px = r.x + r.dx * along + r.dy * up
        const py = r.y + r.dy * along - r.dx * up
        x0 = Math.min(x0, px)
        x1 = Math.max(x1, px)
        top = Math.min(top, py)
        bottom = Math.max(bottom, py)
      }
    size = Math.max(size, r.size)
  }
  return { text: joinRuns(runs).replace(JUNK, '').trim(), x0, x1, top, bottom, size }
}

/** Text boxes in reading order. Lines drawn one under another stay together as a box. A box goes
 *  before another only if it sits wholly above it and starts left of its right edge; otherwise
 *  drawing order stands, so a page drawn in order (and side-by-side columns) is left as it was. */
function readingOrder(lines: Line[]): Line[] {
  const boxes: Line[][] = []
  for (const l of lines) {
    const box = boxes[boxes.length - 1]
    const p = box?.[box.length - 1]
    if (p && l.top > p.top && l.top - p.bottom < 1.2 * Math.max(p.size, l.size) && l.x0 < p.x1 && p.x0 < l.x1) box.push(l)
    else boxes.push([l])
  }
  const n = boxes.length
  if (n < 2 || n > 400) return lines
  const bb = boxes.map(b => ({
    x0: Math.min(...b.map(l => l.x0)),
    x1: Math.max(...b.map(l => l.x1)),
    top: Math.min(...b.map(l => l.top)),
    bottom: Math.max(...b.map(l => l.bottom)),
    size: Math.min(...b.map(l => l.size)),
  }))
  const after: number[][] = bb.map(() => [])
  const waits = new Array<number>(n).fill(0)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = bb[i]
      const b = bb[j]
      if (i !== j && a.top < b.top && a.bottom <= b.top + 0.3 * Math.min(a.size, b.size) && a.x0 < b.x1) {
        after[i].push(j)
        waits[j]++
      }
    }
  // "Above" only ever points down the page, so this always finds a box: take the earliest-drawn ready one.
  const done = new Array<boolean>(n).fill(false)
  const out: Line[] = []
  for (let k = 0; k < n; k++) {
    const i = waits.findIndex((w, idx) => w === 0 && !done[idx])
    done[i] = true
    out.push(...boxes[i])
    for (const j of after[i]) waits[j]--
  }
  return out
}

interface PageText {
  lines: Line[]
  /** Small lines in the top or bottom margin: maybe a header/footer repeated across the deck. */
  edge: Set<Line>
}

function pageText(items: PdfTextItem[], vp: { width: number; height: number; transform?: number[] }, pageNo: number): PageText {
  const view = vp.transform ?? [1, 0, 0, -1, 0, vp.height]
  const H = vp.height
  const groups: Run[][] = [[]]
  const recent: Run[] = []
  for (const it of items) {
    if (it.str) {
      const r = toRun(it, view)
      // Drawn again on top of itself (a shadow, or fake bold): keep the first copy. "On top" is
      // within half its own width, so the second "l" of "ll" drawn one glyph at a time stays.
      const copy = !r.ws && recent.some(p => p.str === r.str && Math.abs(p.size - r.size) <= 0.1 * r.size && Math.hypot(p.x - r.x, p.y - r.y) <= Math.min(0.3 * r.size, 0.5 * r.w))
      if (!copy) {
        groups[groups.length - 1].push(r)
        if (!r.ws) recent.push(r)
        if (recent.length > 40) recent.shift()
      }
    }
    if (it.hasEOL) groups.push([])
  }
  const sizes = groups.flat().filter(r => !r.ws).map(r => r.size).sort((a, b) => a - b)
  const median = sizes[Math.floor(sizes.length / 2)] ?? 0
  const inMargin = (top: number, bottom: number) => top > 0.88 * H || bottom < 0.12 * H
  // A lone page number: its own run, in the top/bottom margin, not large, close to this page's number.
  const isPageNo = (r: Run, i: number, runs: Run[]) => {
    const m = PAGE_NO.exec(r.str.trim())
    if (!m || Math.abs(Number(m[1]) - pageNo) > 2 || r.size > median || !inMargin(r.y - 0.8 * r.size, r.y)) return false
    // …and not part of nearby words ("Q3 plan 2" stays).
    const touches = (a?: Run, b?: Run) => {
      if (!a || !b || a.ws || b.ws) return false
      const o = offset(a, b)
      return o.same && Math.abs(o.gap) < 0.6 * Math.max(a.size, b.size)
    }
    return !touches(runs[i - 1], r) && !touches(r, runs[i + 1])
  }
  const lines = groups
    .map(runs => runs.filter((r, i) => !isPageNo(r, i, runs)))
    .filter(runs => runs.some(r => !r.ws))
    .map(toLine)
    .filter(l => l.text)
  // Margin lines smaller than the page's main text; or all of them when nothing else is on the page.
  const margin = lines.filter(l => inMargin(l.top, l.bottom))
  const max = Math.max(0, ...lines.filter(l => !margin.includes(l)).map(l => l.size))
  return { lines: readingOrder(lines), edge: new Set(margin.filter(l => !max || l.size < 0.8 * max)) }
}

const footerKey = (l: Line) => l.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()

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
    const pages: Array<PageText & { hasImage: boolean; landscape: boolean }> = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const vp = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const text = pageText(content.items, vp, n)
      // Only margin text (or none) may end up as no text, so look for pictures then.
      const hasImage = text.lines.every(l => text.edge.has(l)) ? (await page.getOperatorList()).fnArray.some(f => imageOps.has(f)) : false
      pages.push({ ...text, hasImage, landscape: vp.width > vp.height })
      onPage?.(n, doc.numPages)
    }
    // A small margin line on at least 3 pages and half the pages with text is the deck's header/footer.
    const seen = new Map<string, number>()
    for (const p of pages) for (const k of new Set([...p.edge].map(footerKey))) seen.set(k, (seen.get(k) ?? 0) + 1)
    const withText = pages.filter(p => p.lines.length).length
    const boilerplate = new Set([...seen].filter(([, c]) => c >= 3 && c >= withText / 2).map(([k]) => k))
    const deck = pages.filter(p => p.landscape).length > pages.length / 2
    return pages.map((p, i) => {
      const text = tidy(
        p.lines
          .filter(l => !(p.edge.has(l) && boilerplate.has(footerKey(l))))
          .map(l => l.text)
          .join('\n'),
      )
      return {
        ref: `${deck ? 'slide' : 'page'} ${i + 1}`,
        kind: deck ? 'slide' : 'page',
        text: text.slice(0, MAX_UNIT_TEXT),
        // No text but a picture: we can't read it. No text and no picture: empty, but read fine.
        readable: !!text || !p.hasImage,
      }
    })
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
