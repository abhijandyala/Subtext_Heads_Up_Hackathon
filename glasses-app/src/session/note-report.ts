// T5: what the notes service hears about a note after a model change. The
// sender's bot card is built from this, so a tap is "hidden" (never "used"),
// and only Adhvik's note_spoken becomes "spoken".
import type { Change } from './model'
import type { SessionState } from './state'

export type NoteReport = 'shown' | 'hidden' | 'spoken'

export function noteReport(c: Change, state: SessionState): { note_id: string; revision: number; state: NoteReport } | null {
  if (c.target !== 'note' || !c.id) return null
  const n = state.notes.find(x => x.note_id === c.id)
  if (!n) return null
  const report: NoteReport | null =
    c.type === 'shown' || c.type === 'recalled' ? 'shown' : c.type === 'dismissed' ? 'hidden' : c.type === 'cleared' && c.detail === 'spoken' ? 'spoken' : null
  return report ? { note_id: n.note_id, revision: n.revision, state: report } : null
}
