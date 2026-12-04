// Demo navigation: temple swipes step through lib/demo.ts frames.
//
// Rokid sends a swipe forward as ArrowDown and a swipe backward as ArrowUp,
// each after a GlobalHook (Studio simulator; docs/rokid/aiui-notes.md, Studio
// simulator). In demo mode both arrows are ours: they move one frame, clamped
// at the first and last frame (no wrap), and are always consumed so Rokid
// doesn't scroll the page. Outside demo mode they're left to Rokid.
// GlobalHook is lib/taps.ts's business: navigation ignores it.

export interface NavResult {
  index: number
  /** True when a different frame is now showing. */
  changed: boolean
  /** The page should call preventDefault(). */
  consumed: boolean
}

export function onNavKey(index: number, count: number, code: string, demo: boolean): NavResult {
  const stay = { index, changed: false, consumed: false }
  if (!demo || count <= 0) return stay
  let next: number
  if (code === 'ArrowDown') next = Math.min(index + 1, count - 1)
  else if (code === 'ArrowUp') next = Math.max(index - 1, 0)
  else return stay
  return { index: next, changed: next !== index, consumed: true }
}
