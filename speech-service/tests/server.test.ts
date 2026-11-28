// End to end over a real socket, using Abhi's own GatewayClient (read-only import)
// so the service is checked against the client the glasses app actually runs.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { GatewayClient } from '../../glasses-app/src/transport/gateway-client'
import { encodeAudioFrame, msToSamples, type AdhvikToAbhi } from '../src/contract'
import { ScriptedTranscriber } from '../src/live/transcriber'
import { startServer } from '../src/server'

const fixture = fileURLToPath(new URL('../fixtures/demo-talk.json', import.meta.url))
let server: Awaited<ReturnType<typeof startServer>>

beforeAll(async () => {
  server = await startServer({
    port: 0,
    preload: [fixture],
    ai: false,
    forgetMs: 400,
    log: () => {},
    makeTranscriber: () =>
      new ScriptedTranscriber([
        { start_ms: 500, end_ms: 3000, text: 'We signed our first customer in', speaker: 'wearer' },
        { start_ms: 5000, end_ms: 6000, text: 'two days.', speaker: 'wearer' },
      ]),
  })
})
afterAll(async () => server.close())

function frame(t: number, seq: number, speech: boolean) {
  const pcm = new Uint8Array(3200)
  const view = new DataView(pcm.buffer)
  for (let i = 0; i < 1600; i++) view.setInt16(i * 2, speech ? (i % 2 ? 3000 : -3000) : 0, true)
  return encodeAudioFrame({ source: 'glasses', speakerRole: 'self', direction: null, segmentId: 0, seq, sampleOffset: msToSamples(t), capturedMs: t }, pcm)
}

describe('server', () => {
  it('serves prep over HTTP', async () => {
    const res = await fetch(`http://localhost:${server.port}/v0/talks/talk-demo`)
    const [prep, conflicts] = (await res.json()) as AdhvikToAbhi[]
    expect(prep.type).toBe('prep_result')
    expect(conflicts.type).toBe('conflicts')
  })

  it('runs a session end to end with the glasses app client', async () => {
    const got: AdhvikToAbhi[] = []
    const client = new GatewayClient(`ws://localhost:${server.port}/session`, { WebSocketImpl: globalThis.WebSocket, log: () => {} })
    client.onMessage(m => got.push(m))
    await client.connect()
    client.startSession('talk-demo')
    for (let t = 0, seq = 0; t < 8000; t += 100, seq++) {
      const speech = (t >= 500 && t < 3000) || (t >= 5000 && t < 6000)
      client.sendAudio(frame(t, seq, speech))
    }
    await new Promise(r => setTimeout(r, 200))
    client.endSession(8000)
    client.endSession(8000) // second End is a no-op on the app side
    await new Promise(r => setTimeout(r, 300))
    client.close()

    const types = got.map(m => m.type)
    expect(types).toContain('prep_result')
    const cue = got.find(m => m.type === 'cue_show')
    expect(cue && cue.type === 'cue_show' && cue.text).toBe('First customer · 48 hours')
    const pause = got.find(m => m.type === 'pause_start')
    expect(pause && pause.type === 'pause_start' && pause.at_ms).toBe(4000)
    expect(got.some(m => m.type === 'cue_clear' && m.reason === 'spoken')).toBe(true)
    expect(types.filter(t => t === 'session_review')).toHaveLength(1)

    // S7: the ended session (its transcript) is dropped from memory shortly after.
    const health = async () => ((await (await fetch(`http://localhost:${server.port}/health`)).json()) as { sessions: number }).sessions
    for (let i = 0; i < 20 && (await health()) > 0; i++) await new Promise(r => setTimeout(r, 100))
    expect(await health()).toBe(0)
  })
})
