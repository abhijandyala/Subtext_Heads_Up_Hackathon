// Optional shared access token (Rokid Step 3, decision 1).
// With SUBTEXT_TOKEN set, every WebSocket upgrade and every /v0/* request must carry it, either as
// `Authorization: Bearer <token>` or as `?token=<token>` (browsers can't set WebSocket headers).
// Unset (or empty), the service behaves as before, so local development and the G2 tools keep working.
// The token is compared in constant time and never logged.
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

/** The configured token, or undefined when auth is off. Whitespace-only counts as unset. */
export function configuredToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const t = env.SUBTEXT_TOKEN?.trim()
  return t ? t : undefined
}

/** The tokens a request carries: the Bearer header and the ?token= query, whichever are present. */
export function presentedTokens(req: Pick<IncomingMessage, 'headers' | 'url'>): string[] {
  const out: string[] = []
  const h = req.headers.authorization
  const m = typeof h === 'string' ? /^Bearer\s+(\S+)\s*$/i.exec(h.trim()) : null
  if (m) out.push(m[1])
  const q = new URL(req.url ?? '/', 'http://x').searchParams.get('token')
  if (q) out.push(q)
  return out
}

/** Constant-time comparison. Both sides are hashed to 32 bytes first, so a length difference
 *  neither throws nor shows in the timing. */
export function tokenMatches(expected: string, given: string | undefined): boolean {
  if (given === undefined) return false
  const a = createHash('sha256').update(expected).digest()
  const b = createHash('sha256').update(given).digest()
  return timingSafeEqual(a, b)
}

/** True when auth is off, or when the header or the query carries the right token. */
export function isAuthorized(expected: string | undefined, req: Pick<IncomingMessage, 'headers' | 'url'>): boolean {
  if (expected === undefined) return true
  // Check every presented token (no early exit), so a wrong header with a right query still works.
  let ok = false
  for (const t of presentedTokens(req)) ok = tokenMatches(expected, t) || ok
  return ok
}

/** Why a request was refused, for logs (never the token itself). */
export function refusalReason(req: Pick<IncomingMessage, 'headers' | 'url'>): 'no token' | 'wrong token' {
  return presentedTokens(req).length ? 'wrong token' : 'no token'
}

/** A request URL safe to log: any token query value is replaced. */
export function redactUrl(url: string | undefined): string {
  if (!url) return ''
  return url.replace(/([?&]token=)[^&#]*/gi, '$1***')
}

export const UNAUTHORIZED = 'Unauthorized: missing or wrong token (send Authorization: Bearer <token> or ?token=)'
