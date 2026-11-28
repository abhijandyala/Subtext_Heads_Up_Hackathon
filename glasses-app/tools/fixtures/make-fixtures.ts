// Section 3 P2: the synthetic sample material (PRD p.23: a synthetic deck in demos).
//   npx tsx tools/fixtures/make-fixtures.ts   → public/fixtures/pitch-deck.pdf, script.txt, and (P3)
//                                                pitch-deck.pptx (with speaker notes), script.docx
// The deck is built to exercise "what was read":
//   slide 3 says 13 paying customers (the script says 30: a conflict)
//   slide 4 is the brief's fact: first customer within 48 hours at $30 per month
//   slide 5 is an IMAGE ONLY (a real embedded picture, no text): "can't read"
//   slide 6 is EMPTY: "empty", which is different from unreadable
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const OUT = fileURLToPath(new URL('../../public/fixtures/', import.meta.url))
mkdirSync(OUT, { recursive: true })

/** A small RGB PNG of a bar chart: pixels only, no text. */
function chartPng(w = 320, h = 180): Uint8Array {
  const rows: Buffer[] = []
  const bars = [40, 70, 55, 110, 150]
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3)
    for (let x = 0; x < w; x++) {
      const bar = Math.floor((x - 20) / 60)
      const inBar = bar >= 0 && bar < bars.length && (x - 20) % 60 < 40 && h - y < bars[bar]
      const [r, g, b] = inBar ? [74, 222, 128] : [24, 32, 28]
      row[1 + x * 3] = r
      row[2 + x * 3] = g
      row[3 + x * 3] = b
    }
    rows.push(row)
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}

const SLIDES: Array<{ title?: string; lines?: string[]; image?: true }> = [
  { title: 'Speaking cues for Even G2', lines: ['A private memory jog when a prepared speaker pauses.'] },
  { title: 'The problem', lines: ['A question changes the order and the speaker loses their place.', 'Scrolling scripts follow slides, not the conversation.'] },
  { title: 'Traction', lines: ['13 paying customers this month.', 'Three schools in the pilot.'] },
  { title: 'Customer proof', lines: ['First customer within 48 hours at $30 per month.'] },
  { image: true },
  {},
  { title: 'The ask', lines: ['Two introductions to schools that run debate clubs.'] },
]

const pdf = await PDFDocument.create()
pdf.setTitle('Speaking cues · pitch (synthetic sample)')
pdf.setCreator('speaking-cues fixtures')
const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
const regular = await pdf.embedFont(StandardFonts.Helvetica)
const chart = await pdf.embedPng(chartPng())
for (const s of SLIDES) {
  const page = pdf.addPage([960, 540]) // 16:9, landscape: read as slides
  page.drawRectangle({ x: 0, y: 0, width: 960, height: 540, color: rgb(0.97, 0.98, 0.97) })
  if (s.image) page.drawImage(chart, { x: 160, y: 60, width: 640, height: 360 })
  if (s.title) page.drawText(s.title, { x: 64, y: 440, size: 40, font: bold, color: rgb(0.08, 0.2, 0.14) })
  s.lines?.forEach((line, i) => page.drawText(line, { x: 64, y: 360 - i * 44, size: 26, font: regular, color: rgb(0.15, 0.15, 0.15) }))
}
writeFileSync(`${OUT}pitch-deck.pdf`, await pdf.save())

const SCRIPT = [
  'We help speakers keep their place when a question changes the order.',
  'Most speakers rehearse with slides, then a judge asks about pricing on slide two.',
  'Our glasses listen during the talk and offer a few words when the room falls quiet.',
  'The speaker decides how to say the rest.',
  'Notes: slow down here and look at the judges.',
  'Today we have 30 paying customers this month.',
  'We are asking for two introductions to schools that run debate clubs.',
].join('\n\n')
writeFileSync(`${OUT}script.txt`, `${SCRIPT}\n`)

// ── P3: the same deck as PowerPoint, with speaker notes on two slides, and the script as Word ──
const NOTES: Record<number, string> = { 3: 'Say thirty, not thirteen: the script is newer.', 4: 'Pause after the price.' }
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const sp = (id: number, ph: string | null, lines: string[]) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr>${ph ? `<p:ph type="${ph}"/>` : ''}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${lines.map(l => `<a:p><a:r><a:t>${esc(l)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
const pptx = new JSZip()
const ctypes: string[] = []
const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`
const rels = (body: string[]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body.join('')}</Relationships>`
SLIDES.forEach((s, i) => {
  const n = i + 1
  const shapesXml = [s.title ? sp(2, 'title', [s.title]) : '', s.lines ? sp(3, 'body', s.lines) : '', sp(4, 'sldNum', [String(n)])].join('')
  const pic = s.image ? `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Chart"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/></p:blipFill><p:spPr/></p:pic>` : ''
  pptx.file(`ppt/slides/slide${n}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree>${shapesXml}${pic}</p:spTree></p:cSld></p:sld>`)
  const slideRels = [rel('rIdLayout', 'slideLayout', '../slideLayouts/slideLayout1.xml')]
  if (s.image) slideRels.push(rel('rIdImg', 'image', '../media/chart.png'))
  if (NOTES[n]) {
    slideRels.push(rel('rIdNotes', 'notesSlide', `../notesSlides/notesSlide${n}.xml`))
    pptx.file(`ppt/notesSlides/notesSlide${n}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes ${NS}><p:cSld><p:spTree>${sp(2, 'sldImg', [])}${sp(3, 'body', [NOTES[n]])}${sp(4, 'sldNum', [String(n)])}</p:spTree></p:cSld></p:notes>`)
    ctypes.push(`<Override PartName="/ppt/notesSlides/notesSlide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`)
  }
  pptx.file(`ppt/slides/_rels/slide${n}.xml.rels`, rels(slideRels))
  ctypes.push(`<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`)
})
pptx.file('ppt/media/chart.png', chartPng())
pptx.file('ppt/presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS}><p:sldIdLst>${SLIDES.map((_, i) => `<p:sldId id="${256 + i}" r:id="rIdS${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`)
pptx.file('ppt/_rels/presentation.xml.rels', rels(SLIDES.map((_, i) => rel(`rIdS${i + 1}`, 'slide', `slides/slide${i + 1}.xml`))))
pptx.file('_rels/.rels', rels([rel('rId1', 'officeDocument', 'ppt/presentation.xml')]))
pptx.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>${ctypes.join('')}</Types>`)
writeFileSync(`${OUT}pitch-deck.pptx`, await pptx.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))

const docx = new JSZip()
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
docx.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${SCRIPT.split('\n\n').map(p => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`)
docx.file('_rels/.rels', rels([rel('rId1', 'officeDocument', 'word/document.xml')]))
docx.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`)
writeFileSync(`${OUT}script.docx`, await docx.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
console.log(`wrote ${OUT}pitch-deck.pdf and .pptx (${SLIDES.length} slides), script.txt and .docx`)
