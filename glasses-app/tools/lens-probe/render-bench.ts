// G10 render scheduler, measured in the simulator through the real Lens and
// SDK path, at simulator speed and with an 83 ms per-write delay that mimics
// hardware BLE (community measurement of textContainerUpgrade).
//   npm run lens:bench
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { connectProbe } from './probe-server'

const OUT = fileURLToPath(new URL('../../../evidence/g10/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const probe = await connectProbe({ timeoutMs: 20000 })
await probe.eval('lens', 'page')

type Burst = { final: string; writes: number; ms: number }
type Lat = { cueOnly: number[]; fullFrameCueVisible: number[]; fullFrameAllDone: number[]; stats: Record<string, unknown> }
const r1 = (n: number) => Math.round(n * 10) / 10
const summarize = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return { n: s.length, p50: r1(s[Math.floor(s.length / 2)]), p95: r1(s[Math.floor(s.length * 0.95)]), max: r1(s.at(-1)!) }
}

const report: string[] = [
  `# G10 render scheduler: simulator measurements (${new Date().toISOString()})`,
  '',
  'Real Lens → RenderScheduler → SDK → simulator path. "Hardware-speed" adds 83 ms',
  'before every write (community-measured textContainerUpgrade cost over BLE);',
  'the simulator itself answers a write in ~1–4 ms. Real-glasses numbers still',
  'need measuring (G20).',
  '',
]
let allFinal = true

for (const [delay, title] of [
  [0, 'Simulator speed'],
  [83, 'Hardware-speed (83 ms per write)'],
] as const) {
  await probe.eval('probe', 'writeDelay', delay)
  report.push(`## ${title}`, '', '| Burst | Final cue on lens | Writes | Time to current |', '|---|---|---|---|')
  for (const [n, spacing, label] of [
    [20, 5, '20 updates, 5 ms apart (100 ms)'],
    [20, 0, '20 updates in the same tick'],
    [50, 2, '50 updates, 2 ms apart'],
  ] as const) {
    const r = (await probe.eval('lens', 'burst', n, spacing)).ok as Burst
    const final = r.final === `Update ${n} of ${n}`
    allFinal &&= final
    report.push(`| ${label} | ${r.final}${final ? '' : ' **(wrong)**'} | ${r.writes} | ${r.ms} ms |`)
    console.log(`[bench] ${title} · ${label}: "${r.final}", ${r.writes} writes, ${r.ms} ms`)
  }
  const lat = (await probe.eval('lens', 'latency', 15)).ok as Lat
  const cueOnly = summarize(lat.cueOnly)
  const cueVisible = summarize(lat.fullFrameCueVisible)
  const allDone = summarize(lat.fullFrameAllDone)
  report.push(
    '',
    '| Change (15 rounds) | p50 | p95 | max |',
    '|---|---|---|---|',
    `| Only the cue changes (1 write) | ${cueOnly.p50} ms | ${cueOnly.p95} ms | ${cueOnly.max} ms |`,
    `| Whole frame changes: cue visible (written first) | ${cueVisible.p50} ms | ${cueVisible.p95} ms | ${cueVisible.max} ms |`,
    `| Whole frame changes: all 4 slots done | ${allDone.p50} ms | ${allDone.p95} ms | ${allDone.max} ms |`,
    '',
  )
  console.log(`[bench] ${title} · cue-only`, cueOnly, '· frame cue visible', cueVisible, '· frame done', allDone)
}
await probe.eval('probe', 'writeDelay', 0)
writeFileSync(`${OUT}burst-final.png`, await probe.screenshotPng(150))
report.push(`All bursts ended on the last update: ${allFinal ? 'yes' : '**NO**'}`, '')
writeFileSync(`${OUT}report.md`, report.join('\n'))
console.log(`[bench] wrote ${OUT}report.md`)
await probe.close()
process.exit(allFinal ? 0 : 1)
