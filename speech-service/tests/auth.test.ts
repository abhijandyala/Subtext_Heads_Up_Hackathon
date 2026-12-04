// Rokid Step 3: the optional shared token (SUBTEXT_TOKEN) on WebSockets and /v0/*.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { configuredToken, isAuthorized, presentedTokens, redactUrl, tokenMatches } from '../src/auth'
import { startServer } from '../src/server'

const fixture = fileURLToPath(new URL('../fixtures/demo-talk.json', import.meta.url))
const TOKEN = 'test-token-6f1c2a9e4b7d8c3f0a5e'

/** Open a WebSocket; resolves 'open' or the HTTP status the upgrade was refused with. */
function connect(url: string, headers: Record<string, string> = {}): Promise<{ result: 'open' | number; reason?: string }> {
  return new Promise(resolve => {
    const ws = new WebSocket(url, { headers })
    ws.on('open', () => {
      ws.close()
      resolve({ result: 'open' })
    })
    ws.on('unexpected-response', (_req, res) => {
      // ws puts the standard status text on the status line and our reason in the body.
      let body = ''
      res.on('data', (c: Buffer) => (body += c))
      res.on('end', () => {
        resolve({ result: res.statusCode ?? 0, reason: body })
        ws.terminate()
      })
    })
    ws.on('error', () => {})
  })
}

describe('token helpers', () => {
  it('reads the token from the Bearer header and from ?token=', () => {
    expect(presentedTokens({ headers: { authorization: `Bearer ${TOKEN}` }, url: '/session' })).toEqual([TOKEN])
    expect(presentedTokens({ headers: {}, url: `/session?token=${TOKEN}` })).toEqual([TOKEN])
    expect(presentedTokens({ headers: { authorization: 'Basic abc' }, url: '/session' })).toEqual([])
  })

  it('compares in constant time without throwing on a length difference', () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true)
    expect(tokenMatches(TOKEN, 'short')).toBe(false)
    expect(tokenMatches(TOKEN, `${TOKEN}x`)).toBe(false)
    expect(tokenMatches(TOKEN, undefined)).toBe(false)
  })

  it('lets everything through when no token is configured, and treats an empty one as unset', () => {
    expect(isAuthorized(undefined, { headers: {}, url: '/v0/messages' })).toBe(true)
    expect(configuredToken({ SUBTEXT_TOKEN: '  ' })).toBeUndefined()
    expect(configuredToken({ SUBTEXT_TOKEN: ` ${TOKEN} ` })).toBe(TOKEN)
  })

  it('accepts a right query even next to a wrong header', () => {
    expect(isAuthorized(TOKEN, { headers: { authorization: 'Bearer nope' }, url: `/s?token=${TOKEN}` })).toBe(true)
  })

  it('never puts the token in a logged URL', () => {
    expect(redactUrl(`/session?a=1&token=${TOKEN}&b=2`)).toBe('/session?a=1&token=***&b=2')
    expect(redactUrl(`/session?TOKEN=${TOKEN}`)).not.toContain(TOKEN)
  })
})

describe('no token configured (local development, as before)', () => {
  let server: Awaited<ReturnType<typeof startServer>>
  beforeAll(async () => {
    server = await startServer({ port: 0, preload: [fixture], ai: false, log: () => {}, token: undefined })
  })
  afterAll(() => server.close())

  it('opens a WebSocket with no token', async () => {
    expect((await connect(`ws://localhost:${server.port}/session`)).result).toBe('open')
  })

  it('serves /v0 with no token', async () => {
    expect((await fetch(`http://localhost:${server.port}/v0/talks/talk-demo`)).status).toBe(200)
  })

  it('keeps /health exactly as it was, talk ids included', async () => {
    const body = (await (await fetch(`http://localhost:${server.port}/health`)).json()) as Record<string, unknown>
    expect(body.talks).toEqual(['talk-demo'])
    expect(body.auth).toBeUndefined()
  })
})

describe('with SUBTEXT_TOKEN set', () => {
  let server: Awaited<ReturnType<typeof startServer>>
  const logs: string[] = []
  beforeAll(async () => {
    server = await startServer({ port: 0, preload: [fixture], ai: false, log: l => logs.push(l), token: TOKEN, limits: { heartbeatMs: 0 } })
  })
  afterAll(() => server.close())
  const ws = () => `ws://localhost:${server.port}/session`
  const http = (path: string) => `http://localhost:${server.port}${path}`

  it('opens a WebSocket with the right Bearer header', async () => {
    expect((await connect(ws(), { Authorization: `Bearer ${TOKEN}` })).result).toBe('open')
  })

  it('opens a WebSocket with the right ?token= query', async () => {
    expect((await connect(`${ws()}?token=${TOKEN}`)).result).toBe('open')
  })

  it('refuses a WebSocket with a wrong token, with a 401 that says why', async () => {
    const byHeader = await connect(ws(), { Authorization: 'Bearer wrong' })
    expect(byHeader.result).toBe(401)
    expect(byHeader.reason).toMatch(/missing or wrong token/)
    expect((await connect(`${ws()}?token=wrong`)).result).toBe(401)
  })

  it('refuses a WebSocket with no token', async () => {
    expect((await connect(ws())).result).toBe(401)
  })

  it('refuses /v0 without the token, and serves it with the header or the query', async () => {
    const none = await fetch(http('/v0/talks/talk-demo'))
    expect(none.status).toBe(401)
    expect(none.headers.get('www-authenticate')).toBe('Bearer')
    expect((await fetch(http('/v0/talks/talk-demo'), { headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
    expect((await fetch(http('/v0/messages'), { method: 'POST', body: '[]' })).status).toBe(401)
    expect((await fetch(http('/v0/voice-correction'), { method: 'POST', body: '{}' })).status).toBe(401)
    expect((await fetch(http('/v0/talks/talk-demo'), { headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(200)
    expect((await fetch(http(`/v0/talks/talk-demo?token=${TOKEN}`))).status).toBe(200)
  })

  it('leaves /health open, without talk ids', async () => {
    const res = await fetch(http('/health'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body.ok).toBe(true)
    expect(body.auth).toBe('token')
    expect(body.talks).toBeUndefined()
    expect(JSON.stringify(body)).not.toContain('talk-demo')
  })

  it('lets a browser preflight through and allows the Authorization header', async () => {
    const res = await fetch(http('/v0/messages'), { method: 'OPTIONS' })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-headers')).toContain('authorization')
  })

  it('never logs the token', () => {
    expect(logs.some(l => l.includes('[auth] refused'))).toBe(true)
    expect(logs.some(l => l.includes('[ws] connected'))).toBe(true)
    expect(logs.join('\n')).not.toContain(TOKEN)
  })
})
