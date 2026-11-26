// Renders each lens fixture through the real Lens path in the simulator,
// saves the frame, and checks every slot on the actual pixels:
//   - ink stays inside its own container (nothing wrapped or clipped)
//   - one line only (ink height < line pitch)
//   - predicted width >= real ink width (the fit is a safe upper bound)
//   npm run lens:shots [-- <evidence-subdir>]
//   npm run lens:shots -- g19 glance   (G19 readability frames → readability/frames/ + evidence/g19)
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SLOTS, SLOT_ORDER } from '../../src/lens/layout'
import { LENS_FIXTURES } from '../../src/lens/fixtures'
import { GLANCE_FRAMES } from '../../src/lens/glance'
import type { LensView } from '../../src/lens/view'
import { LINE_HEIGHT } from '../../src/lens/text'
import { connectProbe } from './probe-server'
import { litBox } from './png'

const sub = process.argv[2] ?? 'g8'
const OUT = fileURLToPath(new URL(`../../../evidence/${sub}/`, import.meta.url))
mkdirSync(OUT, { recursive: true })
const glance = process.argv[3] === 'glance'
const FIXTURES: Record<string, LensView> = glance ? Object.fromEntries(GLANCE_FRAMES.map(g => [g.id, g.view])) : LENS_FIXTURES
// The readability page serves its frames from glasses-app/readability/frames/.
const FRAMES = glance ? fileURLToPath(new URL('../../readability/frames/', import.meta.url)) : null
if (FRAMES) mkdirSync(FRAMES, { recursive: true })

const probe = await connectProbe({ timeoutMs: 20000 })
await probe.eval('lens', 'page')

const lines: string[] = [`# Lens fixtures (${new Date().toISOString()})`, '', '| Fixture | Slot | Text on lens | Predicted px | Ink px | Steps | Check |', '|---|---|---|---|---|---|---|']
let failures = 0

for (const [name, view] of Object.entries(FIXTURES)) {
  const res = await probe.eval('lens', 'view', view)
  const frame = res.ok as Record<string, { text: string; width: number; steps: string[] }>
  const img = await probe.screenshot(250)
  const png = await probe.screenshotPng(0)
  writeFileSync(`${OUT}${name}.png`, png)
  if (FRAMES) writeFileSync(`${FRAMES}${name}.png`, png)

  for (const slot of SLOT_ORDER) {
    const s = SLOTS[slot]
    const f = frame[slot]
    if (!f || f.text.trim() === '') continue
    const inside = litBox(img, s.y, s.y + s.height, 0, 576)
    const inkWidth = inside ? inside.maxX - s.x + 1 : 0
    const problems: string[] = []
    if (!inside) problems.push('no ink')
    if (inside && inside.maxY - inside.minY >= LINE_HEIGHT) problems.push('two lines')
    if (inside && inside.maxX >= s.x + s.width) problems.push('past right edge')
    if (inside && inside.minX < s.x) problems.push('left of container')
    if (inkWidth > f.width + 1) problems.push(`ink ${inkWidth} > predicted ${f.width}`)
    if (problems.length) failures += 1
    lines.push(`| ${name} | ${slot} | ${f.text.replaceAll('|', '\\|')} | ${f.width} | ${inkWidth} | ${f.steps.join(', ') || '—'} | ${problems.length ? `**${problems.join('; ')}**` : 'ok'} |`)
  }
  // Any ink in rows that belong to no slot means something overflowed.
  for (let y = 0; y < 288; y++) {
    if (SLOT_ORDER.some(n => y >= SLOTS[n].y && y < SLOTS[n].y + SLOTS[n].height)) continue
    if (litBox(img, y, y + 1)) {
      failures += 1
      lines.push(`| ${name} | — | stray ink at row ${y} (outside every slot) | | | | **fail** |`)
      break
    }
  }
  console.log(`[shots] ${name}`)
}

lines.push('', failures ? `**${failures} slot checks failed.**` : 'All slot checks passed.')
writeFileSync(`${OUT}fixtures.md`, lines.join('\n') + '\n')
console.log(lines.slice(4).join('\n'))
console.log(failures ? `\n${failures} FAILED` : '\nall slot checks passed')
await probe.close()
process.exit(failures ? 1 : 0)
