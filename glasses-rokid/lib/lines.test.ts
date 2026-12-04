import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_VIEW, STATUS } from './view.ts'
import type { LensView } from './view.ts'
import { NOTHING_HIDDEN, compactLabel, focusOf, lensLines, pageRows, statusText } from './lines.ts'

// Example strings from docs/rokid/step2-lens-spec.md, Part 1.
const v = (over: Partial<LensView>): LensView => ({ ...EMPTY_VIEW, ...over })
const roles = (view: LensView) => lensLines(view).map(l => l.role)
const get = (view: LensView, role: string) => lensLines(view).find(l => l.role === role)

test('the empty view draws nothing', () => {
  assert.deepEqual(lensLines(EMPTY_VIEW), [])
  assert.equal(focusOf(EMPTY_VIEW), null)
})

test('NEXT: label at 60 %, cue at 100 %, in that order', () => {
  const view = v({ label: 'NEXT · SLIDE 6', cue: 'The ask · two introductions', status: STATUS.listening, focus: 'cue' })
  const lines = lensLines(view)
  assert.deepEqual(lines.map(l => [l.role, l.text, l.opacity]), [
    ['label', 'NEXT · SLIDE 6', 60],
    ['cue', 'The ask · two introductions', 100],
    ['status', 'Listening', 40],
  ])
  assert.ok(lines.every(l => !l.check && !l.hidden))
})

test('ANSWER and the other main-line cues draw the same way', () => {
  const cases: Array<[string, string]> = [
    ['ANSWER · SLIDE 5', 'Up to 30 paying customers'],
    ['BACK TO · SLIDE 4', 'Traction · first customer'],
    ['SKIPPED · SLIDE 7', 'Pricing · per clinic'],
    ['YOUR ANSWER · SLIDE 5', 'Up to 30 paying customers'],
    ['DECK · SLIDE 4', 'First customer · 48 hours'], // finish / recover: source only
  ]
  for (const [label, cue] of cases) {
    const view = v({ label, cue, focus: 'cue' })
    assert.deepEqual(roles(view), ['label', 'cue'], label)
    assert.equal(get(view, 'label')!.text, label)
    assert.equal(get(view, 'cue')!.opacity, 100, label)
    assert.equal(get(view, 'cue')!.check, false, label)
  }
})

test('ANSWER with no figure is dimmed so it does not read as a number', () => {
  const view = v({ label: 'ANSWER', cue: 'Margin · no figure in materials', focus: 'cue' })
  assert.equal(get(view, 'cue')!.opacity, 60)
})

test('CHECK cues are flagged for the highlight card', () => {
  const view = v({ label: 'CHECK · SLIDE 4', cue: 'Deck says · 48 hours', focus: 'cue' })
  assert.equal(get(view, 'cue')!.check, true)
  assert.equal(get(view, 'label')!.check, false)
})

test('TIME and HANDOFF sit on the status line; "Time up" is bold', () => {
  const time = v({ label: 'NEXT · SLIDE 6', cue: 'The ask · two introductions', status: '20 s left · move to ask', focus: 'cue' })
  assert.deepEqual(get(time, 'status'), { role: 'status', text: '20 s left · move to ask', full: '20 s left · move to ask', opacity: 40, check: false, bold: false, hidden: false })
  const up = get(v({ status: 'Time up · ask' }), 'status')!
  assert.equal(up.bold, true)
  assert.equal(up.opacity, 60)
  assert.equal(get(v({ status: "You're next · pricing" }), 'status')!.text, "You're next · pricing")
})

test('every STATUS state draws one status line; Mic disconnected is bold', () => {
  for (const text of Object.values(STATUS)) {
    const lines = lensLines(v({ status: text }))
    assert.equal(lines.length, 1, text)
    assert.equal(lines[0].role, 'status')
    assert.equal(lines[0].text, text)
    assert.equal(lines[0].bold, text === STATUS.micLost, text)
  }
})

test('teammate note reads "Sender · text" with the parts kept for styling', () => {
  const view = v({ label: 'DECK · SLIDE 4', cue: 'First customer · 48 hours', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, focus: 'cue' })
  assert.deepEqual(roles(view), ['label', 'cue', 'mate'])
  const mate = get(view, 'mate')!
  assert.equal(mate.text, 'Adhvik · Mention the pilot')
  assert.equal(mate.sender, 'Adhvik')
  assert.equal(mate.body, 'Mention the pilot')
  assert.equal(mate.opacity, 60)
})

test('a note on its own (no AI cue) shows and takes the focus', () => {
  const view = v({ mate: { sender: 'Sam', text: "Slow down, you're rushing" }, status: STATUS.listening, focus: 'mate' })
  assert.deepEqual(roles(view), ['mate', 'status'])
  assert.equal(focusOf(view), 'mate')
})

test('focus on the teammate swaps brightness, as on G2', () => {
  const view = v({ label: 'DECK · SLIDE 4', cue: 'Recurring revenue · $30/month', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, focus: 'mate' })
  assert.equal(get(view, 'cue')!.opacity, 60)
  assert.equal(get(view, 'mate')!.opacity, 100)
})

test('SIM prefixes the status line, or stands alone', () => {
  assert.equal(get(v({ status: STATUS.listening, sim: true }), 'status')!.text, 'SIM · Listening')
  assert.equal(statusText(v({ sim: true })), 'SIM')
  assert.equal(statusText(v({ status: STATUS.listening })), 'Listening')
})

test('hiding the cue hides its label too, and moves the focus to the note', () => {
  const view = v({ label: 'DECK · SLIDE 4', cue: 'First customer · 48 hours', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, status: STATUS.listening, focus: 'cue' })
  const hidden = { cue: true, mate: false }
  const lines = lensLines(view, hidden)
  assert.deepEqual(lines.map(l => [l.role, l.hidden]), [
    ['label', true],
    ['cue', true],
    ['mate', false],
    ['status', false],
  ])
  assert.equal(focusOf(view, hidden), 'mate')
  // The note isn't brightened: there is no showing cue to swap with.
  assert.equal(lines.find(l => l.role === 'mate')!.opacity, 60)
})

test('with everything hidden only the status shows and nothing is in focus', () => {
  const view = v({ label: 'DECK · SLIDE 4', cue: 'First customer · 48 hours', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, status: STATUS.listening, focus: 'cue' })
  const hidden = { cue: true, mate: true }
  assert.deepEqual(lensLines(view, hidden).filter(l => !l.hidden).map(l => l.role), ['status'])
  assert.equal(focusOf(view, hidden), null)
})

test('a label with no cue is still drawn and never hidden', () => {
  const lines = lensLines(v({ label: 'ANSWER', cue: null }), { cue: true, mate: false })
  assert.deepEqual(lines.map(l => [l.role, l.hidden]), [['label', false]])
})

test('blank strings count as empty', () => {
  assert.deepEqual(lensLines(v({ label: ' ', cue: '', status: '  ' })), [])
})

test('the worst-case fixture fits on the Rokid lens unchanged, long note included', () => {
  // LENS_FIXTURES 'worst-case' (glasses-app/src/lens/fixtures.ts).
  const view = v({
    label: 'SPEAKER NOTES · SLIDE 12',
    cue: 'Recurring revenue · $30/month',
    mate: { sender: 'Adhvik', text: 'Mention the Riverside Clinic pilot before you get to pricing' },
    status: '20 s left · move to ask',
    focus: 'cue',
  })
  const lines = lensLines(view)
  assert.equal(get(view, 'label')!.text, 'NOTES · SLIDE 12')
  assert.equal(get(view, 'cue')!.text, 'Recurring revenue · $30/month')
  assert.equal(get(view, 'status')!.text, '20 s left · move to ask')
  const mate = lines.find(l => l.role === 'mate')!
  assert.equal(mate.full, 'Adhvik · Mention the Riverside Clinic pilot before you get to pricing')
  // 15 px sans-serif: the whole note is about 441 px of the 456 px line.
  assert.equal(mate.text, mate.full)
  assert.equal(mate.sender, 'Adhvik')
  assert.equal(mate.body, 'Mention the Riverside Clinic pilot before you get to pricing')
})

test('the too-long fixture keeps its number, and a long sender name is shortened', () => {
  const view = v({
    label: 'SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY',
    cue: 'Paying customers this month · 13, up from 4 in the previous quarter after the pilot',
    mate: { sender: 'Alexandria-Catherine', text: 'Please remember to thank the organisers and the two judges from the morning panel' },
    status: '20 s left · move to the ask and the two introductions',
    focus: 'cue',
  })
  const cue = get(view, 'cue')!.text
  assert.match(cue, /13/)
  assert.ok(cue.length <= 31, cue)
  assert.match(get(view, 'label')!.text, /PARA(GRAPH)? 6/)
  const mate = get(view, 'mate')!
  assert.ok(mate.text.startsWith('Alexandria'), mate.text)
  assert.ok(mate.text.endsWith('…'), mate.text)
  assert.equal(mate.text, `${mate.sender} · ${mate.body}`)
  assert.match(get(view, 'status')!.text, /20 s left/)
})

test('SIM stays in front when the status is shortened', () => {
  const status = get(v({ status: '20 s left · move to the ask and the two introductions and the thanks and the demo', sim: true }), 'status')!
  assert.ok(status.text.startsWith('SIM · '), status.text)
  assert.match(status.text, /20 s left/)
})

test('pageRows: hidden lines are left out, classes carry role, opacity, check and bold', () => {
  const view = v({ label: 'CHECK · SLIDE 4', cue: 'Deck says · 48 hours', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, status: 'Time up · ask', focus: 'cue' })
  const rows = pageRows(lensLines(view))
  assert.deepEqual(rows.map(r => [r.key, r.cls]), [
    ['label', 'label op-60'],
    ['cue', 'cue op-100 check'],
    ['mate', 'mate op-60'],
    ['status', 'status op-60 bold'],
  ])
  const mate = rows[2]
  assert.deepEqual([mate.mate, mate.sender, mate.body], [true, 'Adhvik', 'Mention the pilot'])
  const hidden = pageRows(lensLines(view, { cue: true, mate: false }))
  assert.deepEqual(hidden.map(r => r.key), ['mate', 'status'])
})

test('a CHECK cue is fitted to the narrower highlight card', () => {
  const long = 'Deck says · 48 hours to the first paying customer'
  const plain = get(v({ label: 'DECK · SLIDE 4', cue: long }), 'cue')!.text
  const check = get(v({ label: 'CHECK · SLIDE 4', cue: long }), 'cue')!.text
  assert.ok(check.length <= plain.length, `${check} vs ${plain}`)
  assert.ok(check.length <= 29, check) // (456 − 20 − 4) / 14.45 px
  assert.match(check, /48 (hours|hrs)/)
})

test('labels are always "KIND · REF" (review decision 1)', () => {
  assert.equal(compactLabel('SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY'), 'SCRIPT · PARA 6')
  assert.equal(compactLabel('SPEAKER NOTES · SLIDE 12'), 'NOTES · SLIDE 12')
  assert.equal(compactLabel('NEXT · SLIDE 6'), 'NEXT · SLIDE 6')
  assert.equal(compactLabel('YOUR ANSWER · SLIDE 5'), 'YOUR ANSWER · SLIDE 5')
  assert.equal(compactLabel('ANSWER'), 'ANSWER')
  const label = get(v({ label: 'SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY', cue: 'x' }), 'label')!
  assert.equal(label.text, 'SCRIPT · PARA 6')
})

test('a hidden-lines marker follows the status while anything is hidden (review decision 2)', () => {
  const view = v({ label: 'DECK · SLIDE 4', cue: 'First customer · 48 hours', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, status: STATUS.listening, focus: 'cue' })
  assert.equal(lensLines(view).find(l => l.role === 'status')!.marker, undefined)
  assert.equal(lensLines(view, { cue: true, mate: false }).find(l => l.role === 'status')!.marker, ' · 1 hidden')
  assert.equal(lensLines(view, { cue: true, mate: true }).find(l => l.role === 'status')!.marker, ' · 2 hidden')
  const rows = pageRows(lensLines(view, { cue: true, mate: false }))
  assert.equal(rows.find(r => r.key === 'status')!.marker, ' · 1 hidden')
})

test('with no status line, the marker gets a line of its own', () => {
  const view = v({ label: 'DECK · SLIDE 4', cue: 'Recurring revenue · $30/month', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, focus: 'mate' })
  assert.equal(lensLines(view).find(l => l.role === 'status'), undefined)
  const status = lensLines(view, { cue: false, mate: true }).find(l => l.role === 'status')!
  assert.deepEqual([status.text, status.marker], ['', '1 hidden'])
})

test('the marker is never cut: a long status is shortened instead', () => {
  const status = lensLines(v({ cue: 'x', status: '20 s left · move to the ask and the two introductions and the thanks' }), { cue: true, mate: false }).find(l => l.role === 'status')!
  assert.equal(status.marker, ' · 1 hidden')
  assert.match(status.text, /20 s left/)
})

test('flash draws the status line at full brightness for a moment (review decision 3)', () => {
  const view = v({ cue: 'x', status: STATUS.listening })
  assert.equal(lensLines(view).find(l => l.role === 'status')!.opacity, 40)
  assert.equal(lensLines(view, NOTHING_HIDDEN, { flash: true }).find(l => l.role === 'status')!.opacity, 100)
})
