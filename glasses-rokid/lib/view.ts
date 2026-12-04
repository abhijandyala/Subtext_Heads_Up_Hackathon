// What the lens should show, independent of how it is drawn.
//
// Copied from the Even G2 app, because an AIUI agent can't import files from
// outside its own folder. Keep it in step with:
//   - glasses-app/src/lens/view.ts      (LensView, TeammateLine, EMPTY_VIEW)
//   - glasses-app/src/session/derive.ts (STATUS)
// See docs/rokid/step2-lens-spec.md.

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
  /** Which content line a single tap would hide. */
  focus: 'cue' | 'mate' | null
  /** Cues come from a simulated service: prefix the status line with "SIM". */
  sim: boolean
}

export const EMPTY_VIEW: LensView = { label: null, cue: null, mate: null, status: null, focus: null, sim: false }

export const STATUS = {
  ready: 'Ready',
  connecting: 'Connecting',
  offline: 'Service offline',
  listening: 'Listening',
  ended: 'Ended · review on phone',
  micLost: 'Mic disconnected',
  reconnecting: 'Reconnecting',
  cuesDown: 'Cues offline',
  cuesDegraded: 'Cues limited',
} as const
