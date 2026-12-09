// Ending a pitch on the glasses (live mode). The temple has no long press, tap and double tap
// are hide and recall, and Rokid's back would close Subtext without telling the server. So:
// swipe forward (ArrowDown) once to arm it, and again within END_CONFIRM_MS to end. A swipe
// back (ArrowUp) cancels. Both are consumed during the pitch, so Rokid doesn't scroll the page.
// Before Start and after End the arrows are left to Rokid.
import type { DemoPhase } from './demo.ts'

export const END_CONFIRM_MS = 3000

export interface EndSwipe {
  /** Until when a second swipe forward ends the pitch; null when not armed. */
  armedUntil: number | null
  end: boolean
  consumed: boolean
}

export function onEndSwipe(armedUntil: number | null, code: string, now: number, phase: DemoPhase): EndSwipe {
  const armed = armedUntil !== null && now <= armedUntil ? armedUntil : null
  if (phase !== 'live' || (code !== 'ArrowDown' && code !== 'ArrowUp')) return { armedUntil: armed, end: false, consumed: false }
  if (code === 'ArrowUp') return { armedUntil: null, end: false, consumed: true }
  if (armed !== null) return { armedUntil: null, end: true, consumed: true }
  return { armedUntil: now + END_CONFIRM_MS, end: false, consumed: true }
}
