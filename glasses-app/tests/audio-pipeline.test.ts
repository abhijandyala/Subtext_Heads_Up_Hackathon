// End to end without the simulator: fake bridge → MicCapture → AudioSession →
// GatewayClient → fake gateway, whose AudioStats must find no issues.
import { afterEach, describe, expect, it } from 'vitest'
import { createFakeBridge } from '../src/bridge/fake'
import { MicCapture } from '../src/audio/capture'
import { AudioSession } from '../src/audio/audio-session'
import { synthPcm } from '../src/audio/pcm'
import { GatewayClient } from '../src/transport/gateway-client'
import { startGateway, type Gateway } from '../tools/fake-gateway/server'

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
let gw: Gateway | null = null
afterEach(async () => {
  await gw?.close()
  gw = null
})

async function setup() {
  gw = await startGateway({ port: 0, log: () => {} })
  const bridge = createFakeBridge()
  await bridge.createPage({ slots: [{ name: 'main', x: 0, y: 0, width: 576, height: 288, capture: true }] })
  const client = new GatewayClient(`ws://localhost:${gw.port}/session`, { log: () => {} })
  await client.connect()
  const mic = new MicCapture(bridge)
  const sessionId = client.startSession('talk-test')
  return { bridge, client, mic, sessionId }
}

describe('audio pipeline → fake gateway', () => {
  it('streams continuous audio with no issues and a matching length', async () => {
    const { bridge, client, mic, sessionId } = await setup()
    const startedAt = performance.now()
    const audio = new AudioSession(mic, client, sessionId, startedAt)
    expect(await audio.start('glasses')).toBe(true)
    for (let i = 0; i < 15; i++) {
      await wait(100)
      bridge.emitAudio(synthPcm(100, i % 3 === 0 ? 0 : 300))
    }
    const atMs = audio.elapsedMs()
    await audio.stop(1000, 10)
    client.endSession(atMs)
    await wait(80)

    const s = gw!.sessions()[0]
    expect(s.stats.frames).toBe(15)
    expect(s.stats.issues).toEqual([])
    expect(s.gapsReported).toEqual([])
    expect(Math.abs(s.lengthCheck!.diffMs)).toBeLessThanOrEqual(100)
    client.close()
  })

  it('reports a mid-stream gap and a queue overflow without corrupting continuity', async () => {
    const { bridge, client, mic, sessionId } = await setup()
    const startedAt = performance.now()
    const audio = new AudioSession(mic, client, sessionId, startedAt, { uplink: { maxQueueMs: 500 } })
    await audio.start('glasses')
    for (let i = 0; i < 3; i++) {
      await wait(100)
      bridge.emitAudio(synthPcm(100))
    }
    // mic dies and comes back 1 s later (what G6's health check will signal)
    audio.timeline.newSegment('mic_lost')
    await wait(1000)
    bridge.emitAudio(synthPcm(100))

    // socket stalls: pretend it's closed for 12 frames, beyond the 5-frame queue
    const realIsOpen = client.isOpen.bind(client)
    client.isOpen = () => false
    for (let i = 0; i < 12; i++) {
      await wait(20)
      bridge.emitAudio(synthPcm(100))
    }
    client.isOpen = realIsOpen
    await audio.stop(1000, 10)
    client.endSession(audio.elapsedMs())
    await wait(80)

    const s = gw!.sessions()[0]
    expect(s.stats.issues).toEqual([]) // every jump is on a segment boundary
    expect(s.gapsReported.map(g => g.reason)).toEqual(['mic_lost', 'network'])
    expect(s.stats.frames).toBe(3 + 1 + 5)
    expect(s.stats.segments.size).toBe(3)
    client.close()
  })
})
