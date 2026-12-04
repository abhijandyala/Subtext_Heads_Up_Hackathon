// Temple input for the cue page: one tap hides the cue, a double tap brings it back.
//
// How Rokid delivers temple gestures (from AIUI Studio's simulator, Dec 4, 2026):
// every gesture first sends `GlobalHook`, then a tap sends `Enter`, a double tap
// sends `Backspace` (Rokid's "back", which closes the agent by default), a forward
// swipe sends `ArrowDown` and a backward swipe `ArrowUp`.
//
// So: `Enter` hides. `Backspace` shows a hidden cue and is kept from closing the
// app; on a cue that is already showing it falls through to Rokid's back, which is
// how the student leaves Subtext. `GlobalHook` is consumed but changes nothing,
// because it arrives before every gesture. Two `Enter`s within 350 ms also show
// the cue, in case real glasses send a double tap as two taps (the G2 app's way,
// glasses-app/src/input/adapter.ts).

export const DOUBLE_TAP_MS = 350

export interface TapState {
  visible: boolean
  /** When the last single tap landed, or -Infinity when the next tap can't pair. */
  lastTapAt: number
}

export type TapAction = 'hide' | 'show' | 'none'

export const initialTaps = (visible = true): TapState => ({ visible, lastTapAt: Number.NEGATIVE_INFINITY })

/** What a key does. `consumed` means the page handled it and should call preventDefault(). */
export function onKey(state: TapState, code: string, now: number): { state: TapState; action: TapAction; consumed: boolean } {
  if (code === 'Enter') {
    if (now - state.lastTapAt <= DOUBLE_TAP_MS) {
      // Second tap of a double tap: show, and don't let a third tap pair with it.
      return { state: { visible: true, lastTapAt: Number.NEGATIVE_INFINITY }, action: 'show', consumed: true }
    }
    return { state: { visible: false, lastTapAt: now }, action: state.visible ? 'hide' : 'none', consumed: true }
  }
  if (code === 'Backspace') {
    if (state.visible) return { state, action: 'none', consumed: false }
    return { state: { visible: true, lastTapAt: Number.NEGATIVE_INFINITY }, action: 'show', consumed: true }
  }
  if (code === 'GlobalHook') {
    // Sent ahead of every gesture: swallow it, and keep any pending tap pairing.
    return { state, action: 'none', consumed: true }
  }
  return { state, action: 'none', consumed: false }
}
