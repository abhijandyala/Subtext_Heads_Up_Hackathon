// Rokid Step 3: usage limits for the public deployment.
import { afterEach, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { NO_LIMITS, RateWindow, resolveLimits, type Limits } from '../src/limits'
import { startServer } from '../src/server'

const fixture = fileURLToPath(new URL('../fixtures/demo-talk.json', import.meta.url))
let server: Awaited<ReturnType<typeof startServer>> | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(limits: Partial<Limits>) {
  server = await startServer({ port: 0, preload: [fixture], ai: false, log: () => {}, token: undefined, forgetMs: 60_000, limits: { ...NO_LIMITS, ...limits }, transcribeClip: async () => '30 customers' })
  return server
}

function open(port: number): Promise<{ ws: WebSocket; got: Array<{ type: string }>; closed: Promise<number> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/session`)
    const got: Array<{ type: string }> = []
    const closed = new Promise<number>(r => ws.on('close', code => r(code)))
    ws.on('message', (d, bin) => !bin && got.push(JSON.parse(String(d))))
    ws.on('open', () => resolve({ ws, got, closed }))
    ws.on('unexpected-response', (_q, res) => reject(new Error(String(res.statusCode))))
    ws.on('error', () => {})
  })
}

let n = 0
const startMsg = (session_id: string) =>
  JSON.stringify({ v: 0, type: 'session_start', msg_id: `m-${++n}`, talk_id: 'talk-demo', session_id, started_wall: new Date().toISOString(), audio: { encoding: 's16le', sample_rate: 16000, channels: 1 }, mic_source: 'glasses' })

const waitFor = async (check: () => boolean, ms = 2000) => {
  for (let t = 0; t < ms && !check(); t += 25) await new Promise(r => setTimeout(r, 25))
  return check()
}

describe('resolveLimits', () => {
  it('is off locally (no token) and on with public defaults when a token is set', () => {
    expect(resolveLimits({}, false)).toEqual(NO_LIMITS)
    expect(resolveLimits({}, true)).toEqual({ sessionMaxMs: 1_800_000, idleMs: 120_000, maxSessions: 5, maxSockets: 20, maxMessageBytes: 1_048_576, voicePerMinute: 10, heartbeatMs: 30_000 })
  })

  it('lets each variable override, with 0 turning a limit off', () => {
    const l = resolveLimits({ LIMIT_SESSION_MINUTES: '10', LIMIT_SOCKETS: '0', LIMIT_MESSAGE_MB: '0.5', LIMIT_SESSIONS: 'lots' }, true)
    expect(l.sessionMaxMs).toBe(600_000)
    expect(l.maxSockets).toBe(0)
    expect(l.maxMessageBytes).toBe(524_288)
    expect(l.maxSessions).toBe(5) // not a number: default kept
    expect(resolveLimits({ LIMIT_SESSIONS: '2' }, false).maxSessions).toBe(2)
  })

  it('counts voice corrections over a rolling minute', () => {
    let t = 0
    const w = new RateWindow(2, () => t)
    expect([w.take(), w.take(), w.take()]).toEqual([true, true, false])
    t = 60_000
    expect(w.take()).toBe(true)
    expect(new RateWindow(0).take()).toBe(true)
  })
})

describe('limits on the server', () => {
  it('refuses a socket over the cap with 503', async () => {
    const s = await start({ maxSockets: 1 })
    const first = await open(s.port)
    await expect(open(s.port)).rejects.toThrow('503')
    first.ws.close()
  })

  it('refuses a session over the cap, closing that socket with 1013', async () => {
    const s = await start({ maxSessions: 1 })
    const a = await open(s.port)
    a.ws.send(startMsg('s-a'))
    await waitFor(() => a.got.some(m => m.type === 'prep_result'))
    const b = await open(s.port)
    b.ws.send(startMsg('s-b'))
    expect(await b.closed).toBe(1013)
    a.ws.close()
  })

  it('ends a session at the length limit', async () => {
    const s = await start({ sessionMaxMs: 300 })
    const a = await open(s.port)
    a.ws.send(startMsg('s-long'))
    expect(await waitFor(() => a.got.some(m => m.type === 'session_review'))).toBe(true)
    a.ws.close()
  })

  it('ends a session that gets no audio for the idle limit', async () => {
    const s = await start({ idleMs: 200 })
    const a = await open(s.port)
    a.ws.send(startMsg('s-idle'))
    expect(await waitFor(() => a.got.some(m => m.type === 'session_review'))).toBe(true)
    a.ws.close()
  })

  it('closes a socket that sends a message over the size limit (1009)', async () => {
    const s = await start({ maxMessageBytes: 1024 })
    const a = await open(s.port)
    a.ws.send('x'.repeat(2048))
    expect(await a.closed).toBe(1009)
  })

  it('rate-limits voice corrections with 429', async () => {
    const s = await start({ voicePerMinute: 1 })
    const call = () => fetch(`http://localhost:${s.port}/v0/voice-correction`, { method: 'POST', body: JSON.stringify({ audio_base64: 'AAAA', mime: 'audio/webm', options: ['13 customers', '30 customers'] }) })
    expect((await call()).status).toBe(200)
    expect((await call()).status).toBe(429)
  })
})
