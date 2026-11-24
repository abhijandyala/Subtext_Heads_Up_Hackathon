// Render one string in each of four bands (the last is the capture container)
// and compare its real width (bar-to-bar) with measureText.
//   npm run lens:measure -- "some text"
import type { TextSlotSpec } from '../../src/bridge/types'
import { measureText } from '../../src/lens/text'
import { connectProbe } from './probe-server'
import { litBox } from './png'

const text = process.argv[2] ?? 'First customer · 48 hours'
const probe = await connectProbe({ timeoutMs: 20000 })
const BANDS = [0, 72, 144, 216]
const slots: TextSlotSpec[] = BANDS.map((y, i) => ({ name: `b${i}`, x: 12, y, width: 552, height: 58, padding: 0, capture: i === 3, initialText: ' ' }))
await probe.page(slots)
await probe.set({ b0: '||', b1: '||', b2: '||', b3: '||' })
const base = await probe.screenshot(200)
const baseRight = BANDS.map(y => litBox(base, y, y + 58)!.maxX)
await probe.set({ b0: `|${text}|`, b1: `|${text}|`, b2: `|${text}|`, b3: `|${text}|` })
const img = await probe.screenshot(200)
BANDS.forEach((y, j) => {
  const box = litBox(img, y, y + 58)!
  console.log(`band ${j}${j === 3 ? ' (capture)' : ''}: rendered ${box.maxX - baseRight[j]} px, lines ${box.maxY - box.minY >= 27 ? 2 : 1}; measureText ${measureText(text)} px`)
})
await probe.close()
process.exit(0)
