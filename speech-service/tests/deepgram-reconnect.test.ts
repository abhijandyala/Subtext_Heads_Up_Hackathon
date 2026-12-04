// Rokid Step 3, card 11: a broken or flapping Deepgram connection must not reconnect forever, and an
// ended session must never open a new Deepgram stream. A local WebSocket server stands in for Deepgram.
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { DeepgramTranscriber } from '../src/live/transcriber'

const servers: WebSocketServer[] = []
afterEach(async () => {
  for (const s of servers.splice(0)) await new Promise(r => (s.clients.forEach(c => c.terminate()), s.close(r)))
})

/** mode 'refuse': every upgrade gets 401 (a bad key). 'drop': accept, then close at once (a flapping link). */
async function fakeDeepgram(mode: 'refuse' | 'drop' | 'ok') {
  let attempts = 0
  const wss = new WebSocketServer({
    port: 0,
    host: '127.0.0.1',
    verifyClient: (_info, cb) => {
      attempts++
      return mode === 'refuse' ? cb(false, 401, 'Unauthorized') : cb(true)
    },
  })
  servers.push(wss)
  await new Promise(r => wss.once('listening', r))
  if (mode === 'drop') wss.on('connection', ws => ws.close(1011, 'dropped'))
  return { url: `ws://127.0.0.1:${(wss.address() as { port: number }).port}/v1/listen`, attempts: () => attempts }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

describe('Deepgram reconnects (card 11)', () => {
  it('a refused connection (bad key) retries a few times with backoff, then reports down and stops', async () => {
    const dg = await fakeDeepgram('refuse')
    const t = new DeepgramTranscriber('test-key', () => {}, 'nova-3', [], { url: dg.url, retryMs: 10, maxRetries: 3 })
    const status: string[] = []
    t.onStatus = s => status.push(s)
    await t.start().catch(() => {})
    await sleep(300)
    expect(dg.attempts()).toBe(4) // the first try and 3 retries (10, 20, 40 ms)
    expect(status.at(-1)).toBe('down')
    await sleep(200)
    expect(dg.attempts()).toBe(4) // and nothing after giving up
    await t.finish()
  })

  it('a link that opens and drops at once still counts as failing, so it also stops', async () => {
    const dg = await fakeDeepgram('drop')
    const t = new DeepgramTranscriber('test-key', () => {}, 'nova-3', [], { url: dg.url, retryMs: 10, maxRetries: 3 })
    const status: string[] = []
    t.onStatus = s => status.push(s)
    await t.start().catch(() => {})
    await sleep(400)
    expect(dg.attempts()).toBe(4)
    expect(status.at(-1)).toBe('down')
    await t.finish()
  })

  it('an ended session never opens a new Deepgram stream, even with a retry pending', async () => {
    const dg = await fakeDeepgram('refuse')
    const t = new DeepgramTranscriber('test-key', () => {}, 'nova-3', [], { url: dg.url, retryMs: 100, maxRetries: 5 })
    await t.start().catch(() => {})
    await sleep(20) // the first try failed; a retry is waiting
    await t.finish()
    await sleep(400)
    expect(dg.attempts()).toBe(1)
  })

  it('a healthy connection opens once and closes on finish', async () => {
    const dg = await fakeDeepgram('ok')
    const t = new DeepgramTranscriber('test-key', () => {}, 'nova-3', [], { url: dg.url, retryMs: 10, maxRetries: 3 })
    const status: string[] = []
    t.onStatus = s => status.push(s)
    await t.start()
    expect(status).toEqual(['ok'])
    await t.finish()
    await sleep(100)
    expect(dg.attempts()).toBe(1)
  })
})
