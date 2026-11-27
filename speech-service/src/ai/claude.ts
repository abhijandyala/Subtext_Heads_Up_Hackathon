// Anthropic Messages API with structured outputs (zod). Kept as an alternative to OpenAI.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'
import type { StructuredRequest, StructuredResult } from './provider'

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? 'claude-opus-5-5'

let client: Anthropic | null = null
const getClient = () => (client ??= new Anthropic({ maxRetries: 1 }))

export async function callClaude<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
  const started = Date.now()
  const done = (output: z.infer<S> | null, error?: string): StructuredResult<z.infer<S>> => ({ output, error, ms: Date.now() - started, provider: 'anthropic', model: CLAUDE_MODEL })
  try {
    const res = await getClient().beta.messages.parse(
      {
        model: CLAUDE_MODEL,
        max_tokens: req.maxTokens ?? 16000,
        // Server-side fallback: a policy decline is retried on a fallback model inside the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
        output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
      },
      { timeout: req.timeoutMs },
    )
    if (res.stop_reason === 'refusal') return done(null, 'refusal')
    if (res.stop_reason === 'max_tokens') return done(null, 'max_tokens')
    return done((res.parsed_output ?? null) as z.infer<S> | null)
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) return done(null, 'timeout')
    if (err instanceof Anthropic.AuthenticationError) return done(null, 'auth: check ANTHROPIC_API_KEY')
    if (err instanceof Anthropic.RateLimitError) return done(null, 'rate_limited')
    if (err instanceof Anthropic.APIError) return done(null, `api_${err.status}`)
    return done(null, String(err))
  }
}
