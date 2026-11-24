// Fit one line of lens text into a width. G8 version: sanitize, measure,
// and cut at a word boundary if needed. G9 replaces the shortening with
// meaning-preserving rules (never cut numbers, units or negations).
import { measureText, sanitize } from './text'

export type FitKind = 'label' | 'cue' | 'note' | 'status'

export interface FitOptions {
  /** Text that must stay intact at the start (e.g. "Adhvik · "). */
  keepPrefix?: string
}

export interface FitResult {
  text: string
  width: number
  /** True when the sanitized input already fit. */
  fitted: boolean
  /** What was done to make it fit, in order (for logs and tests). */
  steps: string[]
  /** Characters sanitize() had to remove. */
  dropped: string[]
}

const ELLIPSIS = '...'

export function fitLine(input: string, maxPx: number, _kind: FitKind, opts: FitOptions = {}): FitResult {
  const { text, dropped } = sanitize(input)
  if (measureText(text) <= maxPx) return { text, width: measureText(text), fitted: true, steps: [], dropped }

  const prefix = opts.keepPrefix ? sanitize(opts.keepPrefix).text + ' ' : ''
  const body = prefix && text.startsWith(prefix.trimEnd()) ? text.slice(prefix.trimEnd().length).trimStart() : text
  const words = body.split(' ')
  while (words.length > 1 && measureText(prefix + words.join(' ') + ELLIPSIS) > maxPx) words.pop()
  let out = prefix + words.join(' ') + ELLIPSIS
  while (out.length > ELLIPSIS.length && measureText(out) > maxPx) out = out.slice(0, -ELLIPSIS.length - 1) + ELLIPSIS
  return { text: out, width: measureText(out), fitted: false, steps: ['truncate'], dropped }
}
