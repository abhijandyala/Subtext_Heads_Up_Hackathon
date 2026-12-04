// Usage limits for a public deployment (Rokid Step 3, decision 5).
// They're on by default only when SUBTEXT_TOKEN is set (public mode). Locally, with no token, every
// limit is off unless its variable is set, so the G2 tools behave as before.
// Each variable overrides its default; 0 turns that limit off.

export interface Limits {
  /** A live session is ended after this long (ms). LIMIT_SESSION_MINUTES, public default 30. */
  sessionMaxMs: number
  /** A live session that gets no audio for this long is ended (ms). LIMIT_IDLE_SECONDS, public default 120. */
  idleMs: number
  /** Live (not yet ended) sessions at once. LIMIT_SESSIONS, public default 5. */
  maxSessions: number
  /** Open WebSockets at once. LIMIT_SOCKETS, public default 20. */
  maxSockets: number
  /** Largest WebSocket message (bytes). LIMIT_MESSAGE_MB, public default 1. */
  maxMessageBytes: number
  /** POST /v0/voice-correction calls per rolling minute. LIMIT_VOICE_PER_MINUTE, public default 10. */
  voicePerMinute: number
  /** Ping every socket this often and drop ones that don't answer (ms). Public default 30 s; no variable. */
  heartbeatMs: number
}

export const NO_LIMITS: Limits = { sessionMaxMs: 0, idleMs: 0, maxSessions: 0, maxSockets: 0, maxMessageBytes: 0, voicePerMinute: 0, heartbeatMs: 0 }

const PUBLIC_DEFAULTS: Limits = {
  sessionMaxMs: 30 * 60_000,
  idleMs: 120_000,
  maxSessions: 5,
  maxSockets: 20,
  maxMessageBytes: 1024 * 1024,
  voicePerMinute: 10,
  heartbeatMs: 30_000,
}

const VARS: Array<[keyof Limits, string, number]> = [
  ['sessionMaxMs', 'LIMIT_SESSION_MINUTES', 60_000],
  ['idleMs', 'LIMIT_IDLE_SECONDS', 1000],
  ['maxSessions', 'LIMIT_SESSIONS', 1],
  ['maxSockets', 'LIMIT_SOCKETS', 1],
  ['maxMessageBytes', 'LIMIT_MESSAGE_MB', 1024 * 1024],
  ['voicePerMinute', 'LIMIT_VOICE_PER_MINUTE', 1],
]

/** The limits in force: public defaults when `isPublic`, else none; then each set variable wins. */
export function resolveLimits(env: NodeJS.ProcessEnv, isPublic: boolean): Limits {
  const out: Limits = { ...(isPublic ? PUBLIC_DEFAULTS : NO_LIMITS) }
  for (const [key, name, unit] of VARS) {
    const raw = env[name]?.trim()
    if (!raw) continue
    const n = Number(raw)
    if (Number.isFinite(n) && n >= 0) out[key] = Math.round(n * unit)
  }
  return out
}

/** One line for the startup log. */
export function describeLimits(l: Limits): string {
  const on = (n: number, s: string) => (n ? s : null)
  const parts = [
    on(l.sessionMaxMs, `session ${l.sessionMaxMs / 60_000} min`),
    on(l.idleMs, `idle ${l.idleMs / 1000} s`),
    on(l.maxSessions, `${l.maxSessions} sessions`),
    on(l.maxSockets, `${l.maxSockets} sockets`),
    on(l.maxMessageBytes, `${Math.round((l.maxMessageBytes / 1024 / 1024) * 100) / 100} MB messages`),
    on(l.voicePerMinute, `${l.voicePerMinute} voice/min`),
    on(l.heartbeatMs, `ping ${l.heartbeatMs / 1000} s`),
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'none'
}

/** A rolling one-minute counter: `take()` is false once `perMinute` calls fell in the last 60 s. */
export class RateWindow {
  private hits: number[] = []
  constructor(private perMinute: number, private now: () => number = Date.now) {}
  take(): boolean {
    if (!this.perMinute) return true
    const t = this.now()
    this.hits = this.hits.filter(h => t - h < 60_000)
    if (this.hits.length >= this.perMinute) return false
    this.hits.push(t)
    return true
  }
}
