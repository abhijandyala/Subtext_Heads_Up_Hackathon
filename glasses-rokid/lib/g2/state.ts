// GENERATED from glasses-app/src/session/state.ts by glasses-rokid/tools/g2-copy.mjs. Don't edit: change the
// original, then run `npm run sync-g2`. lib/g2-sync.test.ts checks the copy still matches.
// G11: the session state the lens is derived from. Plain, serializable data
// (no classes, no functions) so it can be snapshotted, persisted across a
// WebView restart (G16) and compared in tests. Rules that change it live in
// model.ts; the view is computed from it by derive.ts and nothing else.
import type { CueKind, SourceRef } from './events.ts'

/** idle → armed (Start pressed) → live (Adhvik reports speech or a pause) → ended. */
export type SessionPhase = 'idle' | 'armed' | 'live' | 'ended'

/**
 * pending   prepared, waiting for a pause (rule 1)
 * shown     on the lens
 * dismissed hidden by the wearer; recallable (rules 4, 5)
 * recalled  brought back by the wearer; on the lens
 * cleared   removed for good: Adhvik's cue_clear, or replaced by a newer status cue
 * stale     older turn, older source revision, or its pause is over (rule 3)
 */
export type CueState = 'pending' | 'shown' | 'dismissed' | 'recalled' | 'cleared' | 'stale'

/** Where the cue came from. Teammate notes are NoteRecords, not cues. */
export type CueOrigin = 'ai' | 'timing' | 'handoff'

/** Which lens line a cue uses. Timing and handoff never take the main line (rule 7). */
export type CueLine = 'main' | 'status'

export interface CueRecord {
  cue_id: string
  kind: CueKind
  origin: CueOrigin
  line: CueLine
  label: string
  text: string
  sources: SourceRef[]
  /** First source, for logs and the review ("slide 4"). */
  source_ref: string | null
  source_revision: number | null
  turn_id: number
  /** Set when the cue answers one specific pause; shown only during it. */
  pause_id: string | null
  priority: number
  recipient_presenter_id: string
  simulated: boolean
  state: CueState
  /** Why it is cleared or stale (cue_clear reason, "older turn", …). */
  reason: string | null
  /** Arrival order (higher = newer). */
  seq: number
  /** When it last became visible, in the same counter; null if never shown. */
  shown_seq: number | null
  /** The pause that was open when the wearer hid it (null = hidden during speech). */
  dismissed_in_pause: string | null
}

/**
 * queued    waiting for a pause (rule 6)
 * shown     on the teammate line
 * dismissed hidden by the wearer; recallable
 * spoken    Adhvik's note_spoken (rule 8)
 * withdrawn the teammate took it back
 */
export type NoteDelivery = 'queued' | 'shown' | 'dismissed' | 'spoken' | 'withdrawn'

export interface NoteRecord {
  note_id: string
  revision: number
  sender: string
  sender_presenter_id: string | null
  text: string
  delivery: NoteDelivery
  seq: number
  shown_seq: number | null
  dismissed_in_pause: string | null
}

export interface PauseRecord {
  pause_id: string
  turn_id: number
  start_ms: number
  end_ms: number | null
  /** Cue and note IDs that became visible during this pause. */
  shown: string[]
  /** Cue and note IDs the wearer hid during this pause. */
  dismissed: string[]
}

export type LinkState = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

export interface SessionState {
  phase: SessionPhase
  session_id: string | null
  /** Cues and notes for anyone else never take the lens. null = accept all (no prep yet). */
  wearer_presenter_id: string | null
  /** Highest turn seen in pause_start or transcript_update. */
  turn: number
  open_pause: PauseRecord | null
  /** Closed pauses, newest last (capped). */
  pauses: PauseRecord[]
  cues: CueRecord[]
  notes: NoteRecord[]
  /** Manually hidden items, most recent last; double tap recalls from the end. */
  hidden: Array<{ kind: 'cue' | 'note'; id: string }>
  /** The latest tap, so it can be undone if it was the first half of a double tap (G14). */
  last_dismiss: {
    kind: 'cue' | 'note'
    id: string
    at_ms: number
    prev_state: 'shown' | 'recalled'
    prev_last_visible: number | null
  } | null
  /** Cue key (label + text) → when it was last visible (ms). For the repeat cooldown (rule 5). */
  last_visible: Record<string, number>
  /** Latest known revision per source; removed sources retire every cue citing them. */
  sources: Record<string, { revision: number; removed: boolean }>
  capture: 'ok' | 'mic_disconnected'
  link: LinkState
  service: 'ok' | 'degraded' | 'down'
  /** Any message in this session came from a simulated service. */
  sim: boolean
  /** Monotonic counter for seq / shown_seq. */
  counter: number
}

export function initialState(wearer: string | null = null): SessionState {
  return {
    phase: 'idle',
    session_id: null,
    wearer_presenter_id: wearer,
    turn: 0,
    open_pause: null,
    pauses: [],
    cues: [],
    notes: [],
    hidden: [],
    last_dismiss: null,
    last_visible: {},
    sources: {},
    capture: 'ok',
    link: 'idle',
    service: 'ok',
    sim: false,
    counter: 0,
  }
}

export const isVisibleCue = (c: CueRecord) => c.state === 'shown' || c.state === 'recalled'
export const isVisibleNote = (n: NoteRecord) => n.delivery === 'shown'
