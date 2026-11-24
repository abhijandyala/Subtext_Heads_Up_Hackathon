// Measures the rendered width of adjacent character pairs against the sum of
// their single advances, to find kerning (or other non-additive spacing).
//   npm run lens:pairs -- "text one" "text two"
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TextSlotSpec } from '../../src/bridge/types'
import { connectProbe } from './probe-server'
import { litBox } from './png'

const glyphs = JSON.parse(readFileSync(fileURLToPath(new URL('../../src/lens/glyphs.json', import.meta.url)), 'utf8'))
const adv: Record<string, number> = glyphs.advances

const texts = process.argv.slice(2)
const pairs = [...new Set(texts.flatMap(t => [...t].slice(1).map((c, i) => [...t][i] + c)))]

const probe = await connectProbe()
const BANDS = [0, 72, 144, 216]
const slots: TextSlotSpec[] = BANDS.map((y, i) => ({ name: `b${i}`, x: 0, y, width: 576, height: 40, padding: 0, capture: i === 3, initialText: ' ' }))
await probe.page(slots)

const results: Array<{ pair: string; expected: number; measured: number; diff: number }> = []
for (let i = 0; i < pairs.length; i += 3) {
  const chunk = pairs.slice(i, i + 3)
  const set: Record<string, string> = { b0: '||' }
  chunk.forEach((p, j) => (set[`b${j + 1}`] = `|${p}|`))
  for (let j = chunk.length; j < 3; j++) set[`b${j + 1}`] = ' '
  await probe.set(set)
  const img = await probe.screenshot(130)
  const base = litBox(img, 0, 40)!.maxX
  chunk.forEach((p, j) => {
    const measured = litBox(img, BANDS[j + 1], BANDS[j + 1] + 40)!.maxX - base
    const expected = (adv[p[0]] ?? 0) + (adv[p[1]] ?? 0)
    results.push({ pair: p, expected, measured, diff: Math.round((measured - expected) * 100) / 100 })
  })
}
const off = results.filter(r => Math.abs(r.diff) >= 0.5)
console.log(`${results.length} pairs measured, ${off.length} non-additive:`)
for (const r of off) console.log(`  "${r.pair}"  expected ${r.expected}  measured ${r.measured}  diff ${r.diff}`)
await probe.close()
process.exit(0)
