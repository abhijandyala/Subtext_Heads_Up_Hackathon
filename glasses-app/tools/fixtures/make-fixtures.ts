// Section 3 P2: the synthetic sample material (PRD p.23: a synthetic deck in demos).
//   npx tsx tools/fixtures/make-fixtures.ts   → public/fixtures/pitch-deck.pdf, public/fixtures/script.txt
// The deck is built to exercise "what was read":
//   slide 3 says 13 paying customers (the script says 30: a conflict)
//   slide 4 is the brief's fact: first customer within 48 hours at $30 per month
//   slide 5 is an IMAGE ONLY (a real embedded picture, no text): "can't read"
//   slide 6 is EMPTY: "empty", which is different from unreadable
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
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
console.log(`wrote ${OUT}pitch-deck.pdf (${SLIDES.length} slides) and ${OUT}script.txt`)
