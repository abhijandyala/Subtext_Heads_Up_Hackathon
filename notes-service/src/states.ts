// T1: what can happen to a teammate note, and in which order.
//
//   received ─► delivered ─► shown ─► hidden ─► shown (recall)
//      │  ▲         │          │        │
//      ▼  │         ▼          ▼        ▼
//    pending      pending    spoken   spoken
//
// `spoken` is also possible before the note was ever shown: Adhvik may hear
// its substance said while it waits for a pause.
// Any non-final state can also become withdrawn (the sender) or expired (never
// shown before End or the expiry window). `rejected` is only reachable from
// `received` (for example: no live session). "hidden" means the wearer tapped
// it away; it never means the note was used (PRD p.12).

export const NOTE_STATES = ['received', 'pending', 'delivered', 'shown', 'hidden', 'spoken', 'withdrawn', 'expired', 'rejected'] as const
export type NoteState = (typeof NOTE_STATES)[number]

export const FINAL_STATES: ReadonlySet<NoteState> = new Set(['spoken', 'withdrawn', 'expired', 'rejected'])

const NEXT: Record<NoteState, readonly NoteState[]> = {
  received: ['pending', 'delivered', 'spoken', 'withdrawn', 'expired', 'rejected'],
  pending: ['delivered', 'spoken', 'withdrawn', 'expired'],
  // delivered → hidden: a correction that arrives while the wearer has it hidden in this pause.
  delivered: ['pending', 'shown', 'hidden', 'spoken', 'withdrawn', 'expired'],
  shown: ['hidden', 'spoken', 'withdrawn'],
  hidden: ['shown', 'spoken', 'withdrawn'],
  spoken: [],
  withdrawn: [],
  expired: [],
  rejected: [],
}

export function isNoteState(s: string): s is NoteState {
  return (NOTE_STATES as readonly string[]).includes(s)
}

export function canMove(from: NoteState, to: NoteState): boolean {
  return NEXT[from].includes(to)
}

/** A corrected note (T7) starts its new revision again at `received`, unless it is already final. */
export function canRevise(state: NoteState): boolean {
  return !FINAL_STATES.has(state)
}

/** Who reported a state change, kept in the delivery log for the phone and the review. */
export type StateSource = 'telegram' | 'service' | 'app' | 'adhvik' | 'phone'
