import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHUNK_BYTES, Replayer } from './replay.ts'
import type { Clock } from './live.ts'

test('streams 8,000-byte chunks every 250 ms, a short last chunk, then done', () => {
  let t = 0
  const timers: Array<{ at: number; fn: () => void }> = []
  const clock: Clock = { now: () => t, setTimeout: (fn, ms) => timers.push({ at: t + ms, fn }), clearTimeout: () => {} }
  const got: Array<[number, number]> = []
  let doneAt = -1
  new Replayer(clock).play(new ArrayBuffer(CHUNK_BYTES * 2 + 100), c => got.push([t, c.byteLength]), () => (doneAt = t))
  while (timers.length) {
    timers.sort((a, b) => a.at - b.at)
    const x = timers.shift()!
    t = x.at
    x.fn()
  }
  assert.deepEqual(got, [[250, 8000], [500, 8000], [750, 100]])
  assert.equal(doneAt, 1000)
})
