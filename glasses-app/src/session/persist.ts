// G16: keep a running session recoverable across a WebView reload, an
// Android WebView suspension or an abnormal exit.
//
// Two copies:
// - browser localStorage, written on every change (sync, cheap). Survives a
//   page reload, but the Even app may wipe it when it restarts.
// - the host's storage (bridge.setItem → setLocalStorage), at most once a
//   second and immediately when the app goes to the background. Survives an
//   app restart.
// load() takes whichever is newer. A session older than MAX_AGE_MS, or one
// that already ended, is not resumed.
import type { AudioProgress } from '../audio/audio-session'
import type { SessionState } from './state'

export const STORAGE_KEY = 'speakingcues.session.v1'
export const MAX_AGE_MS = 15 * 60_000
/** seq numbers skipped after a restart: the saved seq may be up to ~1 s stale. */
export const RESUME_SEQ_MARGIN = 50

export interface PersistedSession {
  v: 1
  saved_wall_ms: number
  session_id: string
  talk_id: string
  mic_source: 'glasses' | 'phone'
  started_wall_ms: number
  audio: AudioProgress
  model: SessionState
}

interface HostStorage {
  getItem(key: string): Promise<string>
  setItem(key: string, value: string): Promise<boolean>
}

interface SyncStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function parsePersisted(json: string | null | undefined, nowWall: number): PersistedSession | null {
  if (!json) return null
  try {
    const p = JSON.parse(json) as PersistedSession
    if (p?.v !== 1 || typeof p.session_id !== 'string' || !p.model || !p.audio) return null
    if (p.model.phase !== 'armed' && p.model.phase !== 'live') return null
    if (nowWall - p.saved_wall_ms > MAX_AGE_MS) return null
    return p
  } catch {
    return null
  }
}

export class SessionStore {
  private lastHostSave = -Infinity
  private hostTimer: ReturnType<typeof setTimeout> | null = null
  private latest: string | null = null

  constructor(
    private host: HostStorage,
    private local: SyncStorage | null = safeLocalStorage(),
    private hostEveryMs = 1000,
    private now: () => number = () => Date.now(),
  ) {}

  save(p: Omit<PersistedSession, 'v' | 'saved_wall_ms'>, opts: { force?: boolean } = {}) {
    const json = JSON.stringify({ v: 1, saved_wall_ms: this.now(), ...p } satisfies PersistedSession)
    this.latest = json
    try {
      this.local?.setItem(STORAGE_KEY, json)
    } catch {
      // quota or disabled storage: the host copy still works
    }
    const due = this.lastHostSave + this.hostEveryMs - this.now()
    if (opts.force || due <= 0) return this.writeHost()
    this.hostTimer ??= setTimeout(() => this.writeHost(), due)
  }

  /** The session ended: nothing to resume. */
  clear() {
    if (this.hostTimer) clearTimeout(this.hostTimer)
    this.hostTimer = null
    this.latest = null
    try {
      this.local?.setItem(STORAGE_KEY, '')
    } catch {
      /* ignore */
    }
    void this.host.setItem(STORAGE_KEY, '')
  }

  async load(): Promise<PersistedSession | null> {
    const nowWall = this.now()
    let localJson: string | null = null
    try {
      localJson = this.local?.getItem(STORAGE_KEY) ?? null
    } catch {
      /* ignore */
    }
    const hostJson = await this.host.getItem(STORAGE_KEY).catch(() => '')
    const candidates = [parsePersisted(localJson, nowWall), parsePersisted(hostJson, nowWall)].filter((p): p is PersistedSession => !!p)
    candidates.sort((a, b) => b.saved_wall_ms - a.saved_wall_ms)
    return candidates[0] ?? null
  }

  private writeHost() {
    if (this.hostTimer) clearTimeout(this.hostTimer)
    this.hostTimer = null
    if (!this.latest) return
    this.lastHostSave = this.now()
    void this.host.setItem(STORAGE_KEY, this.latest)
  }
}

function safeLocalStorage(): SyncStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
