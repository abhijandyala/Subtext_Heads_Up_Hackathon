// Model semantic matching (OpenAI or Claude) for paraphrase ("someone paid us two days in").
// Runs after each final utterance, off the critical path. Its output can only
// add coverage for point and detail IDs that exist; values stay with code.
import { z } from 'zod'
import { callStructured, warmProvider } from '../ai/provider'
import { usableDetails } from '../prep/model'
import type { SemanticMatcher } from './session'

const Schema = z.object({
  covered_point_ids: z.array(z.string()),
  covered_detail_ids: z.array(z.string()),
  question_point_ids: z.array(z.string()),
})

const SYSTEM = `You follow a live presentation against the speaker's prepared points.
Given the newest utterance (with a little context) and the list of points, report:
- covered_point_ids: points whose idea the utterance actually communicates, even paraphrased.
- covered_detail_ids: details whose exact value the utterance states (equivalent units count: "two days" = "48 hours").
  A detail is NOT covered if the utterance negates it, asks about it, defers it, or states a different value.
- question_point_ids: if the utterance is a question, the points that would answer it.
Asking a question never covers anything. Use only IDs from the list. Return empty arrays when unsure.`

export function modelSemanticMatcher(log: (l: string) => void = () => {}): SemanticMatcher {
  warmProvider()
  return async ({ utterance, context, points, openQuestions }) => {
    const res = await callStructured({
      schema: Schema,
      system: SYSTEM,
      user: JSON.stringify({
        points: points.map(p => ({ point_id: p.point_id, label: p.label, summary: p.summary, details: usableDetails(p).map(d => ({ detail_id: d.detail_id, value: d.text })) })),
        open_questions: openQuestions.map(q => q.text),
        context: context.map(c => `${c.speaker}: ${c.text}`),
        utterance: { speaker: utterance.speaker, text: utterance.text, is_question: utterance.question },
      }),
      name: 'coverage',
      effort: 'low',
      purpose: 'live',
      timeoutMs: 8000,
      maxTokens: 2000,
    })
    if (!res.output) {
      log(`[semantic] ${res.provider}/${res.model}: no result (${res.error}, ${res.ms} ms)`)
      return null
    }
    log(`[semantic] ${res.provider}/${res.model}: ${res.ms} ms`)
    return res.output
  }
}
