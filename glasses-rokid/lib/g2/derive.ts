// GENERATED from glasses-app/src/session/derive.ts by glasses-rokid/tools/g2-copy.mjs. Don't edit: change the
// original, then run `npm run sync-g2`. lib/g2-sync.test.ts checks the copy still matches.
// G11: SessionState → LensView. Pure and total: the lens shows exactly what
// this returns, and there is no other lens state anywhere (the renderer and
// scheduler only draw and deliver it).
import type { LensView } from '../view.ts'
import { isVisibleCue, isVisibleNote } from './state.ts'
import type { CueRecord, NoteRecord, SessionState } from './state.ts'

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

const newestShown = <T extends { shown_seq: number | null }>(xs: T[]): T | null =>
  xs.reduce<T | null>((best, x) => (best === null || (x.shown_seq ?? -1) > (best.shown_seq ?? -1) ? x : best), null)

export function visibleMainCue(s: SessionState): CueRecord | null {
  return newestShown(s.cues.filter(c => c.line === 'main' && isVisibleCue(c)))
}

export function visibleStatusCue(s: SessionState): CueRecord | null {
  return newestShown(s.cues.filter(c => c.line === 'status' && isVisibleCue(c)))
}

export function visibleNote(s: SessionState): NoteRecord | null {
  return newestShown(s.notes.filter(isVisibleNote))
}

/** Problems outrank advice: a dead mic loses audio for good, a closed socket
 *  only delays it (the uplink buffers ~10 s), and a degraded service means
 *  cues may be missing. Only shown while a session is running. */
function problem(s: SessionState): string | null {
  if (s.phase !== 'armed' && s.phase !== 'live') return null
  if (s.capture === 'mic_disconnected') return STATUS.micLost
  if (s.link !== 'open') return STATUS.reconnecting
  if (s.service === 'down') return STATUS.cuesDown
  if (s.service === 'degraded') return STATUS.cuesDegraded
  return null
}

function phaseStatus(s: SessionState): string {
  switch (s.phase) {
    case 'armed':
    case 'live':
      return STATUS.listening
    case 'ended':
      return STATUS.ended
    case 'idle':
      return s.link === 'open' ? STATUS.ready : s.link === 'connecting' || s.link === 'idle' ? STATUS.connecting : STATUS.offline
  }
}

export function deriveView(s: SessionState): LensView {
  if (s.phase === 'ended' || s.phase === 'idle') {
    return { label: null, cue: null, mate: null, status: phaseStatus(s), focus: null, sim: s.sim && s.phase === 'ended' }
  }
  const main = visibleMainCue(s)
  const statusCue = visibleStatusCue(s)
  const note = visibleNote(s)
  return {
    label: main?.label ?? null,
    cue: main?.text ?? null,
    mate: note ? { sender: note.sender, text: note.text } : null,
    status: problem(s) ?? statusCue?.text ?? phaseStatus(s),
    // Focus order (G14): the AI cue first, then the teammate line.
    focus: main ? 'cue' : note ? 'mate' : null,
    sim: s.sim,
  }
}
