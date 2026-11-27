import { describe, expect, it } from 'vitest'
import type { TeammateNote } from '../contract/events'
import { SessionModel } from './model'
import { noteReport } from './note-report'

const note = (revision: number, text: string): TeammateNote => ({
  v: 0, type: 'teammate_note', msg_id: `n-${revision}`, session_id: 's-1', note_id: 'tg-1-2', revision,
  sender: { name: 'Adhvik' }, recipient_presenter_id: 'p-abhi', text, sent_wall: '2026-11-26T00:00:00Z',
})
const pause = (id: string, at: number) => ({ v: 0 as const, type: 'pause_start' as const, msg_id: `p-${id}`, session_id: 's-1', pause_id: id, at_ms: at, turn_id: 1 })

function reports(m: SessionModel, changes: ReturnType<SessionModel['receiveNote']>) {
  return changes.map(c => noteReport(c, m.state)).filter(Boolean)
}

describe('noteReport (what the notes service hears)', () => {
  it('shown → tap hidden → recall shown → spoken; never "used" for a tap', () => {
    const m = new SessionModel({ wearerPresenterId: 'p-abhi' })
    m.start('s-1')
    expect(reports(m, m.receiveNote(note(1, 'a'), 0))).toEqual([]) // held: nothing to say yet
    expect(reports(m, m.receive(pause('pz-1', 100), 100))).toEqual([{ note_id: 'tg-1-2', revision: 1, state: 'shown' }])
    expect(reports(m, m.dismiss(200))).toEqual([{ note_id: 'tg-1-2', revision: 1, state: 'hidden' }])
    expect(reports(m, m.recall(300))).toEqual([{ note_id: 'tg-1-2', revision: 1, state: 'shown' }])
    expect(reports(m, m.receive({ v: 0, type: 'note_spoken', msg_id: 'ns', session_id: 's-1', note_id: 'tg-1-2', evidence_utterance_id: 'u' }, 400))).toEqual([
      { note_id: 'tg-1-2', revision: 1, state: 'spoken' },
    ])
  })

  it('a correction while showing is reported as shown for the new revision', () => {
    const m = new SessionModel({ wearerPresenterId: 'p-abhi' })
    m.start('s-1')
    m.receive(pause('pz-1', 100), 100)
    m.receiveNote(note(1, 'Mention the pilt'), 150)
    expect(reports(m, m.receiveNote(note(2, 'Mention the pilot'), 200))).toEqual([{ note_id: 'tg-1-2', revision: 2, state: 'shown' }])
    expect(m.view().mate?.text).toBe('Mention the pilot')
  })

  it('a correction while hidden in the same pause stays hidden (rule 4)', () => {
    const m = new SessionModel({ wearerPresenterId: 'p-abhi' })
    m.start('s-1')
    m.receive(pause('pz-1', 100), 100)
    m.receiveNote(note(1, 'a'), 150)
    m.dismiss(200)
    expect(reports(m, m.receiveNote(note(2, 'b'), 250))).toEqual([{ note_id: 'tg-1-2', revision: 2, state: 'hidden' }])
    expect(m.view().mate).toBeNull()
  })

  it('withdrawal is the service’s own news: nothing to report back', () => {
    const m = new SessionModel({ wearerPresenterId: 'p-abhi' })
    m.start('s-1')
    m.receive(pause('pz-1', 100), 100)
    m.receiveNote(note(1, 'a'), 150)
    expect(reports(m, m.withdrawNote('tg-1-2', 200))).toEqual([])
  })
})
