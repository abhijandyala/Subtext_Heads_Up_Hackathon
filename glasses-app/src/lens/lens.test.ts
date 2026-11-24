import { describe, expect, it } from 'vitest'
import { createFakeBridge } from '../bridge/fake'
import { validatePage } from '../bridge/types'
import { LENS_FIXTURES } from './fixtures'
import { Lens } from './lens'
import { SLOTS, SLOT_ORDER, layoutProblems, lensPage, usableWidth } from './layout'
import { composeFrame } from './renderer'
import { measureText } from './text'
import { EMPTY_VIEW } from './view'

describe('layout', () => {
  it('is a valid page with one capture slot and no overlaps', () => {
    expect(validatePage(lensPage())).toBeNull()
    expect(layoutProblems()).toEqual([])
    expect(SLOT_ORDER.filter(s => SLOTS[s].capture)).toEqual(['status'])
  })

  it('gives every slot exactly one line of height (27 px pitch, 6–21 px ink)', () => {
    for (const s of SLOT_ORDER) {
      expect(SLOTS[s].height).toBeGreaterThanOrEqual(22)
      expect(SLOTS[s].height).toBeLessThan(2 * 27)
    }
  })

  it('separates the teammate line from the cue more than label from cue', () => {
    const labelToCue = SLOTS.cue.y - SLOTS.label.y
    const cueToMate = SLOTS.mate.y - SLOTS.cue.y
    expect(cueToMate).toBeGreaterThan(labelToCue)
  })
})

describe('composeFrame', () => {
  it('renders the PRD example', () => {
    const f = composeFrame(LENS_FIXTURES['prd-example'])
    expect(f.label.text).toBe('DECK · SLIDE 4')
    expect(f.cue.text).toBe('First customer · 48 hours')
    expect(f.mate.text).toBe('Adhvik · Mention the pilot')
    expect(f.status.text).toBe(' ')
  })

  it('never shows a label without its cue', () => {
    expect(composeFrame({ ...EMPTY_VIEW, label: 'DECK · SLIDE 4' }).label.text).toBe(' ')
  })

  it('marks simulated cues on the status line', () => {
    expect(composeFrame({ ...EMPTY_VIEW, sim: true }).status.text).toBe('SIM')
    expect(composeFrame({ ...EMPTY_VIEW, sim: true, status: 'Listening' }).status.text).toBe('SIM · Listening')
  })

  it('brightens the focused line when both content lines are visible', () => {
    const cueFocus = composeFrame(LENS_FIXTURES['prd-example'])
    expect([cueFocus.cue.brightness, cueFocus.mate.brightness]).toEqual([4, 3])
    const mateFocus = composeFrame(LENS_FIXTURES['focus-on-mate'])
    expect([mateFocus.cue.brightness, mateFocus.mate.brightness]).toEqual([3, 4])
  })

  it('fits every fixture into its slot width and keeps the sender', () => {
    for (const [name, view] of Object.entries(LENS_FIXTURES)) {
      const f = composeFrame(view)
      for (const s of SLOT_ORDER) expect(measureText(f[s].text), `${name}.${s}`).toBeLessThanOrEqual(usableWidth(s))
      if (view.mate) expect(f.mate.text.startsWith(`${view.mate.sender} · `), name).toBe(true)
    }
  })
})

describe('Lens', () => {
  it('builds the page and only rewrites slots that changed', async () => {
    const bridge = createFakeBridge()
    const lens = new Lens(bridge)
    expect(await lens.create()).toBe('success')
    lens.show(LENS_FIXTURES['prd-example'])
    await lens.idle()
    const first = bridge.calls.filter(c => c.op === 'setText').length
    expect(first).toBe(4)
    lens.show({ ...LENS_FIXTURES['prd-example'], status: 'Mic disconnected' })
    await lens.idle()
    const writes = bridge.calls.filter(c => c.op === 'setText').slice(first)
    expect(writes).toEqual([expect.objectContaining({ slot: 'status', text: 'Mic disconnected' })])
    expect(bridge.snapshot()).toMatchObject({ cue: 'First customer · 48 hours', status: 'Mic disconnected' })
  })

  it('shows the PRD example at hardware write speed in about four writes', async () => {
    const bridge = createFakeBridge()
    const lens = new Lens(bridge)
    await lens.create()
    bridge.setTextLatencyMs = 83
    const t0 = performance.now()
    lens.show(LENS_FIXTURES['prd-example'])
    await lens.idle()
    const total = performance.now() - t0
    // cue first (~83 ms), whole frame ~4 × 83 ms
    expect(lens.stats.latency.n).toBe(4)
    expect(total).toBeLessThan(4 * 83 + 80)
    expect(bridge.calls.filter(c => c.op === 'setText')[0]).toMatchObject({ slot: 'cue' })
  })
})
