import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { TalkStore, toConflicts, toPrepResult, type PrepMessage } from '../src/prep/talk-store'
import { allPoints, usableDetails, type RawPoint } from '../src/prep/model'
import { assemble } from '../src/prep/assemble'
import { validateMessage } from '../src/contract'

const fixture = JSON.parse(readFileSync(new URL('../fixtures/demo-talk.json', import.meta.url), 'utf8')) as { messages: PrepMessage[] }

function demo() {
  const store = new TalkStore('talk-demo')
  for (const m of fixture.messages) store.apply(m)
  return store
}

describe('prep', () => {
  it('extracts sections, points and details with references', () => {
    const p = demo().prepared
    expect(p.sections.map(s => s.title)).toEqual(['Problem', 'How it works', 'Customer proof', 'The ask', 'Running a pilot'])
    const first = allPoints(p).find(pt => pt.label === 'First customer')!
    expect(usableDetails(first).map(d => d.text)).toEqual(['48 hours', '$30/month'])
    expect(first.sources[0]).toMatchObject({ source_id: 'deck', revision: 1, ref: 'slide 3' })
    expect(p.unreadable).toEqual([{ source_id: 'deck', revision: 1, ref: 'slide 4' }])
    expect(p.sections.find(s => s.title === 'The ask')!.presenter_id).toBe('p-adhvik')
    expect(p.sections.find(s => s.title === 'Customer proof')!.presenter_id).toBe('p-abhi')
  })

  it('deck titles with line breaks come out on one line', () => {
    // As the AI reads a styled deck: the heading keeps the slide's line break.
    const deck = fixture.messages.find(m => m.type === 'source_upsert' && m.source_id === 'deck') as Extract<PrepMessage, { type: 'source_upsert' }>
    const raw: RawPoint = { source_id: 'deck', revision: 1, unit_ref: 'slide 1', unit_kind: 'slide', section_title: 'WHEN YOU LOSE\nYOUR PLACE', label: 'Skipped\npoint', summary: 'Subtext checks the outline\n for a skipped point.', excerpt: '', details: [], keywords: ['skipped', 'point'], priority: 2 }
    const p = assemble({ talk_id: 'talk-demo', sources: [deck], raw: new Map([['deck', [raw]]]), corrections: [], version: 1 })
    expect(p.sections[0].title).toBe('WHEN YOU LOSE YOUR PLACE')
    expect(allPoints(p)[0]).toMatchObject({ label: 'Skipped point', summary: 'Subtext checks the outline for a skipped point.' })
  })

  it('flags 13 vs 30 paying customers and nothing else', () => {
    const p = demo().prepared
    expect(p.conflicts).toHaveLength(1)
    expect(p.conflicts[0].options.map(o => [o.value, o.source.ref])).toEqual([['13', 'slide 3'], ['30 customers', 'para 1']])
    // Unresolved facts are kept out of live prompts
    const pts = allPoints(p).filter(pt => pt.details.some(d => d.status === 'conflicted'))
    expect(pts.length).toBeGreaterThan(0)
  })

  it('applies a correction and keeps the latest decision', () => {
    const store = demo()
    const id = store.prepared.conflicts[0].conflict_id
    const base = { v: 0 as const, type: 'correction_confirmed' as const, talk_id: 'talk-demo', conflict_id: id, author: { presenter_id: 'p-abhi', via: 'phone' as const } }
    store.apply({ ...base, msg_id: 'c1', correction_id: 'k1', resolution: 'use_option', option_index: 1, confirmed_wall: '2026-11-25T10:00:00Z' })
    // A stale Telegram selection arrives later but was confirmed earlier: ignored
    store.apply({ ...base, msg_id: 'c2', correction_id: 'k0', resolution: 'use_option', option_index: 0, confirmed_wall: '2026-11-25T09:59:00Z', author: { presenter_id: 'p-abhi', via: 'telegram' } })
    const c = store.prepared.conflicts[0]
    expect(c.resolution?.correction_id).toBe('k1')
    const texts = allPoints(store.prepared).flatMap(pt => usableDetails(pt).map(d => d.text))
    expect(texts).toContain('30 customers')
    expect(texts).not.toContain('13')
    // Still listed (the sources still disagree) so the phone can show the decision and Change.
    expect(toConflicts(store.prepared).conflicts.map(x => x.conflict_id)).toEqual([c.conflict_id])
  })

  it('removing a source removes every fact derived from it', () => {
    const store = demo()
    store.apply({ v: 0, type: 'source_remove', msg_id: 'r1', talk_id: 'talk-demo', source_id: 'script' })
    const p = store.prepared
    expect(allPoints(p).flatMap(pt => pt.details).every(d => d.source.source_id === 'deck')).toBe(true)
    expect(allPoints(p).flatMap(pt => pt.sources).every(s => s.source_id === 'deck')).toBe(true)
    expect(p.conflicts).toHaveLength(0)
  })

  it('a new revision retires the old one', () => {
    const store = demo()
    const deck = fixture.messages[1] as Extract<PrepMessage, { type: 'source_upsert' }>
    store.apply({ ...deck, msg_id: 'u2', revision: 2, units: deck.units.map(u => (u.ref === 'slide 3' ? { ...u, text: 'Customer proof: First customer within 72 hours at $30 per month.' } : u)) })
    const first = allPoints(store.prepared).find(pt => pt.label === 'First customer')!
    expect(usableDetails(first).map(d => d.text)).toContain('72 hours')
    expect(first.sources[0].revision).toBe(2)
    store.apply({ ...deck, msg_id: 'u1-late' }) // revision 1 arriving late is ignored
    expect(store.prepared.basis.find(b => b.source_id === 'deck')!.revision).toBe(2)
  })

  it("P6: the speaker's section budgets win; the other sections share what's left", () => {
    const store = demo()
    const talk = fixture.messages.find(m => m.type === 'talk_upsert') as Extract<PrepMessage, { type: 'talk_upsert' }>
    store.apply({ ...talk, msg_id: 't-budget', time_limit_s: 180, section_budgets: [{ title: 'the ask', seconds: 40 }, { title: 'Problem', seconds: 20 }] })
    const by = Object.fromEntries(store.prepared.sections.map(s => [s.title, s.est_duration_s]))
    expect(by['The ask']).toBe(40)
    expect(by['Problem']).toBe(20)
    const total = store.prepared.sections.reduce((a, s) => a + s.est_duration_s, 0)
    expect(Math.abs(total - 180)).toBeLessThanOrEqual(store.prepared.sections.length) // rounding
  })

  it('P6: exact section titles from the phone win over keyword guesses', () => {
    const store = demo()
    const talk = fixture.messages.find(m => m.type === 'talk_upsert') as Extract<PrepMessage, { type: 'talk_upsert' }>
    const titles = store.prepared.sections.map(s => s.title)
    // Adhvik owns only the first section, by its exact title; the rest follow the section before.
    store.apply({ ...talk, msg_id: 't-exact', team: [{ presenter_id: 'p-abhi', name: 'Abhi', sections: [titles[2]] }, { presenter_id: 'p-adhvik', name: 'Adhvik', sections: [titles[0]] }] })
    expect(store.prepared.sections.map(s => s.presenter_id)).toEqual(titles.map((_, i) => (i < 2 ? 'p-adhvik' : 'p-abhi')))
  })

  it('emits contract-valid prep messages', () => {
    const p = demo().prepared
    expect(validateMessage(toPrepResult(p)).ok).toBe(true)
    expect(validateMessage(toConflicts(p)).ok).toBe(true)
  })
})
