// Rokid Step 5: the sample a student sees first, a demo-day pitch deck for a made-up startup.
//   npx tsx tools/fixtures/make-demo-day.ts   → public/fixtures/demo-day-pitch.pdf
// It has what pitch judges ask about (market, traction, CAC and lifetime value, the ask), each with
// a number the cue engine can check. Campus Crate and its numbers are invented for the sample.
// The older samples (pitch-deck.pdf, script.txt, …; make-fixtures.ts) stay as they are: tools and
// tests build on their deliberate conflicts and unreadable slides.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export const DEMO_DAY_SLIDES: Array<{ title: string; lines: string[] }> = [
  // No "sample" line on the slide: it would be read as a point. The file name and the PDF title say so.
  { title: 'Campus Crate', lines: ['Dorm-sized meal kits, delivered between classes.'] },
  { title: 'The problem', lines: ['Dining halls close at 8 pm.', 'In our survey of 412 students, 61% skip dinner twice a week.'] },
  { title: 'Our solution', lines: ['Five-minute meal kits in a dorm fridge locker.', '$6 a meal: order by noon, in your locker by 5 pm.'] },
  { title: 'Market', lines: ['19 million US college students.', '$4.2B a year on food at our first 40 campuses.'] },
  { title: 'Traction', lines: ['1,200 orders a week across 3 campuses.', '38% month-over-month growth since August.'] },
  { title: 'Unit economics', lines: ['CAC of $14, lifetime value of $96.', 'Payback in 2 months, 31% gross margin.'] },
  // No second per-meal price here: the assistant rightly asks which of two "a meal" prices is true.
  { title: 'Competition', lines: ['Delivery apps: twice our price and a 40-minute wait.', 'Dining halls: closed when students study.'] },
  { title: 'Team', lines: ['Maya Chen, CEO: ran campus dining operations for 2 years.', 'Leo Ortiz, CTO: built our locker app.'] },
  { title: 'The ask', lines: ['Raising $500K pre-seed for 18 months of runway.', 'Ten campuses by next fall.'] },
]

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pdf = await PDFDocument.create()
  pdf.setTitle('Campus Crate · demo day pitch (Subtext sample)')
  pdf.setCreator('Subtext fixtures')
  // Fixed dates, so regenerating gives the same bytes.
  pdf.setCreationDate(new Date('2026-12-09T00:00:00Z'))
  pdf.setModificationDate(new Date('2026-12-09T00:00:00Z'))
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  DEMO_DAY_SLIDES.forEach((s, i) => {
    const page = pdf.addPage([960, 540]) // 16:9: read as slides
    page.drawRectangle({ x: 0, y: 0, width: 960, height: 540, color: rgb(0.98, 0.97, 0.95) })
    page.drawRectangle({ x: 0, y: 0, width: 18, height: 540, color: rgb(0.93, 0.45, 0.2) })
    page.drawText(s.title, { x: 64, y: 430, size: i === 0 ? 56 : 42, font: bold, color: rgb(0.12, 0.12, 0.14) })
    s.lines.forEach((line, j) => page.drawText(line, { x: 64, y: 340 - j * 46, size: 26, font: regular, color: rgb(0.22, 0.22, 0.24) }))
  })
  const out = fileURLToPath(new URL('../../public/fixtures/demo-day-pitch.pdf', import.meta.url))
  writeFileSync(out, await pdf.save())
  console.log(`wrote ${out}`)
}
