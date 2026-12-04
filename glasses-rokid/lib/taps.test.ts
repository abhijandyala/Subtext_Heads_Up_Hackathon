import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOUBLE_TAP_MS, initialTaps, onKey } from './taps.ts'

test('one tap hides the cue', () => {
  const r = onKey(initialTaps(), 'Enter', 1000)
  assert.equal(r.state.visible, false)
  assert.equal(r.action, 'hide')
  assert.equal(r.consumed, true)
})

test('a double tap ends with the cue showing, even if it was showing before', () => {
  const a = onKey(initialTaps(true), 'Enter', 1000)
  const b = onKey(a.state, 'Enter', 1000 + DOUBLE_TAP_MS - 50)
  assert.equal(b.state.visible, true)
  assert.equal(b.action, 'show')
})

test('a double tap brings a hidden cue back', () => {
  const hidden = onKey(initialTaps(true), 'Enter', 0).state
  const a = onKey(hidden, 'Enter', 5000)
  const b = onKey(a.state, 'Enter', 5200)
  assert.equal(b.state.visible, true)
})

test('two slow taps are two single taps: the cue stays hidden', () => {
  const a = onKey(initialTaps(true), 'Enter', 1000)
  const b = onKey(a.state, 'Enter', 1000 + DOUBLE_TAP_MS + 1)
  assert.equal(b.state.visible, false)
  assert.equal(b.action, 'none')
})

test('a third quick tap starts over and hides again', () => {
  const a = onKey(initialTaps(true), 'Enter', 0)
  const b = onKey(a.state, 'Enter', 100)
  const c = onKey(b.state, 'Enter', 200)
  assert.equal(c.state.visible, false)
  assert.equal(c.action, 'hide')
})

test('the temple button always shows the cue', () => {
  const hidden = onKey(initialTaps(true), 'Enter', 0).state
  const r = onKey(hidden, 'GlobalHook', 10)
  assert.equal(r.state.visible, true)
  assert.equal(r.action, 'show')
})

test('other keys are left to Rokid (back, arrows)', () => {
  for (const code of ['Backspace', 'ArrowUp', 'ArrowDown']) {
    const r = onKey(initialTaps(true), code, 0)
    assert.equal(r.consumed, false)
    assert.equal(r.state.visible, true)
  }
})
