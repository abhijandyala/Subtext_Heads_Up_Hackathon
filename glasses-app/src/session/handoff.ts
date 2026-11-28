// T14: "<name> is taking over" on the lens status line, for a teammate's /next in Telegram.
// It goes through the same path as the service's own handoff cue ("You're next · …"): like every
// lens change it waits for a pause. It stays HANDOFF_SHOW_MS once shown, and is dropped if no pause
// comes within HANDOFF_WAIT_MS (it would be old news).
import type { AdhvikToAbhi, TeammateHandoff } from '../contract/events'
import type { SessionState } from './state'

export const HANDOFF_SHOW_MS = 10_000
export const HANDOFF_WAIT_MS = 30_000

export function handoffCue(hd: TeammateHandoff, s: SessionState, n: number): { cue_id: string; show: AdhvikToAbhi; clear: AdhvikToAbhi } {
  const cue_id = `tg-handoff-${n}`
  const base = { v: 0 as const, session_id: hd.session_id, cue_id }
  return {
    cue_id,
    show: { ...base, msg_id: `local-${cue_id}`, type: 'cue_show', kind: 'handoff', label: 'HANDOFF', text: `${hd.name} is taking over`, sources: [], turn_id: s.turn, recipient_presenter_id: s.wearer_presenter_id ?? '', priority: 3 },
    clear: { ...base, msg_id: `local-${cue_id}-end`, type: 'cue_clear', reason: 'expired' },
  }
}
