// What the lens should show, independent of how it is drawn. The session
// state machine (G11) produces a LensView; the renderer draws it.

export interface TeammateLine {
  sender: string
  text: string
}

export interface LensView {
  /** Source or kind of the main cue, e.g. "DECK · SLIDE 4". */
  label: string | null
  /** The fact, e.g. "First customer · 48 hours". */
  cue: string | null
  /** Teammate note, rendered "Sender · text". */
  mate: TeammateLine | null
  /** Timing advice or capture/network state, e.g. "20 s left · move to ask". */
  status: string | null
  /** Which content line a single tap would hide (G14). */
  focus: 'cue' | 'mate' | null
  /** Cues come from a simulated service: prefix the status line with "SIM". */
  sim: boolean
}

export const EMPTY_VIEW: LensView = { label: null, cue: null, mate: null, status: null, focus: null, sim: false }
