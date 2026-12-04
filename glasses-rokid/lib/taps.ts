// Temple input for the cue page: one tap hides the cue, a double tap (or the
// temple button) brings it back.
//
// Rokid Glasses send a temple tap as the `Enter` key and the temple button as
// `GlobalHook` (AIUI docs: 1-framework/open-agent-format/page-events). There is
// no double-tap event, so we time it ourselves, the same way the G2 app does in
// glasses-app/src/input/adapter.ts: the first tap hides at once (no waiting), and
// a second tap within the window undoes that and shows the cue instead.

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
  if (code === 'GlobalHook') {
    return { state: { visible: true, lastTapAt: Number.NEGATIVE_INFINITY }, action: state.visible ? 'none' : 'show', consumed: true }
  }
  return { state, action: 'none', consumed: false }
}
