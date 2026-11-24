// G7 glyph and width audit, run against the simulator showing probe.html:
//   npx evenhub-simulator 'http://localhost:5173/probe.html' --automation-port 9898
//   npm run lens:glyphs
// Writes src/lens/glyphs.json (used by the app to measure text) and
// ../evidence/g7/report.md + PNGs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TextSlotSpec } from '../../src/bridge/types'
import { connectProbe } from './probe-server'
import { litBox, type Image } from './png'

const OUT_JSON = fileURLToPath(new URL('../../src/lens/glyphs.json', import.meta.url))
const EVIDENCE = fileURLToPath(new URL('../../../evidence/g7/', import.meta.url))
mkdirSync(EVIDENCE, { recursive: true })

const probe = await connectProbe()
const report: string[] = ['# G7 glyph and width audit', '', `Run: ${new Date().toISOString()} · simulator lens screenshots (LVGL framebuffer)`, '']

// ---- 1. four measurement bands -------------------------------------------------
const BAND_H = 40
const BANDS = [0, 72, 144, 216]
const bandSlots: TextSlotSpec[] = BANDS.map((y, i) => ({
  name: `b${i}`,
  x: 0,
  y,
  width: 576,
  height: BAND_H,
  padding: 0,
  capture: i === 3,
  initialText: ' ',
}))
await probe.page(bandSlots)

const rightEdge = (img: Image, band: number) => litBox(img, BANDS[band], BANDS[band] + BAND_H)?.maxX ?? -1

// Advance width of each char: right edge of |c×16| minus |c×8|, divided by 8.
const CHARS = [
  ...Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)),
  ...Array.from({ length: 0x100 - 0xa0 }, (_, i) => String.fromCharCode(0xa0 + i)),
  ...'…–—‘’“”•€→←↑↓✓✗●○■□▲▼›‹′″≈≤≥™√∞'.split(''),
]
const glyphs: Record<string, number> = {}
const missing: string[] = []
/** Has an advance but draws nothing (e.g. ✓ in the simulator font). */
const blank: string[] = []
const WHITESPACE = new Set([' ', ' ', '­'])

// Bar advance first: "|"×8 vs "|"×16 (a bar does not kern with itself).
await probe.set({ b0: '|'.repeat(8), b1: '|'.repeat(16), b2: '||', b3: ' ' })
const calib = await probe.screenshot(150)
const BAR = (rightEdge(calib, 1) - rightEdge(calib, 0)) / 8
// Ink of two bars alone, to tell "draws something" from "blank".
const barInk = litBox(calib, BANDS[2], BANDS[2] + BAND_H)!.count
console.log(`[g7] bar advance ${BAR}px`)

// Each char is measured between bars ("|c|c|c…"), not as "cccc": a repeated
// char would fold its own kerning pair (e.g. "ee") into the advance.
const run = (c: string, n: number) => `|${`${c}|`.repeat(n)}`

for (let i = 0; i < CHARS.length; i += 2) {
  const pair = CHARS.slice(i, i + 2)
  const texts: Record<string, string> = {}
  pair.forEach((c, j) => {
    texts[`b${j * 2}`] = run(c, 8)
    texts[`b${j * 2 + 1}`] = run(c, 16)
  })
  if (pair.length === 1) {
    texts.b2 = ' '
    texts.b3 = ' '
  }
  await probe.set(texts)
  const img = await probe.screenshot(150)
  pair.forEach((c, j) => {
    const r8 = rightEdge(img, j * 2)
    const r16 = rightEdge(img, j * 2 + 1)
    const adv = Math.round(((r16 - r8) / 8 - BAR) * 100) / 100
    // 9 bars in the ×8 run; ink beyond them belongs to the char.
    const ink = (litBox(img, BANDS[j * 2], BANDS[j * 2] + BAND_H)?.count ?? 0) - (barInk / 2) * 9
    if (adv < 0.5) missing.push(c)
    else {
      glyphs[c] = adv
      if (ink <= 0 && !WHITESPACE.has(c)) blank.push(c)
    }
  })
}
glyphs['|'] = BAR
console.log(
  `[g7] measured ${CHARS.length} chars: ${Object.keys(glyphs).length - blank.length} draw, ${blank.length} blank-with-width (${blank.join('')}), ${missing.length} zero-width`,
)

// ---- 2. line height --------------------------------------------------------------
await probe.page([{ name: 'tall', x: 0, y: 0, width: 576, height: 288, padding: 0, capture: true, initialText: ' ' }])
await probe.set({ tall: 'H\nH\nH\nH\nH\nH' })
let img = await probe.screenshot(200)
writeFileSync(`${EVIDENCE}line-height.png`, await probe.screenshotPng(0))
const rowTops: number[] = []
for (let y = 0; y < img.height; y++) {
  const hasInk = litBox(img, y, y + 1) !== null
  const above = y > 0 && litBox(img, y - 1, y) !== null
  if (hasInk && !above) rowTops.push(y)
}
const pitches = rowTops.slice(1).map((t, i) => t - rowTops[i])
const lineHeight = pitches.length ? Math.round(pitches.reduce((a, b) => a + b, 0) / pitches.length) : 0
const capBox = litBox(img, rowTops[0] ?? 0, (rowTops[0] ?? 0) + lineHeight - 1)
console.log(`[g7] line pitch ${lineHeight}px (rows at ${rowTops.join(', ')}); first-line ink y ${capBox?.minY}-${capBox?.maxY}`)

// ---- 3. brightness levels -----------------------------------------------------------
await probe.page(bandSlots)
const brightnessAlpha: Record<number, number> = {}
for (const levels of [[0, 1, 2, 3], [4, 4, 4, 4]]) {
  const texts: Record<string, string> = {}
  const brightness: Record<string, 0 | 1 | 2 | 3 | 4> = {}
  levels.forEach((lv, j) => {
    texts[`b${j}`] = `MMMM level ${lv}`
    brightness[`b${j}`] = lv as 0 | 1 | 2 | 3 | 4
  })
  await probe.set(texts, brightness)
  img = await probe.screenshot(200)
  if (levels[0] === 0) writeFileSync(`${EVIDENCE}brightness-0-3.png`, await probe.screenshotPng(0))
  levels.forEach((lv, j) => {
    const box = litBox(img, BANDS[j], BANDS[j] + BAND_H)
    brightnessAlpha[lv] = box ? Math.round(box.meanAlpha) : 0
  })
}
console.log('[g7] mean alpha by brightness level', brightnessAlpha)

// ---- 4. usable width: when does a single word wrap? ----------------------------------
// Tall slot so a wrapped second line becomes visible. Narrow glyph for resolution.
void calib
async function maxSingleLine(char: string, padding: number) {
  await probe.page([{ name: 'w', x: 0, y: 0, width: 576, height: 120, padding, capture: true, initialText: ' ' }])
  let lo = 1
  let hi = 400
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    await probe.set({ w: char.repeat(mid) })
    const shot = await probe.screenshot(120)
    const box = litBox(shot, 0, 120)
    const oneLine = box !== null && box.maxY - box.minY < lineHeight
    if (oneLine) lo = mid
    else hi = mid - 1
  }
  await probe.set({ w: char.repeat(lo) })
  const box = litBox(await probe.screenshot(120), 0, 120)
  return { n: lo, advanceSum: Math.round(lo * glyphs[char] * 10) / 10, inkRight: box?.maxX ?? -1, inkLeft: box?.minX ?? -1 }
}
const wrap0 = await maxSingleLine('|', 0)
const wrap8 = await maxSingleLine('|', 8)
console.log('[g7] single-line capacity', { padding0: wrap0, padding8: wrap8 })

// Word wrap: does a long sentence break at spaces?
await probe.page([{ name: 'w', x: 0, y: 0, width: 300, height: 120, padding: 0, capture: true, initialText: ' ' }])
await probe.set({ w: 'alpha beta gamma delta epsilon zeta eta theta' })
writeFileSync(`${EVIDENCE}word-wrap-300px.png`, await probe.screenshotPng(200))

// ---- 5. overflow: is a too-long line clipped to its container, or drawn outside? ----------
await probe.page([
  { name: 'one', x: 0, y: 100, width: 300, height: 30, padding: 0, initialText: ' ' },
  { name: 'cap', x: 0, y: 250, width: 576, height: 30, padding: 0, capture: true, initialText: ' ' },
])
await probe.set({ one: 'alpha beta gamma delta epsilon zeta eta theta iota kappa' })
img = await probe.screenshot(200)
writeFileSync(`${EVIDENCE}overflow-non-capture.png`, await probe.screenshotPng(0))
const inside = litBox(img, 100, 130)
const below = litBox(img, 130, 250)
console.log('[g7] non-capture overflow', { inside, drawnBelowContainer: below })

await probe.set({ one: ' ', cap: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau' })
img = await probe.screenshot(400)
writeFileSync(`${EVIDENCE}overflow-capture.png`, await probe.screenshotPng(0))
const capInside = litBox(img, 250, 280)
const capOutside = litBox(img, 0, 250)
console.log('[g7] capture overflow', { inside: capInside, drawnOutside: capOutside })

// ---- 6. kerning check: does a real string's width equal the sum of advances? -----------
await probe.page(bandSlots)
const SAMPLES = [
  'First customer · 48 hours',
  'Recurring revenue · $30/month',
  'Adhvik · Mention the pilot',
  '20 s left · move to ask',
  'DECK · SLIDE 4',
  'Margin · no figure in materials',
  'AVATAR Type WAVE Yo',
  "You're next · customer results",
]
const kerning: Array<{ text: string; predicted: number; measured: number }> = []
for (let i = 0; i < SAMPLES.length; i += 2) {
  const pair = SAMPLES.slice(i, i + 2)
  const texts: Record<string, string> = {}
  pair.forEach((s, j) => {
    texts[`b${j * 2}`] = '||'
    texts[`b${j * 2 + 1}`] = `|${s}|`
  })
  await probe.set(texts)
  img = await probe.screenshot(150)
  pair.forEach((s, j) => {
    const measured = rightEdge(img, j * 2 + 1) - rightEdge(img, j * 2)
    const predicted = Math.round([...s].reduce((sum, c) => sum + (glyphs[c] ?? 0), 0) * 10) / 10
    kerning.push({ text: s, predicted, measured })
  })
}
console.log('[g7] width check', kerning)

// ---- write results -----------------------------------------------------------------
const json = {
  source: 'evenhub-simulator 0.9.5 lens screenshots (LVGL v8; firmware uses v9: re-verify on hardware)',
  measuredAt: new Date().toISOString(),
  lineHeight,
  inkTop: capBox ? capBox.minY - (rowTops[0] ?? 0) : null,
  brightnessAlpha,
  singleLine: { padding0: wrap0, padding8: wrap8 },
  advances: glyphs,
  missing,
  blank,
}
mkdirSync(fileURLToPath(new URL('../../src/lens/', import.meta.url)), { recursive: true })
writeFileSync(OUT_JSON, JSON.stringify(json, null, 2) + '\n')

const fmt = (c: string) => (c === ' ' ? '␠' : c === ' ' ? 'NBSP' : c === '­' ? 'SHY' : c)
report.push(
  `## Summary`,
  `- ${CHARS.length} characters measured; **${Object.keys(glyphs).length - blank.length} draw ink**, **${blank.length} take space but draw nothing** (${blank.map(fmt).join(' ') || 'none'}), **${missing.length} have zero width**.`,
  `- The simulator font is broader than the hardware font described in community notes, so the app's sanitizer uses a hardware-safe allowlist (ASCII + Latin-1 minus ¨ ¯ ´ µ ¸) rather than this list.`,
  `- Line pitch: **${lineHeight}px** (rows start at ${rowTops.join(', ')}).`,
  `- Brightness → mean alpha in the screenshot: ${Object.entries(brightnessAlpha).map(([k, v]) => `${k}: ${v}`).join(', ')}.`,
  `- One unbroken line fits: padding 0 → ${wrap0.n}× "|" (${wrap0.advanceSum}px of advance, ink ${wrap0.inkLeft}–${wrap0.inkRight}); padding 8 → ${wrap8.n}× "|" (${wrap8.advanceSum}px, ink ${wrap8.inkLeft}–${wrap8.inkRight}).`,
  `- Non-capture overflow: ink inside its 30px container ${inside ? `${inside.minY}-${inside.maxY}` : 'none'}; ink drawn below it: ${below ? `rows ${below.minY}-${below.maxY}` : 'none'}.`,
  `- Capture-container overflow: inside ${capInside ? `${capInside.minY}-${capInside.maxY}` : 'none'}; outside: ${capOutside ? `rows ${capOutside.minY}-${capOutside.maxY}` : 'none'}.`,
  '',
  '## Width check (sum of advances vs measured)',
  '| Text | Predicted px | Measured px | Diff |',
  '|---|---|---|---|',
  ...kerning.map(k => `| ${k.text} | ${k.predicted} | ${k.measured} | ${Math.round((k.measured - k.predicted) * 10) / 10} |`),
  '',
  '## Missing (silently dropped) characters',
  missing.map(c => `\`${fmt(c)}\` U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(' · ') || 'none',
  '',
  '## Advance widths (px)',
  Object.entries(glyphs)
    .map(([c, w]) => `\`${fmt(c)}\` ${w}`)
    .join(' · '),
  '',
)
writeFileSync(`${EVIDENCE}report.md`, report.join('\n'))
console.log(`[g7] wrote ${OUT_JSON} and ${EVIDENCE}report.md`)
await probe.close()
process.exit(0)
