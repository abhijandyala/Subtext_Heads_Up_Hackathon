// Rehearse mode's lens: the G2 display drawn exactly as Even's simulator draws it. Same 576×288 page, same
// text slots, same glyphs (captured from the simulator by tools/lens-probe/glyph-atlas.ts), same advances,
// kerning and brightness levels (measured in G7/G9). It draws what the app actually wrote to the lens, not a
// summary, and Tap / Double tap send the same input envelopes as the simulator's temple controls.
import atlasUrl from '../lens/g2-font.png?url'
import font from '../lens/g2-font.json'
import glyphData from '../lens/glyphs.json'
import type { Brightness, TextSlotSpec } from '../bridge/types'
import { h } from './dom'

export interface LensMirror {
  slots(): Array<{ spec: TextSlotSpec; text: string; brightness: Brightness }>
  onChange(cb: () => void): () => void
  /** What the simulator's temple controls send. */
  input(kind: 'tap' | 'double_tap'): void
}

// Glyph spacing measured on the simulator (tools/lens-probe/pair-table.ts). LVGL v8 steps the pen a whole
// number of pixels per glyph, and the step depends on the next letter (kerning): "AA" is 12 px, "AN" 13.
const F = font as typeof font & { step?: Record<string, number>; kern?: Record<string, number>; space?: number; beforeSpace?: Record<string, number>; spaceBefore?: Record<string, number> }
const INTEGER = glyphData.advances as Record<string, number>
const STEP = F.step ?? {}
const KERN = F.kern ?? {}
const SPACE = F.space ?? INTEGER[' ']
const BEFORE_SPACE = F.beforeSpace ?? {}
const SPACE_BEFORE = F.spaceBefore ?? {}
const FALLBACK = Math.max(...Object.values(INTEGER))
/** Pixels from this glyph's pen position to the next one's. */
export function stepOf(ch: string, next: string | undefined): number {
  if (ch === ' ') return next !== undefined ? (SPACE_BEFORE[next] ?? SPACE) : SPACE
  const base = STEP[ch] ?? INTEGER[ch] ?? FALLBACK
  if (next === ' ') return BEFORE_SPACE[ch] ?? base
  return next === undefined ? base : base + (KERN[ch + next] ?? 0)
}
const ALPHA = glyphData.brightnessAlpha as Record<string, number>
const CELL = new Map([...font.chars].map((c, i) => [c, i]))

let atlas: Promise<HTMLImageElement> | null = null
const loadAtlas = () =>
  (atlas ??= new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = atlasUrl
  }))

/** Glyph positions for one line of lens text: pen x per character, as the firmware lays it out. */
export function layoutLine(text: string, x: number): Array<{ ch: string; x: number }> {
  const out: Array<{ ch: string; x: number }> = []
  const cs = [...text]
  let pen = x
  cs.forEach((ch, i) => {
    out.push({ ch, x: pen })
    pen += stepOf(ch, cs[i + 1])
  })
  return out
}

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, m: LensMirror) {
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 576, 288)
  for (const { spec, text, brightness } of m.slots()) {
    const pad = spec.padding ?? 0
    ctx.save()
    ctx.beginPath()
    ctx.rect(spec.x, spec.y, spec.width, spec.height) // the firmware clips text to its container
    ctx.clip()
    ctx.globalAlpha = (ALPHA[String(brightness)] ?? 255) / 255
    for (const g of layoutLine(text, spec.x + pad)) {
      const i = CELL.get(g.ch)
      if (i === undefined) continue // a space, or a character the lens can't draw
      const sx = (i % font.cols) * font.cellW
      const sy = Math.floor(i / font.cols) * font.cellH
      ctx.drawImage(img, sx, sy, font.cellW, font.cellH, g.x - font.originX, spec.y + pad, font.cellW, font.cellH)
    }
    ctx.restore()
  }
  canvas.setAttribute('aria-label', `On the glasses: ${m.slots().map(s => s.text.trim()).filter(Boolean).join('. ') || 'nothing'}`)
}

/** The lens, live, with the temple controls under it. */
export function g2Lens(m: LensMirror): HTMLElement {
  const canvas = h('canvas', { class: 'g2-canvas', width: 576, height: 288, role: 'img' })
  let queued = false
  const redraw = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      void loadAtlas().then(img => draw(canvas, img, m))
    })
  }
  // Stop listening once the screen that showed it is gone (drawn, then removed).
  let shown = false
  const off = m.onChange(() => (canvas.isConnected ? ((shown = true), redraw()) : shown ? off() : redraw()))
  const tap = h('button', { class: 'g2-ctl', onclick: () => m.input('tap') }, 'Tap')
  const dbl = h('button', { class: 'g2-ctl', onclick: () => m.input('double_tap') }, 'Double tap')
  const wrap = h(
    'div',
    { class: 'g2' },
    h('div', { class: 'g2-frame' }, canvas),
    h('div', { class: 'g2-bar' }, h('span', { class: 'g2-label' }, 'G2 lens · rehearsal'), h('span', { class: 'g2-ctls' }, tap, dbl)),
  )
  redraw()
  return wrap
}
