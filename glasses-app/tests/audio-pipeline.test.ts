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

  // Fast health thresholds so these run in well under a second.
  const health = { stallMs: 60, brokenMs: 200, startupGraceMs: 250, rearmEveryMs: 100 }

  it('G6: dead mic → broken once, re-armed, resumed with a reported gap on a new segment', async () => {
    const { bridge, client, mic, sessionId } = await setup()
    const statuses: string[] = []
    const audio = new AudioSession(mic, client, sessionId, performance.now(), {
      health,
      tickMs: 20,
      onStatus: s => statuses.push(s),
      log: () => {},
    })
    await audio.start('glasses')
    for (let i = 0; i < 4; i++) {
      await wait(100) // real-time cadence, so the sample clock matches wall-clock
      bridge.emitAudio(synthPcm(100))
    }
    await wait(500) // frames stop: stalled → broken → re-arms
    expect(audio.status).toBe('mic_disconnected')
    const rearms = bridge.calls.filter(c => c.op === 'startMic').length - 1
    expect(rearms).toBeGreaterThanOrEqual(2)
    for (let i = 0; i < 3; i++) {
      await wait(100)
      bridge.emitAudio(synthPcm(100))
    }
    expect(audio.status).toBe('listening')
    await audio.stop(1000, 10)
    client.endSession(audio.elapsedMs())
    await wait(80)

    expect(statuses).toEqual(['mic_disconnected', 'listening']) // shown once, cleared once
    const s = gw!.sessions()[0]
    const types = s.received.map(m => m.type)
    expect(types.filter(t => t === 'capture_status')).toHaveLength(2)
    const status = s.received.filter(m => m.type === 'capture_status').map(m => (m.type === 'capture_status' ? m.state : ''))
    expect(status).toEqual(['broken', 'resumed'])
    expect(s.gapsReported).toHaveLength(1)
    expect(s.gapsReported[0].reason).toBe('mic_lost')
    expect(s.gapsReported[0].to_ms - s.gapsReported[0].from_ms).toBeGreaterThan(300)
    expect(s.stats.segments.size).toBe(2)
    expect(s.stats.issues).toEqual([])
    client.close()
  })

  it('G6: no audio at all after Start is reported, and the missing lead-in becomes a gap', async () => {
    const { bridge, client, mic, sessionId } = await setup()
    const audio = new AudioSession(mic, client, sessionId, performance.now(), { health, tickMs: 20, log: () => {} })
    await audio.start('glasses')
    await wait(400)
    expect(audio.status).toBe('mic_disconnected')
    bridge.emitAudio(synthPcm(100))
    await audio.stop(1000, 10)
    client.endSession(audio.elapsedMs())
    await wait(80)
    const s = gw!.sessions()[0]
    expect(s.received.find(m => m.type === 'capture_status')).toMatchObject({ state: 'broken', reason: 'no_audio_after_start' })
    expect(s.gapsReported[0]).toMatchObject({ from_ms: 0, reason: 'mic_lost' })
    expect(s.stats.issues).toEqual([])
    client.close()
  })

  it('G6: a closed socket with a working mic is NOT a mic disconnect', async () => {
    const { bridge, client, mic, sessionId } = await setup()
    const statuses: string[] = []
    const audio = new AudioSession(mic, client, sessionId, performance.now(), {
      health,
      tickMs: 20,
      onStatus: s => statuses.push(s),
      log: () => {},
    })
    await audio.start('glasses')
    const realIsOpen = client.isOpen.bind(client)
    client.isOpen = () => false
    for (let i = 0; i < 8; i++) {
      await wait(50)
      bridge.emitAudio(synthPcm(100))
    }
    client.isOpen = realIsOpen
    expect(statuses).toEqual([])
    expect(audio.status).toBe('listening')
    await audio.stop(1000, 10)
    expect(audio.uplink.stats.sent).toBe(8) // buffered, then delivered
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
