// The lens as the app sees it: build the layout page, then show LensViews.
// G8: writes changed slots directly. G10 puts a render scheduler in between.
import type { LensBridge, PageResult } from '../bridge/types'
import { lensPage, SLOT_ORDER, type SlotName } from './layout'
import { composeFrame, type Frame } from './renderer'
import type { LensView } from './view'

export class Lens {
  private shown: Partial<Record<SlotName, { text: string; brightness: number }>> = {}
  lastFrame: Frame | null = null

  constructor(private bridge: LensBridge) {}

  create(): Promise<PageResult> {
    return this.bridge.createPage(lensPage())
  }

  /** Re-apply the layout (e.g. the probe switched pages). Forgets what was shown. */
  async rebuild(): Promise<boolean> {
    this.shown = {}
    return this.bridge.rebuildPage(lensPage())
  }

  async show(view: LensView): Promise<Frame> {
    const frame = composeFrame(view)
    this.lastFrame = frame
    for (const slot of SLOT_ORDER) {
      const want = frame[slot]
      const have = this.shown[slot]
      if (have && have.text === want.text && have.brightness === want.brightness) continue
      const ok = await this.bridge.setText(slot, want.text, want.brightness)
      if (ok) this.shown[slot] = { text: want.text, brightness: want.brightness }
      for (const f of [want.fit].filter(Boolean)) {
        if (f!.dropped.length) console.warn(`[lens] ${slot}: dropped unshowable chars ${JSON.stringify(f!.dropped)}`)
      }
    }
    return frame
  }
}
