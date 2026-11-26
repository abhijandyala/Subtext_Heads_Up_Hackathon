import { describe, expect, it } from 'vitest'
import { decodeAudioFrame } from '../contract/audio-frame'
import type { AbhiToAdhvik } from '../contract/events'
import { validateMessage } from '../contract/validate'
import { synthPcm } from './pcm'
import { AudioTimeline } from './timeline'
import { AudioUplink, type UplinkSink } from './uplink'

class FakeSink implements UplinkSink {
  open = true
  bufferedAmount = 0
  /** Everything sent, in order: decoded frames and JSON messages. */
  out: Array<{ kind: 'audio'; seq: number; segment: number; offset: number } | { kind: 'json'; msg: AbhiToAdhvik }> = []
  private id = 0
  isOpen = () => this.open
  nextId = () => `t-${++this.id}`
  send(msg: AbhiToAdhvik) {
    if (!this.open) return false
    const check = validateMessage(msg)
    if (!check.ok) throw new Error(check.error)
    this.out.push({ kind: 'json', msg })
    return true
  }
  sendAudio(bytes: Uint8Array) {
    if (!this.open) return false
    const f = decodeAudioFrame(bytes)
    this.out.push({ kind: 'audio', seq: f.seq, segment: f.segmentId, offset: f.sampleOffset })
    return true
  }
  frames() {
    return this.out.filter((o): o is Extract<typeof o, { kind: 'audio' }> => o.kind === 'audio')
  }
  gaps() {
    return this.out.flatMap(o => (o.kind === 'json' && o.msg.type === 'capture_gap' ? [o.msg] : []))
  }
}

const meta = { source: 'glasses' as const, speakerRole: 'unknown' as const, direction: null }
const T0 = 0

function feed(uplink: AudioUplink, tl: AudioTimeline, count: number, startAt: number, every = 100) {
  for (let i = 0; i < count; i++) {
    const pcm = synthPcm(100)
    uplink.enqueueFrame(tl.place(pcm, startAt + i * every), pcm, meta)
  }
}

describe('AudioUplink', () => {
  it('sends frames in order with contiguous seq and offsets', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    const up = new AudioUplink(sink, 's-1')
    feed(up, tl, 20, 100)
    const f = sink.frames()
    expect(f.map(x => x.seq)).toEqual([...Array(20).keys()])
    expect(f.every((x, i) => x.offset === i * 1600 && x.segment === 0)).toBe(true)
    expect(up.stats).toMatchObject({ sent: 20, dropped: 0, queued: 0 })
  })

  it('holds frames while the socket buffer is full, then sends them in order', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    const up = new AudioUplink(sink, 's-1', { maxBufferedBytes: 10_000 })
    sink.bufferedAmount = 50_000
    feed(up, tl, 5, 100)
    expect(sink.frames()).toHaveLength(0)
    expect(up.stats.queued).toBe(5)
    sink.bufferedAmount = 0
    up.flush()
    expect(sink.frames().map(x => x.seq)).toEqual([0, 1, 2, 3, 4])
  })

  it('buffers while the socket is closed and loses nothing within the limit', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    const up = new AudioUplink(sink, 's-1', { maxQueueMs: 10_000 })
    feed(up, tl, 5, 100)
    sink.open = false
    feed(up, tl, 30, 600) // 3 s offline
    sink.open = true
    up.flush()
    expect(sink.frames()).toHaveLength(35)
    expect(sink.gaps()).toHaveLength(0)
    expect(sink.frames().every((x, i) => x.offset === i * 1600)).toBe(true)
  })

  it('drops the oldest audio beyond the limit and reports it before the next frame', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    const up = new AudioUplink(sink, 's-1', { maxQueueMs: 1000 }) // 10 frames
    feed(up, tl, 3, 100) // sent: 0–300 ms
    sink.open = false
    feed(up, tl, 25, 400) // 300–2800 ms queued; only the newest 10 survive
    sink.open = true
    up.flush()

    expect(up.stats.dropped).toBe(15)
    const gaps = sink.gaps()
    expect(gaps).toEqual([expect.objectContaining({ from_ms: 300, to_ms: 1800, reason: 'network' })])
    // the gap is reported right before the first surviving frame, which starts a new segment
    const gapIndex = sink.out.findIndex(o => o.kind === 'json')
    const next = sink.out[gapIndex + 1]
    expect(next).toMatchObject({ kind: 'audio', segment: 1, offset: 1800 * 16 })
    // seq stays contiguous for everything actually sent
    expect(sink.frames().map(x => x.seq)).toEqual([...Array(13).keys()])
  })

  it('reports timeline gaps before the audio that follows, on a new segment', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    const up = new AudioUplink(sink, 's-1')
    feed(up, tl, 3, 100)
    tl.newSegment('mic_lost')
    feed(up, tl, 2, 2100)
    const kinds = sink.out.map(o => (o.kind === 'audio' ? `a${o.segment}` : o.msg.type))
    expect(kinds).toEqual(['a0', 'a0', 'a0', 'capture_gap', 'a1', 'a1'])
    expect(sink.gaps()[0]).toMatchObject({ from_ms: 300, to_ms: 2000, reason: 'mic_lost' })
  })

  it('keeps control messages in order with audio and drains fully', async () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    const up = new AudioUplink(sink, 's-1')
    sink.open = false
    feed(up, tl, 2, 100)
    up.enqueueControl({ v: 0, type: 'capture_status', msg_id: 'x', session_id: 's-1', state: 'ok', at_ms: 200 })
    feed(up, tl, 1, 300)
    expect(await up.drain(50, 5)).toBe(false) // closed: cannot drain
    sink.open = true
    expect(await up.drain(50, 5)).toBe(true)
    const kinds = sink.out.map(o => (o.kind === 'audio' ? 'audio' : o.msg.type))
    expect(kinds).toEqual(['audio', 'audio', 'capture_status', 'audio'])
  })
})

describe('AudioUplink across a dropped socket (G17)', () => {
  it('resends the last 2 s with original seq, before frames queued during the outage', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    let now = 0
    const up = new AudioUplink(sink, 's-1', { now: () => now })
    for (let i = 0; i < 30; i++) {
      now = 100 + i * 100
      const pcm = synthPcm(100)
      up.enqueueFrame(tl.place(pcm, now), pcm, meta)
    }
    sink.open = false // the socket dies; frames 25..29 might not have arrived
    for (let i = 30; i < 40; i++) {
      now = 100 + i * 100
      const pcm = synthPcm(100)
      up.enqueueFrame(tl.place(pcm, now), pcm, meta)
    }
    expect(sink.frames()).toHaveLength(30)
    sink.open = true
    up.socketReopened()
    const seqs = sink.frames().slice(30).map(f => f.seq)
    // frames sent in the 2 s before the socket died (sent at 1000..3000 ms = seq 9..29)
    // again, then the 10 queued during the outage
    expect(seqs).toEqual([...Array(21).keys()].map(i => i + 9).concat([...Array(10).keys()].map(i => i + 30)))
    expect(up.stats).toMatchObject({ resent: 21, dropped: 0, gapsReported: 0 })
  })

  it('continues numbering after an app restart', () => {
    const sink = new FakeSink()
    const tl = new AudioTimeline(T0)
    tl.resumeAt(5000, 2, 'app_restarted')
    const up = new AudioUplink(sink, 's-1')
    up.resumeFrom(150, 2)
    const pcm = synthPcm(100)
    const placement = tl.place(pcm, 9000)
    up.enqueueFrame(placement, pcm, meta)
    expect(placement).toMatchObject({ segmentId: 3, gap: { fromMs: 5000, toMs: 8900, reason: 'app_restarted' } })
    expect(sink.gaps()[0]).toMatchObject({ from_ms: 5000, to_ms: 8900, reason: 'app_restarted' })
    expect(sink.frames()[0]).toMatchObject({ seq: 150, segment: 3 })
  })
})
