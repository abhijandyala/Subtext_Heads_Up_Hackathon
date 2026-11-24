// G9 pair table: how much each adjacent pair of common characters deviates
// from the sum of their measured advances.
//
// Advances in glyphs.json were measured between bars, so adv'(c) includes the
// kerning of c against "|". For a pair measured as W(|xy|) − W(||):
//   delta(x,y) = k(x,y) − k(x,|) − k(|,y)
// and then  Σ adv'(c) + Σ delta(pair)  =  true width + k(last,|) + k(|,first),
// i.e. exact except for the two line ends (≤ ±2 px). measureText uses this.
//   npm run lens:pairs-audit      (~4 pairs per screenshot)
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TextSlotSpec } from '../../src/bridge/types'
import { connectProbe } from './probe-server'
import { litBox } from './png'

const GLYPHS = fileURLToPath(new URL('../../src/lens/glyphs.json', import.meta.url))
const data = JSON.parse(readFileSync(GLYPHS, 'utf8'))
const adv: Record<string, number> = data.advances

const SET = [
  ...'abcdefghijklmnopqrstuvwxyz',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ...'0123456789',
  ...' .,\'·-$%/:',
]
const pairs: string[] = []
for (const a of SET) for (const b of SET) if (!(a === ' ' && b === ' ')) pairs.push(a + b)

const probe = await connectProbe({ timeoutMs: 20000 })
const BANDS = [0, 72, 144, 216]
const slots: TextSlotSpec[] = BANDS.map((y, i) => ({ name: `b${i}`, x: 0, y, width: 576, height: 40, padding: 0, capture: i === 3, initialText: ' ' }))
await probe.page(slots)

await probe.set({ b0: '||', b1: '||', b2: '||', b3: '||' })
const base = await probe.screenshot(150)
const baseRight = BANDS.map(y => litBox(base, y, y + 40)!.maxX)

const table: Record<string, number> = {}
const started = Date.now()
for (let i = 0; i < pairs.length; i += 4) {
  const chunk = pairs.slice(i, i + 4)
  const texts: Record<string, string> = {}
  BANDS.forEach((_, j) => (texts[`b${j}`] = chunk[j] ? `|${chunk[j]}|` : '||'))
  await probe.set(texts)
  const img = await probe.screenshot(90)
  chunk.forEach((p, j) => {
    const measured = litBox(img, BANDS[j], BANDS[j] + 40)!.maxX - baseRight[j]
    const delta = Math.round(measured - (adv[p[0]] + adv[p[1]]))
    if (delta !== 0) table[p] = delta
  })
  if (i % 400 === 0) {
    const done = i / pairs.length
    const eta = done > 0 ? Math.round(((Date.now() - started) / done) * (1 - done) / 1000) : 0
    console.log(`[pairs] ${i}/${pairs.length} (eta ${eta}s)`)
  }
}

const values = Object.values(table)
const hist: Record<number, number> = {}
for (const v of values) hist[v] = (hist[v] ?? 0) + 1
data.pairs = table
data.pairsMeasuredAt = new Date().toISOString()
data.pairsCharset = SET.join('')
writeFileSync(GLYPHS, JSON.stringify(data, null, 2) + '\n')
console.log(`[pairs] ${pairs.length} pairs measured in ${Math.round((Date.now() - started) / 1000)}s; ${values.length} non-zero; histogram`, hist)
await probe.close()
process.exit(0)
