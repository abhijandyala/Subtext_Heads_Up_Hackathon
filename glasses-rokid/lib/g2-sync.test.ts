// lib/g2/ holds generated copies of the Even G2 app's cue rules and audio frame format
// (tools/g2-copy.mjs). This fails when an original changed and the copy wasn't regenerated,
// so both glasses always follow the same rules. Fix: `npm run sync-g2`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-ignore: plain .mjs tool, no types
import { FILES, G2, ROKID, copyOf } from '../tools/g2-copy.mjs'

for (const [from, to] of FILES as Array<[string, string]>) {
  test(`lib/g2/${to} matches glasses-app/src/${from}`, () => {
    const want = copyOf(readFileSync(join(G2, from), 'utf8'), from)
    const have = readFileSync(join(ROKID, 'lib', 'g2', to), 'utf8')
    assert.equal(have, want, `lib/g2/${to} is out of date: run npm run sync-g2`)
  })
}

test('the copied model runs here: a cue prepared during speech shows at the pause', async () => {
  const { SessionModel } = await import('./g2/model.ts')
  const m = new SessionModel()
  m.start('s1')
  m.setLink('open')
  const base = { v: 0 as const, session_id: 's1' }
  m.receive({ ...base, type: 'cue_show', msg_id: 'a', cue_id: 'c1', kind: 'next', label: 'NEXT · SLIDE 2', text: 'The problem', sources: [], turn_id: 1, priority: 1, recipient_presenter_id: 'p1' } as any, 0)
  assert.equal(m.view().cue, null)
  m.receive({ ...base, type: 'pause_start', msg_id: 'b', pause_id: 'pz-1', turn_id: 1, at_ms: 1000 } as any, 0)
  assert.equal(m.view().cue, 'The problem')
  assert.equal(m.view().status, 'Listening')
})
