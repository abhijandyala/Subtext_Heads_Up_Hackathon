// G9 check on real pixels: every fitted line must render on ONE line inside
// a 552 px slot. Each string is fitted, then drawn in a container that is two
// lines tall, so a wrap would show up as a second line instead of being
// clipped away. npm run lens:fit-check
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TextSlotSpec } from '../../src/bridge/types'
import { fitLine, type FitKind } from '../../src/lens/fit'
import { LINE_HEIGHT } from '../../src/lens/text'
import { connectProbe } from './probe-server'
import { litBox } from './png'

const OUT = fileURLToPath(new URL('../../../evidence/g9/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const W = 552
const X = 12

const corpus: Array<[FitKind, string]> = [
  ['cue', 'First customer · 48 hours'],
  ['cue', 'Recurring revenue from the first customer is $30 per month, billed every month'],
  ['cue', 'It did not take 48 hours to sign our very first paying customer after the launch week'],
  ['cue', 'Paying customers this month · 13, up from 4 in the previous quarter after the clinic pilot'],
  ['cue', 'Pilot capacity this quarter · up to 30 clinics across the whole northern region and two hospitals'],
  ['cue', 'Margin · no figure in the uploaded materials or the speaker notes for this section'],
  ['cue', 'How it works · one worked example with a real clinic schedule and the nurse handoff'],
  ['cue', 'The ask · two introductions to hospital procurement leads and a follow-up meeting next week'],
  ['status', '20 s left · move to the ask and the two introductions before the judges start questions'],
  ['status', "You're next · customer results and the renewal story from the Riverside Clinic pilot"],
  ['note', 'Adhvik · Mention the pilot with Riverside Clinic before you get to pricing, they renewed'],
  ['note', 'Alexandria-Catherine · Please remember to thank the organisers and the two judges from the panel'],
  ['note', 'Adhvik · Talk about pricing and the clinic rollout first but please do not mention the Riverside pilot yet'],
  ['label', 'SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY AFTERNOON AFTER THE REHEARSAL'],
  ['label', 'SPEAKER NOTES · SLIDE 12 · CUSTOMER PROOF AND THE RENEWAL NUMBERS'],
  // Adversarial: pairs that render 1 px wider than their advances (G7).
  ['cue', 'us as st us as st us as st us as st us as st us as st us as st us as st us as st us as st us as st'],
  ['cue', 'ustastus ustastus ustastus ustastus ustastus ustastus ustastus ustastus ustastus ustastus'],
  ['cue', 'Customers trust us · assist us · last costs · just us · vast tasks · past mists · rust busts'],
  ['cue', 'WWWWW MMMMM WWWWW MMMMM WWWWW MMMMM WWWWW MMMMM WWWWW MMMMM WWWWW MMMMM'],
  ['cue', 'iiiii lllll iiiii lllll iiiii lllll iiiii lllll iiiii lllll iiiii lllll iiiii lllll iiiii lllll iiiii lllll iiiii'],
  ['cue', '0123456789 · 9876543210 · $1,234,567.89 · 48% · 1.5M · 2026-11-29 · 14:59 · 3/4 · 99.9%'],
  ['cue', 'AVATAR Type WAVE Yo · AV VA AT TA Ty Yo WA LT · Wolf Yacht Avenue Travel Today Yesterday'],
  ['note', 'Zoë · Ça va? Über-crème brûlée façade naïve résumé déjà vu jalapeño piñata smörgåsbord'],
]
// Random dense sentences, fixed seed.
let seed = 3
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
const WORDS = 'customers pilot pricing clinic launch revenue signed renewed quarter market team product demo judges panel rollout contract'.split(' ')
const PROT = ['48 hours', '$30/month', 'not', 'up to 30', '13%', "didn't", 'paid 13 customers']
for (let i = 0; i < 28; i++) {
  const parts = Array.from({ length: 10 + Math.floor(rand() * 12) }, () => (rand() < 0.15 ? pick(PROT) : pick(WORDS)))
  const kind = pick(['cue', 'note', 'status'] as const)
  // Notes look like real ones: "Sender · body".
  const lead = kind === 'note' ? `${pick(['Adhvik', 'Maya', 'Alexandria-Catherine', 'Jo'])} · ` : i % 2 ? `${pick(WORDS)} · ` : ''
  corpus.push([kind, lead + parts.join(' ')])
}

const probe = await connectProbe({ timeoutMs: 20000 })
const BANDS = [0, 72, 144, 216]
const slots: TextSlotSpec[] = BANDS.map((y, i) => ({ name: `b${i}`, x: X, y, width: W, height: 2 * LINE_HEIGHT + 4, padding: 0, capture: i === 3, initialText: ' ' }))
await probe.page(slots)

const rows: string[] = ['| # | Kind | Fitted text | Predicted px | Ink px | Lines | Check |', '|---|---|---|---|---|---|---|']
let failures = 0
let maxOver = -Infinity
for (let i = 0; i < corpus.length; i += 4) {
  const chunk = corpus.slice(i, i + 4)
  const fitted = chunk.map(([kind, text]) => fitLine(text, W, kind, kind === 'note' ? { keepPrefix: text.split(' · ')[0] + ' · ' } : {}))
  const texts: Record<string, string> = {}
  BANDS.forEach((_, j) => (texts[`b${j}`] = fitted[j]?.text ?? ' '))
  await probe.set(texts)
  const img = await probe.screenshot(200)
  if (i === 0 || i === 16) writeFileSync(`${OUT}fit-check-${i / 4 + 1}.png`, await probe.screenshotPng(0))
  fitted.forEach((f, j) => {
    const box = litBox(img, BANDS[j], BANDS[j] + 2 * LINE_HEIGHT + 4)
    const lines = box && box.maxY - box.minY >= LINE_HEIGHT ? 2 : 1
    const ink = box ? box.maxX - X + 1 : 0
    maxOver = Math.max(maxOver, ink - f.width)
    const ok = lines === 1 && ink <= W
    if (!ok) failures++
    rows.push(`| ${i + j + 1} | ${chunk[j][0]} | ${f.text.replaceAll('|', '\\|')} | ${f.width} | ${ink} | ${lines} | ${ok ? 'ok' : '**FAIL**'}${f.lostProtected ? ' (lossy)' : ''} |`)
  })
}
const summary = `${corpus.length} fitted lines rendered at ${W} px: ${failures ? `**${failures} wrapped or overflowed**` : 'all on one line, none past the edge'}; worst ink−predicted = ${maxOver} px.`
writeFileSync(`${OUT}fit-check.md`, `# G9 fit check (${new Date().toISOString()})\n\n${summary}\n\n${rows.join('\n')}\n`)
console.log(rows.join('\n'))
console.log(`\n${summary}`)
await probe.close()
process.exit(failures ? 1 : 0)
