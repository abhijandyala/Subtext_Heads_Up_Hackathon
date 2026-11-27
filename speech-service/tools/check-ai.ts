// npm run check-ai: two small real calls against your key (one extraction, one live match).
// Prints what came back, what the code checks rejected, and how long each call took.
import { readFileSync } from 'node:fs'
import { aiProvider, describeProvider } from '../src/ai/provider'
import type { SourceUpsert } from '../src/contract'
import { extractSourceModel } from '../src/prep/extract-model'
import { modelSemanticMatcher } from '../src/live/semantic'
import { TalkStore, type PrepMessage } from '../src/prep/talk-store'
import { allPoints, usableDetails } from '../src/prep/model'

const provider = aiProvider()
if (provider === 'off') {
  console.error('No AI key found. Create speech-service/.env from .env.example and set OPENAI_API_KEY.')
  process.exit(1)
}
console.log(`provider: ${describeProvider()}`)

if (provider === 'openai') {
  const { default: OpenAI } = await import('openai')
  const { openaiModel } = await import('../src/ai/openai')
  const client = new OpenAI()
  for (const purpose of ['prep', 'live'] as const) {
    const model = openaiModel(purpose)
    try {
      await client.models.retrieve(model)
      console.log(`model ${model} (${purpose}): available`)
    } catch (err) {
      console.error(`model ${model} (${purpose}): NOT available to this key (${String(err).slice(0, 120)}). Set OPENAI_MODEL_${purpose.toUpperCase()} in .env.`)
      process.exit(1)
    }
  }
}

const fixture = JSON.parse(readFileSync(new URL('../fixtures/demo-talk.json', import.meta.url), 'utf8')) as { messages: PrepMessage[] }
const deck = fixture.messages[1] as SourceUpsert

console.log('\n1) extraction of the demo deck')
const points = await extractSourceModel(deck, l => console.log(`   ${l}`))
if (!points) process.exit(1)
for (const p of points) console.log(`   ${p.unit_ref.padEnd(8)} ${p.label.padEnd(28)} ${p.details.map(d => d.text).join(' · ')}`)

console.log('\n2) live paraphrase match')
const store = new TalkStore('talk-demo')
for (const m of fixture.messages) store.apply(m)
const all = allPoints(store.prepared)
const matcher = modelSemanticMatcher(l => console.log(`   ${l}`))
const text = 'Someone paid us two days in.'
const res = await matcher({
  utterance: { id: 'u-1', text, final: true, start_ms: 0, end_ms: 1500, speaker: 'wearer', turn_id: 1, question: false, answer_window: false },
  context: [],
  points: all,
  openQuestions: [],
})
if (!res) process.exit(1)
const name = (id: string) => all.find(p => p.point_id === id)?.label ?? `UNKNOWN ${id} (would be ignored)`
const detail = (id: string) => {
  for (const p of all) for (const d of usableDetails(p)) if (d.detail_id === id) return `${p.label} · ${d.text}`
  return `UNKNOWN ${id} (would be ignored)`
}
console.log(`   "${text}"`)
console.log(`   points:  ${res.covered_point_ids.map(name).join(', ') || '(none)'}`)
console.log(`   details: ${res.covered_detail_ids.map(detail).join(', ') || '(none)'}`)
