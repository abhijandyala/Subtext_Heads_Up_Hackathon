// Claude integration (AI Assistants & Work track). Claude proposes claims and
// semantic matches; application code checks every reference, value and ID
// before anything reaches the lens (PRD p.22). Every call has a deterministic
// fallback, so a slow or failed call degrades quality, never the live session.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? 'claude-opus-5-5'

let client: Anthropic | null = null

/** Off when CLAUDE=off, or when no credentials are configured. */
export function claudeEnabled(): boolean {
  if (process.env.CLAUDE === 'off') return false
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.CLAUDE === 'on')
}

function getClient(): Anthropic {
  client ??= new Anthropic({ maxRetries: 1 })
  return client
}

export interface ClaudeCallResult<T> {
  output: T | null
  ms: number
  error?: string
}

/** One structured-output call. Returns null output on refusal, timeout or bad JSON. */
export async function callStructured<S extends z.ZodType>(opts: {
  schema: S
  system: string
  user: string
  effort: 'low' | 'medium' | 'high'
  timeoutMs: number
  maxTokens?: number
}): Promise<ClaudeCallResult<z.infer<S>>> {
  const started = Date.now()
  try {
    const res = await getClient().beta.messages.parse(
      {
        model: CLAUDE_MODEL,
        max_tokens: opts.maxTokens ?? 16000,
        // Server-side fallback: a policy decline is retried on a fallback model inside the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: opts.system,
        messages: [{ role: 'user', content: opts.user }],
        output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
      },
      { timeout: opts.timeoutMs },
    )
    if (res.stop_reason === 'refusal') return { output: null, ms: Date.now() - started, error: 'refusal' }
    if (res.stop_reason === 'max_tokens') return { output: null, ms: Date.now() - started, error: 'max_tokens' }
    return { output: (res.parsed_output ?? null) as z.infer<S> | null, ms: Date.now() - started }
  } catch (err) {
    let error = String(err)
    if (err instanceof Anthropic.APIConnectionTimeoutError) error = 'timeout'
    else if (err instanceof Anthropic.RateLimitError) error = 'rate_limited'
    else if (err instanceof Anthropic.AuthenticationError) error = 'auth'
    else if (err instanceof Anthropic.APIError) error = `api_${err.status}`
    return { output: null, ms: Date.now() - started, error }
  }
}
