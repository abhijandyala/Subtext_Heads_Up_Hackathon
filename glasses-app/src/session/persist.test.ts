import { describe, expect, it } from 'vitest'
import { SessionModel } from './model'
import { MAX_AGE_MS, SessionStore, STORAGE_KEY, parsePersisted } from './persist'

class MemHost {
  data = new Map<string, string>()
  writes = 0
  async getItem(k: string) {
    return this.data.get(k) ?? ''
  }
  async setItem(k: string, v: string) {
    this.writes += 1
    this.data.set(k, v)
    return true
  }
}
class MemLocal {
  data = new Map<string, string>()
  getItem = (k: string) => this.data.get(k) ?? null
  setItem = (k: string, v: string) => void this.data.set(k, v)
}

function liveModel() {
  const m = new SessionModel()
  m.start('s-1')
  m.receive({ v: 0, type: 'pause_start', msg_id: 'p', session_id: 's-1', pause_id: 'p1', at_ms: 0, turn_id: 1 }, 0)
  return m
}
const audio = { endMs: 4000, segmentId: 0, seq: 40, wireSegment: 0 }
const base = (m: SessionModel) => ({ session_id: 's-1', talk_id: 't', mic_source: 'glasses' as const, started_wall_ms: 0, audio, model: m.snapshot() })

describe('SessionStore (G16)', () => {
  it('round-trips a live session and prefers the newest copy', async () => {
    let now = 1000
    const host = new MemHost()
    const local = new MemLocal()
    const store = new SessionStore(host, local, 1000, () => now)
    const m = liveModel()
    store.save(base(m))
    expect(host.writes).toBe(1)
    now = 1200
    store.save({ ...base(m), audio: { ...audio, seq: 42 } }) // host write throttled, local updated
    expect(host.writes).toBe(1)
    const loaded = await store.load()
    expect(loaded?.audio.seq).toBe(42)
    expect(loaded?.model.phase).toBe('live')
  })

  it('force writes the host copy at once (app going to the background)', () => {
    let now = 0
    const host = new MemHost()
    const store = new SessionStore(host, new MemLocal(), 1000, () => now)
    store.save(base(liveModel()))
    now = 10
    store.save(base(liveModel()), { force: true })
    expect(host.writes).toBe(2)
  })

  it('falls back to the host copy when localStorage was wiped', async () => {
    const host = new MemHost()
    const store = new SessionStore(host, new MemLocal())
    store.save(base(liveModel()))
    const fresh = new SessionStore(host, new MemLocal())
    expect((await fresh.load())?.session_id).toBe('s-1')
  })

  it('never resumes an ended, idle, stale or corrupt session', async () => {
    const m = liveModel()
    m.end(0)
    const json = (over: object) => JSON.stringify({ v: 1, saved_wall_ms: 0, ...base(liveModel()), ...over })
    expect(parsePersisted(json({ model: m.snapshot() }), 0)).toBeNull()
    expect(parsePersisted(json({ model: new SessionModel().snapshot() }), 0)).toBeNull()
    expect(parsePersisted(json({}), MAX_AGE_MS + 1)).toBeNull()
    expect(parsePersisted('{not json', 0)).toBeNull()
    expect(parsePersisted('', 0)).toBeNull()
    expect(parsePersisted(json({}), 5)).not.toBeNull()
  })

  it('clear() leaves nothing to resume', async () => {
    const host = new MemHost()
    const local = new MemLocal()
    const store = new SessionStore(host, local)
    store.save(base(liveModel()))
    store.clear()
    expect(local.data.get(STORAGE_KEY)).toBe('')
    expect(await store.load()).toBeNull()
  })
})
