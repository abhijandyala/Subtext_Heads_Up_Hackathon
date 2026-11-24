// Pure mapping from raw SDK envelopes to app intents. No SDK import:
// the enum values are mirrored here and checked against docs/sdk-notes.md.
// G13 adds duplicate suppression and timing on top of this.
import type { RawInputEvent } from '../bridge/types'

/** Mirrors OsEventTypeList in @evenrealities/even_hub_sdk 0.0.16. */
export const EventType = {
  CLICK: 0,
  SCROLL_TOP: 1,
  SCROLL_BOTTOM: 2,
  DOUBLE_CLICK: 3,
  FOREGROUND_ENTER: 4,
  FOREGROUND_EXIT: 5,
  ABNORMAL_EXIT: 6,
  SYSTEM_EXIT: 7,
  IMU_DATA_REPORT: 8,
  LONG_PRESS: 9,
  LONG_PRESS_RELEASE: 10,
} as const

/** Mirrors EventSourceType in @evenrealities/even_hub_sdk 0.0.16. */
export const EventSource = { NONE: 0, TEMPLE_R: 1, RING: 2, TEMPLE_L: 3 } as const

export type IntentKind =
  | 'tap'
  | 'double_tap'
  | 'swipe_up'
  | 'swipe_down'
  | 'long_press'
  | 'long_release'
  | 'fg_enter'
  | 'fg_exit'
  | 'system_exit'
  | 'abnormal_exit'
  | 'menu_item'

export type InputSource = 'temple_r' | 'temple_l' | 'ring' | 'unknown'

export interface InputIntent {
  kind: IntentKind
  source: InputSource
  at: number
  menuItemId?: number
}

const KIND_BY_TYPE: Partial<Record<number, IntentKind>> = {
  [EventType.CLICK]: 'tap',
  [EventType.SCROLL_TOP]: 'swipe_up',
  [EventType.SCROLL_BOTTOM]: 'swipe_down',
  [EventType.DOUBLE_CLICK]: 'double_tap',
  [EventType.FOREGROUND_ENTER]: 'fg_enter',
  [EventType.FOREGROUND_EXIT]: 'fg_exit',
  [EventType.ABNORMAL_EXIT]: 'abnormal_exit',
  [EventType.SYSTEM_EXIT]: 'system_exit',
  [EventType.LONG_PRESS]: 'long_press',
  [EventType.LONG_PRESS_RELEASE]: 'long_release',
}

function sourceOf(raw?: number): InputSource {
  switch (raw) {
    case EventSource.TEMPLE_R:
      return 'temple_r'
    case EventSource.TEMPLE_L:
      return 'temple_l'
    case EventSource.RING:
      return 'ring'
    default:
      return 'unknown'
  }
}

/** CLICK is 0 and protobuf drops zero fields, so a missing eventType means a
 *  click, but ONLY when that envelope exists. */
function typeOf(envelope?: { eventType?: number }): number | null {
  if (!envelope) return null
  return envelope.eventType ?? EventType.CLICK
}

/** Returns null for events the app ignores (e.g. IMU samples, unknown types). */
export function normalizeInput(e: RawInputEvent): InputIntent | null {
  if (e.menuItemClickEvent) {
    return { kind: 'menu_item', source: 'unknown', at: e.receivedAt, menuItemId: e.menuItemClickEvent.itemID }
  }

  // Taps arrive on sysEvent in the simulator; some hardware reports say
  // textEvent/listEvent. Read all three. A non-click type wins over the
  // implicit click, so a scroll on textEvent is never mistaken for a tap.
  const types = [typeOf(e.sysEvent), typeOf(e.textEvent), typeOf(e.listEvent)].filter(
    (t): t is number => t !== null,
  )
  if (types.length === 0) return null
  const type = types.find(t => t !== EventType.CLICK) ?? EventType.CLICK

  const kind = KIND_BY_TYPE[type]
  if (!kind) return null
  return { kind, source: sourceOf(e.sysEvent?.eventSource), at: e.receivedAt }
}
