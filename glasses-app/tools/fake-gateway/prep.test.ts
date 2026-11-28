// The simulated prep rules (section 3 P1): predictable, so screens and demos can rely on them.
import { describe, expect, it } from 'vitest'
import type { SourceUpsert, TranscriptUpdate } from '../../src/contract/events'
import { FakePrep, fakeReview, numberFacts } from './prep'

const src = (source_id: string, revision: number, units: SourceUpsert['units']): SourceUpsert => ({
  v: 0,
  type: 'source_upsert',
  msg_id: `su-${source_id}-${revision}`,
  talk_id: 't',
  source_id,
  revision,
  name: source_id,
  format: 'text',
  units,
})

describe('simulated prep', () => {
  it('reads number facts with their subject', () => {
    expect(numberFacts('Traction: 13 paying customers this month.')).toEqual([{ value: '13', subject: 'paying customers this month' }])
    expect(numberFacts('First customer within 48 hours at $30 per month')).toEqual([]) // one-word subjects are too vague to compare
    expect(numberFacts('It costs $30')).toEqual([])
  })

  it('finds a conflict only across two places, and ignores a replayed revision', () => {
    const p = new FakePrep()
    // Two numbers in the same paragraph are the speaker's own wording, not two sources disagreeing.
    const [, same] = p.receive(src('a', 1, [{ ref: 'para 1', kind: 'paragraph', text: '13 paying customers this month. Also 30 paying customers this month.', readable: true }])) as [unknown, { conflicts: unknown[] }]
    expect(same.conflicts).toHaveLength(0)
    const q = new FakePrep()
    q.receive(src('a', 1, [{ ref: 'slide 3', kind: 'slide', text: '13 paying customers this month', readable: true }]))
    const [, conflicts] = <[unknown, import('../../src/contract/events').ConflictsReport]>q.receive(src('b', 1, [{ ref: 'para 6', kind: 'paragraph', text: '30 paying customers this month', readable: true }]))
    expect(conflicts.conflicts.map(c => c.options.map(o => `${o.value}@${o.source.ref}`))).toEqual([['13@slide 3', '30@para 6']])
    expect(conflicts.simulated).toBe(true)
    expect(q.receive(src('b', 1, []))).toEqual([]) // same revision again: a replay
  })

  it('reports unreadable units and every correction it applied', () => {
    const p = new FakePrep()
    p.receive(src('deck', 1, [{ ref: 'slide 5', kind: 'slide', text: '', readable: false }, { ref: 'slide 6', kind: 'slide', text: 'Pricing is $30 per month for every team.', readable: true }]))
    const [prep] = <[import('../../src/contract/events').PrepResult, unknown]>p.receive({ v: 0, type: 'correction_confirmed', msg_id: 'c', talk_id: 't', correction_id: 'cor-1', point_id: 'pt-deck-slide-6-1', resolution: 'exclude', author: { presenter_id: 'p', via: 'phone' }, confirmed_wall: '' })
    expect(prep.unreadable).toEqual([{ source_id: 'deck', revision: 1, ref: 'slide 5' }])
    expect(prep.applied_corrections).toEqual(['cor-1'])
    expect(prep.sections[0].points).toEqual([])
  })

  it('builds a simulated review from the transcript it sent (newest text per line) and the gaps', () => {
    const t = (id: string, text: string, final: boolean, start: number): TranscriptUpdate => ({ v: 0, type: 'transcript_update', msg_id: id + text, session_id: 's', utterance_id: id, text, final, start_ms: start, end_ms: start + 900, speaker: 'wearer', turn_id: 1 })
    const r = fakeReview('s', [t('u1', 'We signed our first', false, 0), t('u1', 'We signed our first customer in two days.', true, 0), t('u2', 'Does anyone pay?', true, 5000)], [{ v: 0, type: 'capture_gap', msg_id: 'g', session_id: 's', from_ms: 2000, to_ms: 3000, reason: 'network' }], 9000)
    expect(r.transcript.map(l => l.text)).toEqual(['We signed our first customer in two days.', 'Does anyone pay?'])
    expect(r.gaps).toEqual([{ from_ms: 2000, to_ms: 3000, reason: 'network' }])
    expect(r.review.answered_questions[0]).toMatchObject({ at_ms: 5000, utterance_ids: ['u2'] })
    expect(r.simulated).toBe(true)
  })

  it('a capture that broke and never came back is missing audio in the review, not silence', () => {
    const st = (state: 'broken' | 'resumed', at_ms: number) => ({ v: 0 as const, type: 'capture_status' as const, msg_id: `${state}${at_ms}`, session_id: 's', state, at_ms, reason: 'no_audio_after_start' })
    expect(fakeReview('s', [], [], 31_000, [st('broken', 2000)]).gaps).toEqual([{ from_ms: 2000, to_ms: 31_000, reason: 'no_audio_after_start' }])
    const both = fakeReview('s', [], [{ v: 0, type: 'capture_gap', msg_id: 'g', session_id: 's', from_ms: 2000, to_ms: 5000, reason: 'mic_lost' }], 9000, [st('broken', 2500), st('resumed', 4000)])
    expect(both.gaps).toEqual([{ from_ms: 2000, to_ms: 5000, reason: 'mic_lost' }]) // covered by the capture_gap: not twice
    // The same outage reported twice, the second running to the end: one span.
    const overlap = fakeReview('s', [], [{ v: 0, type: 'capture_gap', msg_id: 'g', session_id: 's', from_ms: 30_000, to_ms: 34_000, reason: 'mic_lost' }], 34_400, [st('broken', 31_000)])
    expect(overlap.gaps).toEqual([{ from_ms: 30_000, to_ms: 34_400, reason: 'mic_lost' }])
  })
})
