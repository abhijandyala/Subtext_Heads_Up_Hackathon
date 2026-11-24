// Renders a sheet of risky characters so a human can see what the lens font
// actually draws (dropped, replaced by a box, or real). npm run lens:sheet
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { connectProbe } from './probe-server'

const OUT = fileURLToPath(new URL('../../../evidence/g7/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const p = await connectProbe({ timeoutMs: 20000 })
await p.page([{ name: 't', x: 0, y: 0, width: 576, height: 288, padding: 4, capture: true, initialText: ' ' }])
await p.set({
  t: [
    'ASCII: A z 0 9 $ % / | · .',
    'Arrows: → ← ↑ ↓ › ‹ « »',
    'Marks: ✓ ✗ ● ○ ■ □ ▲ ▼ •',
    'Typog: … – — ‘ ’ “ ” € £ ° ×',
    'Math: ≈ ≤ ≥ √ ∞ ™ © ® ½',
    'Latin: é ñ ü ç ß Ø å ¿ ¡',
    'Box: | |  A→B  A…B  A•B',
  ].join('\n'),
})
writeFileSync(`${OUT}glyph-sheet.png`, await p.screenshotPng(300))
console.log(`wrote ${OUT}glyph-sheet.png`)
await p.close()
process.exit(0)
