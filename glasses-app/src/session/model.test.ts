import { describe, expect, it } from 'vitest'
import type { CueShow, CueUpdate, PauseEnd, PauseStart, TeammateNote, TranscriptUpdate } from '../contract/events'
import { validateMessage } from '../contract/validate'
import { deriveView, STATUS } from './derive'
import { REPEAT_COOLDOWN_MS, SessionModel } from './model'
import { isVisibleCue } from './state'

const S = 's-test'
let n = 0
const id = () => `m${++n}`

function cue(cue_id: string, over: Partial<CueShow> = {}): CueShow {
  return {
    v: 0,
    type: 'cue_show',
    msg_id: id(),
    session_id: S,
    cue_id,
    kind: 'finish',
    label: 'DECK · SLIDE 4',
    text: `text of ${cue_id}`,
    sources: [{ source_id: 'deck', revision: 1, ref: 'slide 4' }],
    turn_id: 1,
    recipient_presenter_id: 'p-abhi',
    priority: 5,
    ...over,
  }
}
const update = (cue_id: string, over: Partial<CueShow> = {}): CueUpdate => ({ ...cue(cue_id, over), type: 'cue_update' })
const pause = (pause_id: string, turn_id = 1, at_ms = 0): PauseStart => ({ v: 0, type: 'pause_start', msg_id: id(), session_id: S, pause_id, at_ms, turn_id })
const pauseEnd = (pause_id: string, at_ms = 0): PauseEnd => ({ v: 0, type: 'pause_end', msg_id: id(), session_id: S, pause_id, at_ms })
const speech = (turn_id: number, speaker: TranscriptUpdate['speaker'] = 'wearer'): TranscriptUpdate => ({
  v: 0,
  type: 'transcript_update',
  msg_id: id(),
  session_id: S,
  utterance_id: id(),
  text: 'words',
  final: false,
  start_ms: 0,
  end_ms: 1,
  speaker,
  turn_id,
})
const clear = (cue_id: string, reason: 'spoken' | 'stale' | 'superseded' | 'expired' = 'spoken') => ({ v: 0 as const, type: 'cue_clear' as const, msg_id: id(), session_id: S, cue_id, reason })
function note(note_id: string, text = 'Mention the pilot', revision = 1, over: Partial<TeammateNote> = {}): TeammateNote {
  return {
    v: 0,
    type: 'teammate_note',
    msg_id: id(),
    session_id: S,
    note_id,
    revision,
    sender: { presenter_id: 'p-adhvik', name: 'Adhvik' },
    recipient_presenter_id: 'p-abhi',
    text,
    sent_wall: '2026-11-24T00:00:00Z',
    ...over,
  }
}
const spoken = (note_id: string) => ({ v: 0 as const, type: 'note_spoken' as const, msg_id: id(), session_id: S, note_id, evidence_utterance_id: 'u' })

function live(opts = {}) {
  const m = new SessionModel({ wearerPresenterId: 'p-abhi', ...opts })
  m.setLink('open')
  m.start(S)
  m.receive(speech(1), 0)
  return m
}

describe('test message factories', () => {
  it('produce valid contract messages', () => {
    for (const msg of [cue('c'), update('c'), pause('p'), pauseEnd('p'), speech(1), clear('c'), note('n'), spoken('n')])
      expect(validateMessage(msg).ok ? 'ok' : (validateMessage(msg) as { error: string }).error).toBe('ok')
  })
})

describe('G11 session lifecycle and derivation', () => {
  it('goes idle → armed → live → ended, and End twice is one end', () => {
    const m = new SessionModel()
    expect(m.state.phase).toBe('idle')
    m.start(S)
    expect(m.state.phase).toBe('armed')
    expect(m.view().status).toBe(STATUS.reconnecting) // link not open yet
    m.setLink('open')
    expect(m.view().status).toBe(STATUS.listening)
    m.receive(speech(1), 0)
    expect(m.state.phase).toBe('live')
    expect(m.end(10)).toHaveLength(1)
    expect(m.end(20)).toHaveLength(0)
    expect(m.view()).toMatchObject({ cue: null, mate: null, status: STATUS.ended })
  })

  it('a pause also means live (Adhvik only reports pauses after speech)', () => {
    const m = new SessionModel()
    m.start(S)
    m.receive(pause('p1'), 0)
    expect(m.state.phase).toBe('live')
  })

  it('ignores everything before Start, after End, and for other sessions', () => {
    const m = new SessionModel()
    expect(m.receive(cue('c1'), 0)[0].type).toBe('ignored')
    m.start(S)
    expect(m.receive({ ...cue('c2'), session_id: 'other' }, 0)[0].type).toBe('ignored')
    m.end(0)
    expect(m.receive(pause('p1'), 0)[0].type).toBe('ignored')
    expect(m.state.cues).toHaveLength(0)
  })

  it('the view is a pure function of the state (no hidden render state)', () => {
    const m = live()
    m.setLink('open')
    m.receiveNote(note('n1'), 0)
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 100)
    m.dismiss(200)
    m.recall(300)
    const snap = m.snapshot()
    expect(deriveView(JSON.parse(JSON.stringify(snap)))).toEqual(m.view())
    // and the snapshot is a copy, not a live reference
    snap.cues[0].text = 'mutated'
    expect(m.view().cue).toBe('text of c1')
  })

  it('at most one cue is visible per line after any sequence', () => {
    const m = live()
    for (let i = 0; i < 40; i++) {
      m.receive(cue(`c${i}`, { priority: i % 7, kind: i % 5 === 0 ? 'timing' : 'finish' }), i * 10)
      if (i % 3 === 0) m.receive(pause(`p${i}`), i * 10)
      if (i % 4 === 0) m.dismiss(i * 10)
      if (i % 6 === 0) m.recall(i * 10)
      for (const line of ['main', 'status'] as const) expect(m.state.cues.filter(c => c.line === line && isVisibleCue(c)).length).toBeLessThanOrEqual(1)
    }
  })

  it('status priority: mic > network > service > timing > Listening', () => {
    const m = live()
    m.setLink('open')
    m.receive(cue('t', { kind: 'timing', text: '20 s left' }), 0)
    m.receive(pause('p1'), 0)
    expect(m.view().status).toBe('20 s left')
    m.receive({ v: 0, type: 'service_status', msg_id: id(), session_id: S, state: 'degraded' }, 0)
    expect(m.view().status).toBe(STATUS.cuesDegraded)
    m.setLink('closed')
    expect(m.view().status).toBe(STATUS.reconnecting)
    m.setCapture('mic_disconnected')
    expect(m.view().status).toBe(STATUS.micLost)
  })

  it('idle status follows the connection', () => {
    const m = new SessionModel()
    expect(m.view().status).toBe(STATUS.connecting)
    m.setLink('open')
    expect(m.view().status).toBe(STATUS.ready)
    m.setLink('error')
    expect(m.view().status).toBe(STATUS.offline)
  })
})

describe('G12 rule 1: cues wait for a pause', () => {
  it('holds a cue during speech and shows it at pause_start', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    expect(m.view().cue).toBeNull()
    m.receive(pause('p1'), 10)
    expect(m.view()).toMatchObject({ label: 'DECK · SLIDE 4', cue: 'text of c1', focus: 'cue' })
  })

  it('a cue arriving while the pause is open shows at once', () => {
    const m = live()
    m.receive(pause('p1'), 0)
    m.receive(cue('c1'), 10)
    expect(m.view().cue).toBe('text of c1')
  })

  it('a cue for a specific pause shows only in that pause, and goes stale when it ends', () => {
    const m = live()
    m.receive(cue('c1', { pause_id: 'p2' }), 0)
    m.receive(pause('p1'), 0)
    expect(m.view().cue).toBeNull()
    m.receive(pauseEnd('p1'), 0)
    m.receive(pause('p2'), 0)
    expect(m.view().cue).toBe('text of c1')
    // c1 holds the line, so c2 (same priority) waits and misses its pause
    m.receive(cue('c2', { pause_id: 'p2' }), 0)
    m.receive(pauseEnd('p2'), 0)
    expect(m.state.cues.find(c => c.cue_id === 'c2')?.state).toBe('stale')
    m.receive(cue('c3', { pause_id: 'p2' }), 0)
    expect(m.state.cues.find(c => c.cue_id === 'c3')?.state).toBe('stale')
  })

  it('after a clear during speech, the next cue still waits for a pause', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(cue('c2'), 0)
    m.receive(clear('c1'), 0)
    expect(m.view().cue).toBeNull()
    m.receive(pause('p2'), 0)
    expect(m.view().cue).toBe('text of c2')
  })
})

describe('G12 rule 2: a shown cue persists', () => {
  it('stays through pause_end and speech in the same turn', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(speech(1), 0)
    expect(m.view().cue).toBe('text of c1')
  })

  it('only cue_clear removes it, for any reason', () => {
    for (const reason of ['spoken', 'stale', 'superseded', 'expired'] as const) {
      const m = live()
      m.receive(cue('c1'), 0)
      m.receive(pause('p1'), 0)
      m.receive(clear('c1', reason), 0)
      expect(m.view().cue).toBeNull()
      expect(m.state.cues[0]).toMatchObject({ state: 'cleared', reason })
    }
  })

  it('an equal-priority newcomer waits; a higher priority one takes the line', () => {
    const m = live()
    m.receive(cue('c1', { priority: 5 }), 0)
    m.receive(pause('p1'), 0)
    m.receive(cue('c2', { priority: 5, text: 'two' }), 0)
    expect(m.view().cue).toBe('text of c1')
    m.receive(cue('c3', { priority: 8, text: 'three' }), 0)
    expect(m.view().cue).toBe('three')
    // the displaced cue waits, and the waiting one shows once the line frees
    m.receive(clear('c3'), 0)
    expect(m.view().cue).toBe('two')
  })

  it('picks the highest priority among waiting cues at a pause', () => {
    const m = live()
    m.receive(cue('c1', { priority: 3, text: 'low' }), 0)
    m.receive(cue('c2', { priority: 9, text: 'high' }), 0)
    m.receive(cue('c3', { priority: 9, text: 'high newer' }), 0)
    m.receive(pause('p1'), 0)
    expect(m.view().cue).toBe('high newer')
  })
})

describe('G12 rule 3: stale guard', () => {
  it('drops a late cue from an older turn, even with higher priority', () => {
    const m = live()
    m.receive(speech(2, 'other'), 0)
    m.receive(cue('c2', { turn_id: 2, text: 'answer' }), 0)
    m.receive(pause('p1', 2), 0)
    m.receive(cue('late', { turn_id: 1, priority: 10, text: 'old' }), 0)
    expect(m.view().cue).toBe('answer')
    expect(m.state.cues.find(c => c.cue_id === 'late')?.state).toBe('stale')
  })

  it('a waiting cue goes stale when a new turn starts', () => {
    const m = live()
    m.receive(cue('c1', { turn_id: 1 }), 0)
    m.receive(speech(2, 'other'), 0)
    expect(m.state.cues[0].state).toBe('stale')
    m.receive(pause('p1', 2), 0)
    expect(m.view().cue).toBeNull()
  })

  it('a cue on the lens from an older turn leaves at the next pause, not during speech', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1', 1), 0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(speech(2, 'other'), 0)
    expect(m.view().cue).toBe('text of c1')
    m.receive(pause('p2', 2), 0)
    expect(m.view().cue).toBeNull()
  })

  it('timing cues are not tied to turns', () => {
    const m = live()
    m.receive(cue('t', { kind: 'timing', text: '20 s left', turn_id: 1 }), 0)
    m.receive(speech(2, 'other'), 0)
    m.receive(pause('p1', 2), 0)
    expect(m.view().status).toBe('20 s left')
  })

  it('an older source revision or a removed source retires cues, even on the lens', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    expect(m.view().cue).toBe('text of c1')
    m.setSources({ deck: { revision: 2 } }, 0)
    expect(m.view().cue).toBeNull()
    m.receive(cue('c2', { sources: [{ source_id: 'deck', revision: 1, ref: 'slide 4' }] }), 0)
    expect(m.view().cue).toBeNull()
    m.receive(cue('c3', { text: 'fresh', sources: [{ source_id: 'deck', revision: 2, ref: 'slide 4' }] }), 0)
    expect(m.view().cue).toBe('fresh')
    m.setSources({ deck: { revision: 2, removed: true } }, 0)
    expect(m.view().cue).toBeNull()
  })

  it('cues for another presenter never take the lens', () => {
    const m = live()
    m.receive(cue('c1', { recipient_presenter_id: 'p-adhvik' }), 0)
    m.receive(pause('p1'), 0)
    expect(m.view().cue).toBeNull()
  })

  it('an update or clear after a cue is finished changes nothing', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.receive(clear('c1'), 0)
    expect(m.receive(update('c1', { text: 'zombie' }), 0)[0].type).toBe('ignored')
    expect(m.receive(clear('c1'), 0)[0].type).toBe('ignored')
    expect(m.view().cue).toBeNull()
  })
})

describe('G12 rule 4: dismissed stays hidden for the rest of the pause', () => {
  it('a cue_update right after a tap does not reopen it (PRD: 1.2 s / 1.3 s)', () => {
    const m = live()
    m.receive(cue('c1', { text: 'First customer · 48 hours' }), 0)
    m.receive(pause('p1'), 1000)
    const tap = m.dismiss(1200)
    expect(tap[0]).toMatchObject({ type: 'dismissed', target: 'cue', id: 'c1' })
    m.receive(update('c1', { text: 'First paid customer · 48 hours' }), 1300)
    expect(m.view().cue).toBeNull()
    // but the hidden cue now carries the newest text, for recall
    m.recall(1400)
    expect(m.view().cue).toBe('First paid customer · 48 hours')
  })

  it('a tap never marks the cue as spoken', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    expect(m.state.cues[0].state).toBe('dismissed')
    expect(m.state.cues[0].reason).toBeNull()
  })

  it('a tap does not pull the next waiting cue onto the lens in the same pause', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(cue('c2', { priority: 1, text: 'two' }), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    expect(m.view().cue).toBeNull()
    m.receive(pauseEnd('p1'), 0)
    m.receive(pause('p2'), 0)
    expect(m.view().cue).toBe('two')
  })
})

describe('G12 rule 5: later pauses and the repeat cooldown', () => {
  it('a hidden cue does not come back by itself at the next pause', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(pause('p2'), 60_000)
    expect(m.view().cue).toBeNull()
  })

  it('an update after the pause re-offers the idea at the next pause', () => {
    const m = live()
    m.receive(cue('c1', { text: 'First customer · 48 hours' }), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(100)
    m.receive(pauseEnd('p1'), 200)
    m.receive(update('c1', { text: 'First paid customer · 48 hours' }), 300)
    expect(m.view().cue).toBeNull()
    m.receive(pause('p2'), 400)
    expect(m.view().cue).toBe('First paid customer · 48 hours')
  })

  it('an identical prompt waits out the cooldown after it was last visible', () => {
    const m = live()
    m.receive(cue('c1', { text: 'Same thing' }), 0)
    m.receive(pause('p1'), 0)
    m.receive(clear('c1'), 1000)
    m.receive(pauseEnd('p1'), 1000)
    m.receive(cue('c2', { text: 'Same thing' }), 2000)
    m.receive(pause('p2'), 5000)
    expect(m.view().cue).toBeNull()
    m.receive(pauseEnd('p2'), 6000)
    m.receive(pause('p3'), 1000 + REPEAT_COOLDOWN_MS)
    expect(m.view().cue).toBe('Same thing')
  })

  it('the same text from a different cue_id never shows twice at once', () => {
    const m = live()
    m.receive(cue('c1', { text: 'Same', priority: 3 }), 0)
    m.receive(pause('p1'), 0)
    m.receive(cue('c2', { text: 'Same', priority: 9 }), 0)
    expect(m.state.cues.find(c => c.cue_id === 'c2')?.state).toBe('pending')
    expect(m.view().cue).toBe('Same')
  })
})

describe('G12 rule 6: teammate notes', () => {
  it('wait for a pause and show without an AI cue', () => {
    const m = live()
    m.receiveNote(note('n1'), 0)
    expect(m.view().mate).toBeNull()
    m.receive(pause('p1'), 0)
    expect(m.view()).toMatchObject({ cue: null, mate: { sender: 'Adhvik', text: 'Mention the pilot' }, focus: 'mate' })
  })

  it('a note during a pause fills the teammate line without touching the cue', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.receiveNote(note('n1'), 0)
    expect(m.view()).toMatchObject({ cue: 'text of c1', mate: { text: 'Mention the pilot' }, focus: 'cue' })
  })

  it('dedupes by note_id and the newest revision wins, in place', () => {
    const m = live()
    m.receiveNote(note('n1', 'Mention the pilot', 1), 0)
    m.receive(pause('p1'), 0)
    expect(m.receiveNote(note('n1', 'Mention the pilot', 1), 0)[0].type).toBe('ignored')
    m.receiveNote(note('n1', 'Mention the 2 pilots', 2), 0)
    expect(m.view().mate?.text).toBe('Mention the 2 pilots')
    expect(m.receiveNote(note('n1', 'older edit', 1), 0)[0].type).toBe('ignored')
    expect(m.state.notes).toHaveLength(1)
  })

  it('the newest note takes the line; the older one waits for the next free moment', () => {
    const m = live()
    m.receiveNote(note('n1', 'first'), 0)
    m.receive(pause('p1'), 0)
    m.receiveNote(note('n2', 'second'), 0)
    expect(m.view().mate?.text).toBe('second')
    m.receive(spoken('n2'), 0)
    expect(m.view().mate?.text).toBe('first')
  })

  it('a note nobody has seen beats one already read in an earlier pause, so a stream of notes starves none (T12)', () => {
    const m = live()
    m.receiveNote(note('n1', 'first'), 0)
    m.receiveNote(note('n2', 'second'), 0) // both during speech
    m.receive(pause('p1'), 0)
    expect(m.view().mate?.text).toBe('second') // the newest unseen goes first
    m.receive(pauseEnd('p1'), 0)
    m.receive(pause('p2'), 0)
    expect(m.view().mate?.text).toBe('first') // next pause: the one nobody has seen yet
    m.receive(pauseEnd('p2'), 0)
    m.receive(pause('p3'), 0)
    expect(m.view().mate?.text).toBe('first') // nothing unseen left: the line stays
  })

  it('within one pause, a note just shown is not swapped for an older unseen one', () => {
    const m = live()
    m.receiveNote(note('n1', 'first'), 0)
    m.receiveNote(note('n2', 'second'), 0)
    m.receive(pause('p1'), 0)
    m.receiveNote(note('n2', 'second, corrected', 2), 0)
    expect(m.view().mate?.text).toBe('second, corrected')
  })

  it('a withdrawn note leaves the lens', () => {
    const m = live()
    m.receiveNote(note('n1'), 0)
    m.receive(pause('p1'), 0)
    m.withdrawNote('n1', 0)
    expect(m.view().mate).toBeNull()
  })

  it('notes for someone else are ignored', () => {
    const m = live()
    m.receiveNote(note('n1', 'x', 1, { recipient_presenter_id: 'p-other' }), 0)
    m.receive(pause('p1'), 0)
    expect(m.view().mate).toBeNull()
  })

  it('a tap hides the cue first, then the note; double taps bring them back newest-hidden first', () => {
    const m = live()
    m.receiveNote(note('n1'), 0)
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    expect(m.view()).toMatchObject({ cue: null, focus: 'mate' })
    m.dismiss(0)
    expect(m.view()).toMatchObject({ cue: null, mate: null, focus: null })
    m.recall(0)
    expect(m.view()).toMatchObject({ cue: null, mate: { text: 'Mention the pilot' } })
    m.recall(0)
    expect(m.view()).toMatchObject({ cue: 'text of c1', focus: 'cue' })
  })
})

describe('G12 rule 7: timing and handoff use the status line', () => {
  it('a timing cue sits beside the cue and never replaces it', () => {
    const m = live()
    m.setLink('open')
    m.receive(cue('c1'), 0)
    m.receive(cue('t1', { kind: 'timing', label: 'TIME', text: '20 s left · move to ask', priority: 10 }), 0)
    m.receive(pause('p1'), 0)
    expect(m.view()).toMatchObject({ cue: 'text of c1', status: '20 s left · move to ask' })
  })

  it('a newer timing or handoff cue replaces the older one on the status line', () => {
    const m = live()
    m.setLink('open')
    m.receive(cue('t1', { kind: 'timing', text: '20 s left' }), 0)
    m.receive(pause('p1'), 0)
    m.receive(cue('h1', { kind: 'handoff', text: "You're next · results" }), 0)
    expect(m.view().status).toBe("You're next · results")
    expect(m.state.cues.find(c => c.cue_id === 't1')?.state).toBe('cleared')
    m.receive(clear('h1', 'expired'), 0)
    expect(m.view().status).toBe(STATUS.listening)
  })

  it('a tap never hides the status line', () => {
    const m = live()
    m.receive(cue('t1', { kind: 'timing', text: '20 s left' }), 0)
    m.receive(pause('p1'), 0)
    expect(m.dismiss(0)[0].type).toBe('ignored')
  })
})

describe('G12 rule 8: note_spoken clears the teammate line', () => {
  it('stays attributed until spoken', () => {
    const m = live()
    m.receiveNote(note('n1'), 0)
    m.receive(pause('p1'), 0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(speech(1), 0)
    expect(m.view().mate).toEqual({ sender: 'Adhvik', text: 'Mention the pilot' })
    m.receive(spoken('n1'), 0)
    expect(m.view().mate).toBeNull()
    expect(m.state.notes[0].delivery).toBe('spoken')
  })
})

describe('recall relevance (G14 groundwork)', () => {
  it('never revives a cue that was cleared, from an older turn, or from a removed source', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    m.receive(clear('c1'), 0)
    expect(m.recall(0)[0]).toMatchObject({ type: 'ignored' })

    const m2 = live()
    m2.receive(cue('c1'), 0)
    m2.receive(pause('p1'), 0)
    m2.dismiss(0)
    m2.receive(speech(2, 'other'), 0)
    m2.receive(pause('p2', 2), 0)
    expect(m2.recall(0)[0]).toMatchObject({ type: 'ignored' })

    const m3 = live()
    m3.receive(cue('c1'), 0)
    m3.receive(pause('p1'), 0)
    m3.dismiss(0)
    m3.setSources({ deck: { revision: 1, removed: true } }, 0)
    expect(m3.recall(0)[0]).toMatchObject({ type: 'ignored' })
  })

  it('recalling over a newer cue swaps them, and a second double tap swaps back', () => {
    const m = live()
    m.receive(cue('c1', { text: 'one' }), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(cue('c2', { text: 'two' }), 0)
    m.receive(pause('p2'), 0)
    expect(m.view().cue).toBe('two')
    m.recall(0)
    expect(m.view().cue).toBe('one')
    m.recall(0)
    expect(m.view().cue).toBe('two')
  })

  it('recall reports the cue so the app can send ui_feedback', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    expect(m.recall(0)[0]).toMatchObject({ type: 'recalled', target: 'cue', id: 'c1' })
  })
})

describe('G14 one intent: a click sent before a double tap is undone', () => {
  it('restores exactly what the tap hid, then recall works as for a clean double tap', () => {
    const m = live()
    m.receiveNote(note('n1'), 0)
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    const before = m.snapshot()
    m.dismiss(1000) // the click half
    const undo = m.undoLastDismiss(1200, 350)
    expect(undo[0]).toMatchObject({ type: 'recalled', id: 'c1' })
    expect(m.snapshot()).toEqual({ ...before, counter: m.state.counter, last_dismiss: null })
    // nothing was hidden before, so the double tap itself has nothing to recall
    expect(m.recall(1200)[0].type).toBe('ignored')
    expect(m.view()).toMatchObject({ cue: 'text of c1', mate: { text: 'Mention the pilot' } })
  })

  it('with an earlier hidden cue, the double tap recalls that one instead', () => {
    const m = live()
    m.receive(cue('c1', { text: 'one' }), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    m.receive(pauseEnd('p1'), 0)
    m.receive(cue('c2', { text: 'two' }), 0)
    m.receive(pause('p2'), 0)
    m.dismiss(5000) // click half of a double tap hides "two"
    m.undoLastDismiss(5200, 350)
    m.recall(5200)
    expect(m.view().cue).toBe('one')
    m.recall(6000)
    expect(m.view().cue).toBe('two')
  })

  it('a tap older than the window is not undone', () => {
    const m = live()
    m.receive(cue('c1'), 0)
    m.receive(pause('p1'), 0)
    m.dismiss(0)
    expect(m.undoLastDismiss(1000, 350)).toEqual([])
    expect(m.view().cue).toBeNull()
  })
})

describe('G17 late messages after an outage', () => {
  it('does not open a pause that is already over, and drops its cues', () => {
    const m = live()
    m.receive(cue('c1', { pause_id: 'p1' }), 0, 9000)
    m.receive(pause('p1', 1, 4000), 0, 9000) // 5 s late
    expect(m.state.open_pause).toBeNull()
    expect(m.view().cue).toBeNull()
    expect(m.state.cues[0].state).toBe('stale')
    m.receive(pauseEnd('p1', 5000), 0, 9000)
    expect(m.view().cue).toBeNull()
  })

  it('a late pause of a newer turn still retires the old cue on the lens', () => {
    const m = live()
    m.receive(cue('c1'), 0, 1000)
    m.receive(pause('p1', 1, 1000), 0, 1100)
    expect(m.view().cue).toBe('text of c1')
    m.receive(speech(2, 'other'), 0, 2000)
    m.receive(cue('late', { turn_id: 1, text: 'late answer' }), 0, 8000)
    m.receive(pause('p2', 2, 4000), 0, 8000)
    expect(m.view().cue).toBeNull()
    expect(m.state.cues.map(c => c.state)).toEqual(['stale', 'stale'])
  })

  it('a timely pause (within 2.5 s) opens as usual', () => {
    const m = live()
    m.receive(cue('c1'), 0, 3000)
    m.receive(pause('p1', 1, 1000), 0, 3000)
    expect(m.view().cue).toBe('text of c1')
  })
})

describe('G16 restore after an app restart', () => {
  it('keeps the session and notes, but trusts no cue', () => {
    const m = live()
    m.receiveNote(note('n1'), 0)
    m.receive(cue('c1'), 0)
    m.receive(cue('c2', { priority: 1 }), 0)
    m.receive(pause('p1'), 0)
    const saved = JSON.parse(JSON.stringify(m.snapshot()))
    const m2 = new SessionModel({ wearerPresenterId: 'p-abhi' })
    m2.setLink('open')
    m2.restore(saved, 0)
    expect(m2.state).toMatchObject({ phase: 'live', session_id: S, open_pause: null })
    expect(m2.state.cues.every(c => c.state === 'stale')).toBe(true)
    expect(m2.view()).toMatchObject({ cue: null, mate: null, status: 'Listening' })
    // the note shows again at the next pause; the session keeps working
    m2.receive(cue('c3', { text: 'fresh' }), 0)
    m2.receive(pause('p2'), 0)
    expect(m2.view()).toMatchObject({ cue: 'fresh', mate: { text: 'Mention the pilot' } })
  })
})
