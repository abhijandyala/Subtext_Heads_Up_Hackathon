// P13: a spoken correction. The phone posts a clip; notes-service asks the speech service (here a
// fake that plays both its prep link and its HTTP route) what was said, and returns the proposal.
// Nothing is saved until the phone confirms it through /corrections.
import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import { running, until, type Running } from './helpers.ts'

const closers: Array<() => Promise<unknown>> = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

async function fakeSpeech(reply: (body: Record<string, unknown>) => [number, unknown]) {
  const asked: Array<Record<string, unknown>> = []
  const auth: Array<string | undefined> = []
  const http = createServer((req, res) => {
    auth.push(req.headers.authorization)
    let b = ''
    req.on('data', c => (b += c))
    req.on('end', () => {
      const body = JSON.parse(b || '{}') as Record<string, unknown>
      asked.push(body)
      const [status, out] = reply(body)
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(out))
    })
  })
  const wss = new WebSocketServer({ server: http })
  let sock: WebSocket | null = null
  wss.on('connection', ws => (sock = ws))
  await new Promise<void>(r => http.listen(0, '127.0.0.1', () => r()))
  closers.push(() => new Promise(r => (wss.clients.forEach(c => c.terminate()), wss.close(), http.close(r))))
  const port = (http.address() as { port: number }).port
  return { url: `ws://127.0.0.1:${port}/prep`, asked, auth, connected: () => sock?.readyState === 1, send: (m: Record<string, unknown>) => sock!.send(JSON.stringify({ v: 0, msg_id: `x-${Math.random()}`, ...m })) }
}

async function call(r: Running, method: string, path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${r.svc.port}${path}`, { method, headers: { authorization: `Bearer ${r.svc.ownerToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: (await res.json()) as Record<string, any> }
}

describe('P13 spoken correction', () => {
  it('asks the speech service with the conflict’s options, returns what was heard and the proposal, and saves nothing', async () => {
    const speech = await fakeSpeech(() => [200, { transcript: 'Use 30.', proposal: { resolution: 'use_option', option_index: 1 } }])
    const r = await running({ prepUrl: speech.url, seedDemo: false })
    await until('prep link', () => speech.connected())
    await call(r, 'PUT', '/talks/talk-1', { title: 'Pitch', presenters: [{ presenter_id: 'p1', name: 'Abhi', wears_glasses: true }], wearer_presenter_id: 'p1' })
    await call(r, 'POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: [{ ref: 'slide 3', kind: 'slide', text: '13 paying customers', readable: true }] })
    const options = [
      { value: '13 customers', source: { source_id: 'deck', revision: 1, ref: 'slide 3' } },
      { value: '30 customers', source: { source_id: 'deck', revision: 1, ref: 'slide 3' } },
    ]
    speech.send({ type: 'conflicts', talk_id: 'talk-1', basis: [{ source_id: 'deck', revision: 1 }], conflicts: [{ conflict_id: 'cf-1', subject: 'Paying customers', options }] })
    await until('conflict', () => !!r.svc.store.getInbox('talk-1', 'conflicts'))

    const audio = Buffer.from('RIFF-fake-audio').toString('base64')
    const out = await call(r, 'POST', '/talks/talk-1/conflicts/cf-1/voice', { audio_base64: audio, mime: 'audio/webm' })
    expect(out).toEqual({ status: 200, json: { heard: 'Use 30.', proposal: { resolution: 'use_option', option_index: 1 }, version: 0 } })
    expect(speech.asked[0]).toEqual({ audio_base64: audio, mime: 'audio/webm', options: ['13 customers', '30 customers'] })
    expect(r.svc.store.corrections('talk-1')).toHaveLength(0) // a proposal only
    expect(r.logs.join('\n')).not.toContain('RIFF') // the audio is never logged

    expect((await call(r, 'POST', '/talks/talk-1/conflicts/cf-nope/voice', { audio_base64: audio })).status).toBe(404)
  })

  it('sends NOTES_PREP_TOKEN to the speech service as a Bearer header (Rokid Step 3)', async () => {
    const speech = await fakeSpeech(() => [200, { transcript: 'Use 30.', proposal: null }])
    const r = await running({ prepUrl: speech.url, prepToken: 'prep-token-abc123', seedDemo: false })
    await until('prep link', () => speech.connected())
    await call(r, 'PUT', '/talks/talk-1', { title: 'Pitch', presenters: [{ presenter_id: 'p1', name: 'Abhi', wears_glasses: true }], wearer_presenter_id: 'p1' })
    await call(r, 'POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: [{ ref: 'slide 3', kind: 'slide', text: '13 paying customers', readable: true }] })
    const options = [
      { value: '13 customers', source: { source_id: 'deck', revision: 1, ref: 'slide 3' } },
      { value: '30 customers', source: { source_id: 'deck', revision: 1, ref: 'slide 3' } },
    ]
    speech.send({ type: 'conflicts', talk_id: 'talk-1', basis: [{ source_id: 'deck', revision: 1 }], conflicts: [{ conflict_id: 'cf-1', subject: 'Paying customers', options }] })
    await until('conflict', () => !!r.svc.store.getInbox('talk-1', 'conflicts'))
    const out = await call(r, 'POST', '/talks/talk-1/conflicts/cf-1/voice', { audio_base64: Buffer.from('clip').toString('base64'), mime: 'audio/webm' })
    expect(out.status).toBe(200)
    expect(speech.auth).toEqual(['Bearer prep-token-abc123'])
    expect(r.logs.join('\n')).not.toContain('prep-token-abc123')
  })

  it('passes on "no Deepgram key" plainly', async () => {
    const speech = await fakeSpeech(() => [503, { error: 'voice needs DEEPGRAM_API_KEY in speech-service/.env' }])
    const r = await running({ prepUrl: speech.url, seedDemo: false })
    await until('prep link', () => speech.connected())
    await call(r, 'PUT', '/talks/talk-1', { title: 'Pitch', presenters: [{ presenter_id: 'p1', name: 'Abhi', wears_glasses: true }], wearer_presenter_id: 'p1' })
    await call(r, 'POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: [{ ref: 'slide 3', kind: 'slide', text: 'x', readable: true }] })
    speech.send({ type: 'conflicts', talk_id: 'talk-1', basis: [{ source_id: 'deck', revision: 1 }], conflicts: [{ conflict_id: 'cf-1', subject: 'X', options: [{ value: '1', source: { source_id: 'deck', revision: 1, ref: 'slide 3' } }] }] })
    await until('conflict', () => !!r.svc.store.getInbox('talk-1', 'conflicts'))
    const out = await call(r, 'POST', '/talks/talk-1/conflicts/cf-1/voice', { audio_base64: 'AAAA' })
    expect(out).toEqual({ status: 503, json: { error: 'voice needs DEEPGRAM_API_KEY in speech-service/.env' } })
  })
})
