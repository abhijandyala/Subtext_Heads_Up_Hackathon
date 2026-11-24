// TEMPORARY (until G11–G12): a deliberately simple mapping from gateway
// events to a LensView, so the real layout can be seen live during replays.
// It does NOT implement the PRD rules (turns, staleness, dismissal, focus).
// Do not build on this; the session state machine replaces it.
import type { AdhvikToAbhi, TeammateNote } from '../contract/events'
import { EMPTY_VIEW, type LensView } from '../lens/view'

export class NaiveView {
  private pendingCue: { id: string; label: string; text: string; sim: boolean } | null = null
  private shownCue: { id: string; label: string; text: string } | null = null
  private pendingNote: TeammateNote | null = null
  private shownNote: TeammateNote | null = null
  private timing: string | null = null
  /** Problems (mic/network): outrank everything on the status line. */
  status: string | null = null
  /** Shown only when nothing else needs the status line. */
  idleStatus: string | null = null
  sim = false

  onMessage(m: AdhvikToAbhi) {
    switch (m.type) {
      case 'cue_show':
      case 'cue_update':
        if (m.simulated) this.sim = true
        if (m.kind === 'timing') this.timing = m.text
        else if (this.shownCue?.id === m.cue_id) this.shownCue = { id: m.cue_id, label: m.label, text: m.text }
        else this.pendingCue = { id: m.cue_id, label: m.label, text: m.text, sim: !!m.simulated }
        return
      case 'pause_start':
        if (this.pendingCue) this.shownCue = this.pendingCue
        if (this.pendingNote) this.shownNote = this.pendingNote
        this.pendingCue = null
        this.pendingNote = null
        return
      case 'cue_clear':
        if (this.shownCue?.id === m.cue_id) this.shownCue = null
        if (this.pendingCue?.id === m.cue_id) this.pendingCue = null
        return
      case 'note_spoken':
        if (this.shownNote?.note_id === m.note_id) this.shownNote = null
        return
      default:
        return
    }
  }

  onTeammateNote(n: TeammateNote) {
    this.pendingNote = n
  }

  reset() {
    this.pendingCue = this.shownCue = null
    this.pendingNote = this.shownNote = null
    this.timing = null
  }

  view(): LensView {
    return {
      ...EMPTY_VIEW,
      label: this.shownCue?.label ?? null,
      cue: this.shownCue?.text ?? null,
      mate: this.shownNote ? { sender: this.shownNote.sender.name, text: this.shownNote.text } : null,
      status: this.status ?? this.timing ?? this.idleStatus,
      focus: this.shownCue ? 'cue' : this.shownNote ? 'mate' : null,
      sim: this.sim,
    }
  }
}
