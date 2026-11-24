// The live lens page: four one-line text containers in the lower part of the
// 576×288 display, built once at Start and then only updated in place.
//
// Geometry comes from the G7 measurements: 27 px line pitch, ink 6–21 px
// below a container's top, usable width = container width (padding 0).
// One-line containers + fitted text = nothing can wrap, scroll or be clipped.
//
//   y   0 ┌──────────────────────────────────────────┐
//         │            (kept clear: the room)        │
//   y 136 │ DECK · SLIDE 4                   label 2 │  dim: where the fact comes from
//   y 164 │ First customer · 48 hours          cue 4 │  brightest: the fact
//         │                                          │  ← wider gap: different origin
//   y 202 │ Adhvik · Mention the pilot        mate 3 │  teammate line
//         │                                          │
//   y 248 │ 20 s left · move to ask         status 2 │  timing / mic / SIM; captures input
//   y 288 └──────────────────────────────────────────┘
import type { Brightness, PageSpec, TextSlotSpec } from '../bridge/types'

export type SlotName = 'label' | 'cue' | 'mate' | 'status'

export const SIDE_MARGIN = 12
const WIDTH = 576 - 2 * SIDE_MARGIN // 552 px of text per line
const HEIGHT = 28 // one 27 px line, nothing more

export const SLOTS: Record<SlotName, TextSlotSpec & { brightness: Brightness }> = {
  label: { name: 'label', x: SIDE_MARGIN, y: 136, width: WIDTH, height: HEIGHT, padding: 0, brightness: 2 },
  cue: { name: 'cue', x: SIDE_MARGIN, y: 164, width: WIDTH, height: HEIGHT, padding: 0, brightness: 4 },
  mate: { name: 'mate', x: SIDE_MARGIN, y: 202, width: WIDTH, height: HEIGHT, padding: 0, brightness: 3 },
  // The capture container receives every tap. It only ever holds one fitted
  // line, so the firmware never scrolls it.
  status: { name: 'status', x: SIDE_MARGIN, y: 248, width: WIDTH, height: HEIGHT, padding: 0, brightness: 2, capture: true },
}

export const SLOT_ORDER: SlotName[] = ['label', 'cue', 'mate', 'status']

/** Text width available on each line, in px (G7: width − 2 × padding). */
export function usableWidth(slot: SlotName): number {
  const s = SLOTS[slot]
  return s.width - 2 * (s.padding ?? 0)
}

/** Containers must not overlap: overlapping text would merge on the lens. */
export function layoutProblems(): string[] {
  const out: string[] = []
  const slots = SLOT_ORDER.map(n => SLOTS[n])
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]
      const b = slots[j]
      if (a.y < b.y + b.height && b.y < a.y + a.height) out.push(`${a.name} overlaps ${b.name}`)
    }
    const s = slots[i]
    if (s.y + s.height > 288 || s.x + s.width > 576) out.push(`${s.name} is off the lens`)
  }
  return out
}

export function lensPage(): PageSpec {
  return { slots: SLOT_ORDER.map(name => ({ ...SLOTS[name], initialText: ' ' })) }
}
