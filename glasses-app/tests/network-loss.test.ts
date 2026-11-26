// G17 end to end without the simulator: a real GatewayClient + AudioSession
// against the fake gateway, which drops the socket mid-session.
import { afterEach, describe, expect, it } from 'vitest'
import { createFakeBridge } from '../src/bridge/fake'
import { MicCapture } from '../src/audio/capture'
import { AudioSession } from '../src/audio/audio-session'
import { synthPcm } from '../src/audio/pcm'
import { GatewayClient } from '../src/transport/gateway-client'
import type { AdhvikToAbhi } from '../src/contract/events'
import { startGateway, type Gateway } from '../tools/fake-gateway/server'

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
let gw: Gateway | null = null
afterEach(async () => {
  await gw?.close()
  gw = null
})

describe('network loss (G17)', () => {
  it('reconnects, resumes the same session, resends audio without gaps, and receives the held messages late', async () => {
    gw = await startGateway({ port: 0, log: () => {} })
    const bridge = createFakeBridge()
    await bridge.createPage({ slots: [{ name: 'main', x: 0, y: 0, width: 576, height: 288, capture: true }] })
    const client = new GatewayClient(`ws://localhost:${gw.port}/session`, { log: () => {}, reconnect: { initialMs: 50, maxMs: 200 } })
    await client.connect()
    const mic = new MicCapture(bridge)
    const sessionId = client.startSession('talk-test')
    const audio = new AudioSession(mic, client, sessionId, performance.now(), { log: () => {} })
    const states: string[] = []
    let wasOpen = true
    client.onState(st => {
      states.push(st)
      if (st === 'open' && !wasOpen) audio.socketReopened()
      wasOpen = st === 'open'
    })
    const received: AdhvikToAbhi[] = []
    client.onMessage(m => received.push(m))
    await audio.start('glasses')

    const emit = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await wait(100)
        bridge.emitAudio(synthPcm(100, 200))
      }
    }
    await emit(10)
    gw.outage(600)
    // a message due during the outage is held by the gateway
    gw.sendLater(sessionId, { v: 0, type: 'service_status', msg_id: 'late-1', session_id: sessionId, state: 'ok' })
    await emit(15) // audio keeps coming; the first ~0.6 s queue in the uplink while offline
    const atMs = audio.elapsedMs()
    await audio.stop(1500, 10)
    client.endSession(atMs)
    await wait(150)

    const s = gw.sessions()[0]
    expect(gw.sessions()).toHaveLength(1)
    expect(s.resumes).toEqual(['reconnect'])
    expect(states).toContain('closed')
    expect(client.reconnects).toBe(1)
    expect(s.stats.frames).toBe(25)
    expect(s.stats.duplicates).toBeGreaterThan(0) // resent frames, ignored
    expect(s.stats.issues).toEqual([])
    expect(s.gapsReported).toEqual([])
    expect(Math.abs(s.lengthCheck!.diffMs)).toBeLessThanOrEqual(100)
    expect(received.map(m => m.msg_id)).toContain('late-1')
    client.close()
  })
})
