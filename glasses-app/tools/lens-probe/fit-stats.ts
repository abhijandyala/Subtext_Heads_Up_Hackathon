// How often does fitLine need each step, and how often does it hit the last resort?
import { fitLine } from '../../src/lens/fit'
let seed = 7
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
const WORDS = 'customers pilot pricing clinic launch revenue signed renewed quarter market team product demo judges panel rollout contract year growth churn'.split(' ')
const FILL = ['the', 'a', 'very', 'just', 'really', 'our', 'with', 'from', 'after', 'before', 'and']
const PROT = ['48 hours', '$30/month', 'not', 'never', 'up to 30', '13%', "didn't", 'paid 13 customers', '2.5M', 'zero']
const counts: Record<string, number> = {}
let lost = 0
const WIDTH = process.argv[2] ? Number(process.argv[2]) : undefined
const N = 10000
for (let n = 0; n < N; n++) {
  const parts = Array.from({ length: 4 + Math.floor(rand() * 16) }, () => (rand() < 0.15 ? pick(PROT) : rand() < 0.5 ? pick(FILL) : pick(WORDS)))
  const text = rand() < 0.4 ? `${pick(WORDS)} ${pick(WORDS)} · ${parts.join(' ')}` : parts.join(' ')
  const r = fitLine(text, WIDTH ?? 140 + Math.floor(rand() * 420), pick(['cue', 'note', 'status'] as const))
  for (const s of new Set(r.steps.map(s => s.split(':')[0]))) counts[s] = (counts[s] ?? 0) + 1
  if (r.lostProtected) lost++
}
console.log(`${N} random lines (${WIDTH ?? "140–560"} px):`, counts, `lostProtected=${lost} (${((lost / N) * 100).toFixed(2)}%)`)
