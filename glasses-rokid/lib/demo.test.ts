import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEMO_FRAMES } from './demo.ts'
import { lensLines, statusText } from './lines.ts'
import { STATUS } from './view.ts'

test('frame ids are unique', () => {
  const ids = DEMO_FRAMES.map(f => f.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('every frame says why it is there and where it comes from', () => {
  for (const f of DEMO_FRAMES) {
    assert.ok(f.why.trim().length > 0, f.id)
    assert.match(f.source, /^(GLANCE_FRAMES|LENS_FIXTURES) [a-z-]+|^new: /, f.id)
  }
})

test('every main-line cue type in the spec appears at least once', () => {
  const labels = DEMO_FRAMES.map(f => f.view.label ?? '')
  for (const prefix of ['NEXT', 'ANSWER', 'CHECK', 'BACK TO', 'SKIPPED', 'YOUR ANSWER', 'DECK']) {
    assert.ok(labels.some(l => l === prefix || l.startsWith(`${prefix} · `)), prefix)
  }
  assert.ok(DEMO_FRAMES.some(f => f.view.cue?.endsWith('no figure in materials')), 'ANSWER with no figure')
})

test('TIME, HANDOFF, teammate notes and SIM appear', () => {
  const statuses = DEMO_FRAMES.map(f => f.view.status ?? '')
  assert.ok(statuses.some(s => /^\d+ s left · move to /.test(s)), 'TIME')
  assert.ok(statuses.some(s => s.startsWith('Time up · ')), 'Time up')
  assert.ok(statuses.some(s => s.startsWith("You're next · ")), 'HANDOFF')
  assert.ok(DEMO_FRAMES.some(f => f.view.mate && f.view.cue), 'note under a cue')
  assert.ok(DEMO_FRAMES.some(f => f.view.mate && !f.view.cue), 'note on its own')
  assert.ok(DEMO_FRAMES.some(f => f.view.mate && f.view.cue && f.view.focus === 'mate'), 'focus on the note')
  assert.ok(DEMO_FRAMES.some(f => f.view.sim && statusText(f.view) === 'SIM · Listening'), 'SIM')
})

test('every STATUS state appears, alone on the lens', () => {
  for (const text of Object.values(STATUS)) {
    const f = DEMO_FRAMES.find(x => x.view.status === text && !x.view.cue && !x.view.mate && !x.view.label)
    assert.ok(f, text)
  }
})

test('the order: NEXT, ANSWER, CHECK, BACK TO, TIME, teammate, Listening, then the states, then the worst case', () => {
  const at = (id: string) => DEMO_FRAMES.findIndex(f => f.id === id)
  const order = ['next', 'answer', 'check', 'back-to', 'time', 'teammate', 'listening', 'ready', 'connecting', 'service-offline', 'mic-disconnected', 'worst-case']
  for (const id of order) assert.ok(at(id) >= 0, id)
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`)
  assert.equal(DEMO_FRAMES[0].id, 'next')
})

test('Ended is the last frame and the only one in the ended phase', () => {
  const last = DEMO_FRAMES[DEMO_FRAMES.length - 1]
  assert.equal(last.id, 'ended')
  assert.equal(last.view.status, STATUS.ended)
  assert.deepEqual(DEMO_FRAMES.filter(f => f.phase === 'ended').map(f => f.id), ['ended'])
})

test('before-Start frames are idle; everything else is live', () => {
  const idle = DEMO_FRAMES.filter(f => f.phase === 'idle').map(f => f.view.status)
  assert.deepEqual(idle.sort(), [STATUS.offline, STATUS.connecting, STATUS.ready].sort())
})

test('every frame goes through lines.ts, keeps its numbers and fits one line each', () => {
  for (const f of DEMO_FRAMES) {
    const lines = lensLines(f.view)
    assert.ok(lines.length > 0, f.id)
    for (const l of lines) {
      assert.ok(l.text.length > 0, `${f.id} ${l.role}`)
      // A number in the original must survive fitting (spec: never drop a figure).
      for (const n of l.full.match(/\d+/g) ?? []) {
        if (l.role === 'cue') assert.ok(l.text.includes(n), `${f.id}: "${l.text}" lost ${n}`)
      }
    }
  }
})
