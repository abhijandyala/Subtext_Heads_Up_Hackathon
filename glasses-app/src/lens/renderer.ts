// Draws a LensView into the four lens slots. Each slot gets exactly one line
// that is sanitized and fitted to its width, so nothing wraps or clips.
//
// Hierarchy without font sizes (G7: one font, no sizes): position, brightness
// and spacing. The focused content line is brightest; when both the AI cue
// and the teammate line are visible, the other one is dimmed a step.
import type { Brightness } from '../bridge/types'
import { SLOTS, SLOT_ORDER, usableWidth, type SlotName } from './layout'
import { fitLine, type FitKind, type FitResult } from './fit'
import { sanitize } from './text'
import type { LensView } from './view'

export interface SlotContent {
  text: string
  brightness: Brightness
  fit: FitResult | null
}

export type Frame = Record<SlotName, SlotContent>

const KIND: Record<SlotName, FitKind> = { label: 'label', cue: 'cue', mate: 'note', status: 'status' }

/** A teammate note with nothing the lens can draw (only emoji, say) is still
 *  attributed: the full text is on the phone. */
export const UNSHOWABLE_NOTE = 'see phone'

/** Pure: LensView → exactly what each slot should show. */
export function composeFrame(view: LensView): Frame {
  const mateText = view.mate ? (sanitize(view.mate.text).text ? view.mate.text : UNSHOWABLE_NOTE) : null
  const raw: Record<SlotName, string | null> = {
    label: view.cue ? view.label : null, // a label without its cue means nothing
    cue: view.cue,
    mate: view.mate ? `${view.mate.sender} · ${mateText}` : null,
    status: view.sim ? (view.status ? `SIM · ${view.status}` : 'SIM') : view.status,
  }
  const both = !!view.cue && !!view.mate
  const brightness: Record<SlotName, Brightness> = {
    label: SLOTS.label.brightness,
    cue: both && view.focus === 'mate' ? 3 : SLOTS.cue.brightness,
    mate: both && view.focus === 'mate' ? 4 : SLOTS.mate.brightness,
    status: SLOTS.status.brightness,
  }

  const frame = {} as Frame
  for (const slot of SLOT_ORDER) {
    const text = raw[slot]
    if (!text) {
      // A single space reliably clears a container (empty strings may be ignored).
      frame[slot] = { text: ' ', brightness: brightness[slot], fit: null }
      continue
    }
    const fit = fitLine(text, usableWidth(slot), KIND[slot], slot === 'mate' ? { keepPrefix: `${view.mate!.sender} · ` } : {})
    frame[slot] = { text: fit.text || ' ', brightness: brightness[slot], fit }
  }
  return frame
}
