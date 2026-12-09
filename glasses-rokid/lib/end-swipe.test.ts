import { test } from 'node:test'
import assert from 'node:assert/strict'
import { END_CONFIRM_MS, onEndSwipe } from './end-swipe.ts'

test('two swipes forward within 3 s end the pitch; one alone only arms it', () => {
  const a = onEndSwipe(null, 'ArrowDown', 1000, 'live')
  assert.deepEqual(a, { armedUntil: 1000 + END_CONFIRM_MS, end: false, consumed: true })
  assert.deepEqual(onEndSwipe(a.armedUntil, 'ArrowDown', 3000, 'live'), { armedUntil: null, end: true, consumed: true })
})

test('the arm runs out after 3 s, and a swipe back cancels it', () => {
  const a = onEndSwipe(null, 'ArrowDown', 0, 'live')
  assert.equal(onEndSwipe(a.armedUntil, 'ArrowDown', END_CONFIRM_MS + 1, 'live').end, false)
  assert.deepEqual(onEndSwipe(a.armedUntil, 'ArrowUp', 100, 'live'), { armedUntil: null, end: false, consumed: true })
  assert.equal(onEndSwipe(a.armedUntil, 'Enter', 100, 'live').armedUntil, a.armedUntil)
})

test('before Start and after End the arrows are Rokid\'s', () => {
  assert.equal(onEndSwipe(null, 'ArrowDown', 0, 'idle').consumed, false)
  assert.equal(onEndSwipe(null, 'ArrowDown', 0, 'ended').consumed, false)
})
