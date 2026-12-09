// Live mode: the connection around the G2 cue rules (lib/live.ts), with a fake socket and clock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LiveSession } from './live.ts'
import type { Clock, SocketHandlers } from './live.ts'
import { decodeAudioFrame } from './g2/audio-frame.ts'

class FakeSocket {
  sent: Array<string | ArrayBuffer> = []
  closed = false
  url: string
  headers: Record<string, string>
  on: SocketHandlers
  constructor(url: string, headers: Record<string, string>, on: SocketHandlers) {
    this.url = url
    this.headers = headers
    this.on = on
  }
  send(d: string | ArrayBuffer) {
    this.sent.push(d)
  }
  close() {
    this.closed = true
    this.on.onClose(1000, '')
  }
  json() {
    return this.sent.filter((d): d is string => typeof d === 'string').map(d => JSON.parse(d))
  }
  frames() {
    return this.sent.filter((d): d is ArrayBuffer => typeof d !== 'string').map(d => decodeAudioFrame(new Uint8Array(d)))
  }
  /** The server sends a message. */
  push(m: Record<string, unknown>) {
    this.on.onMessage(JSON.stringify({ v: 0, msg_id: `srv-${Math.random()}`, ...m }))
  }
}

function setup(extra: { random?: () => number } = {}) {
  let t = 1_000_000
  const timers: Array<{ at: number; fn: () => void; id: number }> = []
  let ids = 0
  const clock: Clock = {
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = ++ids
      timers.push({ at: t + ms, fn, id })
      return id
    },
    clearTimeout: id => {
      const i = timers.findIndex(x => x.id === id)
      if (i >= 0) timers.splice(i, 1)
    },
  }
  const advance = (ms: number) => {
    t += ms
    for (;;) {
      const due = timers.filter(x => x.at <= t).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      timers.splice(timers.indexOf(due), 1)
      due.fn()
    }
  }
  const sockets: FakeSocket[] = []
  let changes = 0
  const live = new LiveSession({
    server: 'wss://speech.example/',
    token: 'tok-123',
    talkId: 'talk-x',
    sessionId: 's1',
    clock,
    openSocket: (url, headers, on) => {
      const s = new FakeSocket(url, headers, on)
      sockets.push(s)
      return s
    },
    onChange: () => changes++,
    random: extra.random ?? (() => 1),
  })
  return { live, sockets, advance, timers, changes: () => changes, last: () => sockets[sockets.length - 1] }
}

const pcm = (ms: number) => new ArrayBuffer((16000 * ms) / 1000 * 2)
const s = { session_id: 's1' }

test('opens /session with the token as a Bearer header and starts the session on open', () => {
  const { live, last } = setup()
  live.start()
  assert.equal(last().url, 'wss://speech.example/session')
  assert.deepEqual(last().headers, { Authorization: 'Bearer tok-123' })
  assert.equal(live.view().status, 'Connecting')
  assert.equal(live.pushAudio(pcm(250)), false) // before the session starts: not part of it
  last().on.onOpen()
  const [start] = last().json()
  assert.equal(start.type, 'session_start')
  assert.equal(start.talk_id, 'talk-x')
  assert.equal(start.session_id, 's1')
  assert.equal(start.mic_source, 'glasses')
  assert.deepEqual(start.audio, { encoding: 's16le', sample_rate: 16000, channels: 1 })
  assert.equal(start.resumed, undefined)
  assert.equal(live.view().status, 'Listening')
  live.pushAudio(pcm(250))
  assert.equal(last().frames()[0].sampleOffset, 0)
})

test('a first connection that fails says "Service offline" and keeps trying', () => {
  const { live, sockets, last, advance } = setup()
  live.start()
  last().on.onClose(null, 'refused')
  assert.equal(live.view().status, 'Service offline')
  assert.equal(live.phase, 'idle') // Rokid's back still closes Subtext
  advance(1000)
  assert.equal(sockets.length, 2)
  last().on.onOpen()
  assert.equal(last().json()[0].resumed, undefined)
  assert.equal(live.view().status, 'Listening')
})

test('sends each recorder chunk as one contract audio frame', () => {
  const { live, last } = setup()
  live.start()
  last().on.onOpen()
  assert.equal(live.pushAudio(pcm(250)), true)
  assert.equal(live.pushAudio(pcm(250)), true)
  const [a, b] = last().frames()
  assert.equal(a.source, 'glasses')
  assert.equal(a.pcm.length, 8000) // 250 ms of 16 kHz s16le
  assert.deepEqual([a.seq, a.segmentId, a.sampleOffset], [0, 0, 0])
  assert.deepEqual([b.seq, b.segmentId, b.sampleOffset], [1, 0, 4000])
  assert.equal(live.audioMs(), 500)
})

test('shows the server cue at the pause, as the G2 rules do', () => {
  const { live, last } = setup()
  live.start()
  last().on.onOpen()
  // As on Railway (card 08): the cue arrives just before its pause_start, without a pause_id.
  last().push({ ...s, type: 'cue_show', cue_id: 'c1', kind: 'next', label: 'NEXT · SLIDE 1', text: 'Intro · presentation companion', sources: [], turn_id: 1, priority: 1, recipient_presenter_id: 'p1' })
  assert.equal(live.view().cue, null)
  last().push({ ...s, type: 'pause_start', pause_id: 'pz-1', turn_id: 1, at_ms: 3200 })
  assert.equal(live.view().label, 'NEXT · SLIDE 1')
  assert.equal(live.view().cue, 'Intro · presentation companion')
  const key = live.contentKey()
  last().push({ ...s, type: 'cue_clear', cue_id: 'c1', reason: 'spoken' })
  assert.equal(live.view().cue, null)
  assert.notEqual(live.contentKey(), key)
  last().push({ ...s, type: 'service_status', state: 'down' })
  assert.equal(live.view().status, 'Cues offline')
})

test('ignores a message it has already seen', () => {
  const { live, last } = setup()
  live.start()
  last().on.onOpen()
  const cue = JSON.stringify({ v: 0, msg_id: 'dup', ...s, type: 'service_status', state: 'degraded' })
  last().on.onMessage(cue)
  last().push({ ...s, type: 'service_status', state: 'ok' })
  last().on.onMessage(cue) // a replay must not undo the newer status
  assert.equal(live.view().status, 'Listening')
})

test('after a drop: Reconnecting, audio dropped not queued, then resumed with a gap and a new segment', () => {
  const { live, sockets, last, advance } = setup()
  live.start()
  last().on.onOpen()
  live.pushAudio(pcm(250))
  last().on.onClose(1006, 'network')
  assert.equal(live.view().status, 'Reconnecting')
  assert.equal(live.pushAudio(pcm(250)), false)
  assert.equal(live.pushAudio(pcm(250)), false)
  assert.equal(sockets.length, 1)
  advance(1000) // first retry after 1 s (random = 1)
  assert.equal(sockets.length, 2)
  last().on.onOpen()
  const [start, gap] = last().json()
  assert.equal(start.type, 'session_start')
  assert.equal(start.session_id, 's1')
  assert.equal(start.resumed, 'reconnect')
  assert.deepEqual([gap.type, gap.from_ms, gap.to_ms, gap.reason], ['capture_gap', 250, 750, 'network'])
  live.pushAudio(pcm(250))
  const [f] = last().frames()
  assert.deepEqual([f.seq, f.segmentId, f.sampleOffset], [1, 1, 12000]) // offset jumps over the dropped 500 ms
  assert.equal(live.view().status, 'Listening')
  assert.equal(live.reconnects, 1)
  assert.equal(live.dropped, 2)
})

test('reconnect delays double up to the cap', () => {
  const { live, sockets, last, advance } = setup()
  live.start()
  const gaps: number[] = []
  for (let i = 0; i < 6; i++) {
    const before = sockets.length
    last().on.onClose(1006, '')
    let waited = 0
    while (sockets.length === before) {
      advance(500)
      waited += 500
    }
    gaps.push(waited)
  }
  assert.deepEqual(gaps, [1000, 2000, 4000, 8000, 15000, 15000])
})

test('End: session_end, "Ended", and the socket closes when the review arrives', () => {
  const { live, last } = setup()
  live.start()
  last().on.onOpen()
  live.pushAudio(pcm(1000))
  live.end()
  const end = last().json().find(m => m.type === 'session_end')
  assert.equal(end.at_ms, 1000)
  assert.equal(live.view().status, 'Ended · review on phone')
  assert.equal(live.phase, 'ended')
  assert.equal(live.pushAudio(pcm(250)), false)
  assert.equal(last().closed, false)
  last().push({ ...s, type: 'session_review', items: [] })
  assert.equal(last().closed, true)
  assert.equal(live.reviewed, true)
  live.end() // a second End sends nothing more
  assert.equal(last().json().filter(m => m.type === 'session_end').length, 1)
})

test('End without a review closes after the grace period, and never reconnects', () => {
  const { live, sockets, last, advance } = setup()
  live.start()
  last().on.onOpen()
  live.end()
  advance(5000)
  assert.equal(last().closed, true)
  advance(60_000)
  assert.equal(sockets.length, 1)
})

test('a dead microphone shows "Mic disconnected" and tells the server', () => {
  const { live, last } = setup()
  live.start()
  last().on.onOpen()
  live.setMic(false, 'recorder unavailable')
  assert.equal(live.view().status, 'Mic disconnected')
  const st = last().json().find(m => m.type === 'capture_status')
  assert.deepEqual([st.state, st.reason], ['broken', 'recorder unavailable'])
  live.setMic(true)
  assert.equal(live.view().status, 'Listening')
  assert.equal(last().json().filter(m => m.type === 'capture_status').at(-1).state, 'resumed')
})

test('dispose: closes, sends session_end once, and stays quiet afterwards', () => {
  const { live, sockets, last, advance, changes } = setup()
  live.start()
  last().on.onOpen()
  live.dispose()
  const n = changes()
  assert.equal(last().json().filter(m => m.type === 'session_end').length, 1)
  assert.equal(last().closed, true)
  advance(60_000)
  assert.equal(sockets.length, 1)
  assert.equal(changes(), n)
})
