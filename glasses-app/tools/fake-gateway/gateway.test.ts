import { afterEach, describe, expect, it } from 'vitest'
import { encodeAudioFrame, msToSamples } from '../../src/contract/audio-frame'
import type { AdhvikToAbhi, TeammateNote } from '../../src/contract/events'
import { validateInbound, validateMessage } from '../../src/contract/validate'
import { GatewayClient } from '../../src/transport/gateway-client'
import { AudioStats } from './audio-stats'
import { bindMessage, listScenarioFiles, loadScenario } from './scenario'
import { startGateway, type Gateway } from './server'

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const SLOTS = new Set(['label', 'cue', 'mate', 'status', 'focus'])

describe('scenario files', () => {
  const files = listScenarioFiles()

  it('has the G3 scenarios plus the G6 hard-stop scenario', () => {
    expect(files.map(f => f.slice(0, 2))).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'])
  })

  it.each(files)('%s is well-formed', file => {
    const sc = loadScenario(file.slice(0, 2))
    expect(sc.description).not.toBe('')
    for (const line of sc.lines) {
      if (line.kind === 'message') {
        const bound = bindMessage(line.msg, 's-test', 'r1')
        expect(JSON.stringify(bound)).not.toContain('$SESSION')
        if (line.from === 'telegram') {
          expect(bound.type).toBe('teammate_note')
          expect(validateMessage(bound).ok).toBe(true)
        } else {
          const r = validateInbound(bound)
          expect(r.ok ? 'ok' : r.error).toBe('ok')
          if ('text' in bound && 'simulated' in bound) expect(bound.simulated).toBe(true)
        }
      }
      if (line.kind === 'expect') for (const key of Object.keys(line.expect)) expect(SLOTS.has(key)).toBe(true)
    }
  })
})

describe('audio stats', () => {
  const frame = (seq: number, segmentId: number, offsetMs: number) => ({
    source: 'glasses' as const,
    speakerRole: 'unknown' as const,
    direction: null,
    segmentId,
    seq,
    sampleOffset: msToSamples(offsetMs),
    capturedMs: offsetMs,
    pcm: new Uint8Array(3200),
  })

  it('accepts a continuous stream and a reported gap (new segment)', () => {
    const s = new AudioStats()
    s.add(frame(0, 0, 0))
    s.add(frame(1, 0, 100))
    s.add(frame(2, 1, 1500)) // gap of 1.3 s, new segment
    expect(s.issues).toEqual([])
    expect(s.timelineMs).toBe(1600)
    expect(s.audioMs).toBe(300)
    expect(s.leadInMs).toBe(0)
    expect(s.summary()).toContain('gaps=1300ms')
    expect(s.toWav().length).toBe(44 + msToSamples(1600) * 2)
  })

  it('flags missing seq and an offset jump inside a segment', () => {
    const s = new AudioStats()
    s.add(frame(0, 0, 0))
    s.add(frame(2, 0, 300))
    expect(s.issues.map(i => i.kind)).toEqual(['seq_gap', 'offset_jump'])
  })
})

describe('fake gateway ↔ GatewayClient', () => {
  let gw: Gateway | null = null
  const logs: string[] = []
  afterEach(async () => {
    await gw?.close()
    gw = null
    logs.length = 0
  })

  async function connect(opts: Parameters<typeof startGateway>[0]) {
    gw = await startGateway({ ...opts, port: 0, log: l => logs.push(l) })
    const client = new GatewayClient(`ws://localhost:${gw.port}/session`, { acceptTeammateNotes: true, log: () => {} })
    const got: AdhvikToAbhi[] = []
    const notes: TeammateNote[] = []
    client.onMessage(m => got.push(m))
    client.onTeammateNote(n => notes.push(n))
    await client.connect()
    return { client, got, notes }
  }

  it('plays scenario 1 in order when the session starts', async () => {
    const { client, got } = await connect({ port: 0, scenario: '1', speed: 50 })
    const sessionId = client.startSession('talk-demo')
    await wait(250)
    expect(got.map(m => m.type)).toEqual([
      'transcript_update',
      'cue_show',
      'pause_start',
      'pause_end',
      'transcript_update',
      'cue_clear',
    ])
    expect(got.every(m => 'session_id' in m && m.session_id === sessionId)).toBe(true)
    expect(got[1]).toMatchObject({ type: 'cue_show', text: 'First customer · 48 hours', simulated: true })
    client.close()
  })

  it('routes fake Telegram notes separately from Adhvik messages', async () => {
    const { client, got, notes } = await connect({ port: 0, scenario: '2', speed: 50 })
    client.startSession('talk-demo')
    await wait(250)
    expect(notes.map(n => n.text)).toEqual(['Mention the pilot'])
    expect(got.map(m => m.type)).not.toContain('teammate_note')
    expect(got.map(m => m.type)).toContain('note_spoken')
    client.close()
  })

  it('replaying the same scenario twice delivers both runs (unique msg_ids per run)', async () => {
    const { client, got } = await connect({ port: 0, speed: 50 })
    client.startSession('talk-demo')
    await wait(30)
    gw!.play('6')
    await wait(150)
    gw!.play('6')
    await wait(150)
    expect(got.filter(m => m.type === 'pause_start')).toHaveLength(2)
    client.close()
  })

  it('records audio, treats a second End as a no-op, and logs the summary', async () => {
    const { client } = await connect({ port: 0 })
    client.startSession('talk-demo')
    for (let seq = 0; seq < 5; seq++) {
      client.sendAudio(
        encodeAudioFrame(
          { source: 'glasses', speakerRole: 'self', direction: null, segmentId: 0, seq, sampleOffset: seq * 1600, capturedMs: seq * 100 },
          new Uint8Array(3200),
        ),
      )
    }
    client.endSession(500)
    client.endSession(500)
    await wait(80)
    const session = gw!.sessions()[0]
    expect(session.stats.frames).toBe(5)
    expect(session.stats.issues).toEqual([])
    expect(session.received.filter(m => m.type === 'session_end')).toHaveLength(1)
    expect(logs.some(l => l.includes('ended. frames=5 audio=0.5s'))).toBe(true)
    client.close()
  })

  it('reports a stall when audio frames stop arriving', async () => {
    const { client } = await connect({ port: 0, stallMs: 150 })
    client.startSession('talk-demo')
    client.sendAudio(
      encodeAudioFrame(
        { source: 'glasses', speakerRole: 'unknown', direction: null, segmentId: 0, seq: 0, sampleOffset: 0, capturedMs: 0 },
        new Uint8Array(3200),
      ),
    )
    await wait(500)
    expect(logs.some(l => l.includes('AUDIO STALLED'))).toBe(true)
    client.close()
  })

  it('client drops duplicate msg_ids and invalid messages', async () => {
    const { client, got } = await connect({ port: 0 })
    client.startSession('talk-demo')
    await wait(30)
    const ws = [...(gw as unknown as { sessions(): Array<{ ws: { send(d: string): void } }> }).sessions()][0].ws
    const pause = { v: 0, type: 'pause_start', msg_id: 'dup-1', session_id: client.sessionId, pause_id: 'p', at_ms: 1, turn_id: 1 }
    ws.send(JSON.stringify(pause))
    ws.send(JSON.stringify(pause))
    ws.send(JSON.stringify({ ...pause, msg_id: 'bad-1', turn_id: 'one' }))
    await wait(50)
    expect(got.map(m => m.msg_id)).toEqual(['dup-1'])
    client.close()
  })
})
