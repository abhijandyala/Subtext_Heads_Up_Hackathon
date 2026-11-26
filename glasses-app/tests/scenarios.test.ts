// G12/G14 done-when (unit half): replay scenarios 1–6 and 9 through the session model on
// their own timeline and check every `expect` line. The same files drive the
// simulator replay (npm run lens:scenarios) and the G18 harness.
import { describe, expect, it } from 'vitest'
import type { AdhvikToAbhi, TeammateNote } from '../src/contract/events'
import type { LensView } from '../src/lens/view'
import { SessionModel } from '../src/session/model'
import { bindMessage, listScenarioFiles, loadScenario, type Expectation } from '../tools/fake-gateway/scenario'

/** The lens slots as scenario files describe them (mate = "Sender · text"). */
export function viewAsExpectation(v: LensView): Required<Expectation> {
  return {
    label: v.cue ? v.label : null,
    cue: v.cue,
    mate: v.mate ? `${v.mate.sender} · ${v.mate.text}` : null,
    status: v.status,
    focus: v.focus,
  }
}

function replay(ref: string) {
  const sc = loadScenario(ref)
  const m = new SessionModel({ wearerPresenterId: 'p-abhi' })
  m.setLink('open')
  m.start('s-replay')
  const results: Array<{ t: number; expect: Expectation; got: Expectation; note?: string }> = []
  for (const line of sc.lines) {
    if (line.kind === 'message') {
      const msg = bindMessage(line.msg, 's-replay', 'r1')
      if (msg.type === 'teammate_note') m.receiveNote(msg as TeammateNote, line.t_ms)
      else m.receive(msg as AdhvikToAbhi, line.t_ms)
    } else if (line.kind === 'gesture') {
      if (line.gesture === 'click') m.dismiss(line.t_ms)
      if (line.gesture === 'double_click') m.recall(line.t_ms)
    } else if (line.kind === 'expect') {
      const all = viewAsExpectation(m.view())
      const got = Object.fromEntries(Object.keys(line.expect).map(k => [k, all[k as keyof Expectation]]))
      results.push({ t: line.t_ms, expect: line.expect, got, note: line.note })
    }
  }
  return { sc, results }
}

// Every scenario with expect lines and no dev remote-control or outage
// (07/08 are mic tests; 10 needs a real socket: tests/network-loss.test.ts
// and the simulator run).
const CUE_SCENARIOS = listScenarioFiles().filter(f => {
  const lines = loadScenario(f.slice(0, 2)).lines
  return lines.some(l => l.kind === 'expect') && !lines.some(l => l.kind === 'dev' || l.kind === 'outage')
})

describe('cue and gesture scenarios through the session model', () => {
  it('covers 1–6 and 9', () => expect(CUE_SCENARIOS.map(f => f.slice(0, 2))).toEqual(['01', '02', '03', '04', '05', '06', '09']))
  for (const file of CUE_SCENARIOS) {
    it(file, () => {
      const { results } = replay(file.slice(0, 2))
      expect(results.length).toBeGreaterThan(0)
      for (const r of results) expect({ t: r.t, ...r.got }, r.note).toEqual({ t: r.t, ...r.expect })
    })
  }
})
