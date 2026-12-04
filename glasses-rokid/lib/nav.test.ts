import { test } from 'node:test'
import assert from 'node:assert/strict'
import { onNavKey } from './nav.ts'
import { initialTaps, onKey } from './taps.ts'
import { EMPTY_VIEW } from './view.ts'

test('swipe forward (ArrowDown) shows the next frame', () => {
  assert.deepEqual(onNavKey(0, 5, 'ArrowDown', true), { index: 1, changed: true, consumed: true })
})

test('swipe backward (ArrowUp) shows the previous frame', () => {
  assert.deepEqual(onNavKey(3, 5, 'ArrowUp', true), { index: 2, changed: true, consumed: true })
})

test('clamped at both ends, no wrap, still consumed so Rokid does not scroll', () => {
  assert.deepEqual(onNavKey(4, 5, 'ArrowDown', true), { index: 4, changed: false, consumed: true })
  assert.deepEqual(onNavKey(0, 5, 'ArrowUp', true), { index: 0, changed: false, consumed: true })
})

test('with DEMO off, arrows are left to Rokid', () => {
  for (const code of ['ArrowDown', 'ArrowUp']) assert.deepEqual(onNavKey(2, 5, code, false), { index: 2, changed: false, consumed: false })
})

test('other keys are not navigation', () => {
  for (const code of ['Enter', 'Backspace', 'GlobalHook', 'Escape']) {
    assert.deepEqual(onNavKey(2, 5, code, true), { index: 2, changed: false, consumed: false }, code)
  }
})

test('a real swipe (GlobalHook, then ArrowDown) moves exactly one frame and leaves the taps alone', () => {
  const ctx = { view: { ...EMPTY_VIEW, cue: 'First customer · 48 hours', focus: 'cue' as const }, phase: 'live' as const }
  const taps = onKey(initialTaps(), 'Enter', 0, ctx).state // cue hidden
  const hook = onKey(taps, 'GlobalHook', 1000, ctx)
  assert.deepEqual(hook.state, taps)
  assert.equal(onNavKey(2, 5, 'GlobalHook', true).index, 2)
  assert.equal(onNavKey(2, 5, 'ArrowDown', true).index, 3)
})

test('an empty frame list never moves', () => {
  assert.deepEqual(onNavKey(0, 0, 'ArrowDown', true), { index: 0, changed: false, consumed: false })
})
