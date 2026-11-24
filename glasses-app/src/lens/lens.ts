// The lens as the app sees it: build the layout page, then show LensViews.
// Writes go through the RenderScheduler (G10): latest state wins, one write
// in flight, the cue first, failures retried, latency measured.
import type { LensBridge, PageResult } from '../bridge/types'
import { lensPage, SLOT_ORDER, type SlotName } from './layout'
import { composeFrame, type Frame } from './renderer'
import { RenderScheduler, type SchedulerStats } from './scheduler'
import type { LensView } from './view'

/** The fact first, then its source, then the teammate line, then status. */
export const WRITE_PRIORITY: SlotName[] = ['cue', 'label', 'mate', 'status']

export class Lens {
  lastFrame: Frame | null = null
  private scheduler: RenderScheduler

  constructor(
    private bridge: LensBridge,
    opts: { now?: () => number; log?: (line: string) => void } = {},
  ) {
    this.scheduler = new RenderScheduler(bridge, { priority: WRITE_PRIORITY, ...opts })
  }

  create(): Promise<PageResult> {
    return this.bridge.createPage(lensPage())
  }

  /** Re-apply the layout. A rebuild blanks the page, so everything is redrawn. */
  async rebuild(): Promise<boolean> {
    const ok = await this.bridge.rebuildPage(lensPage())
    if (ok) this.scheduler.reset()
    return ok
  }

  /** Queue a view; returns at once. `requestedAt` = when the triggering event
   *  arrived, so latency covers the whole path to the glasses. */
  show(view: LensView, requestedAt?: number): Frame {
    const frame = composeFrame(view)
    this.lastFrame = frame
    for (const slot of SLOT_ORDER) {
      const c = frame[slot]
      if (c.fit?.dropped.length) console.warn(`[lens] ${slot}: dropped unshowable chars ${JSON.stringify(c.fit.dropped)}`)
      this.scheduler.set(slot, c.text, c.brightness, requestedAt)
    }
    return frame
  }

  /** Resolves when the glasses show the latest view. */
  idle(): Promise<void> {
    return this.scheduler.idle()
  }

  get stats(): SchedulerStats {
    return this.scheduler.stats
  }

  shownText(slot: SlotName): string | undefined {
    return this.scheduler.shownText(slot)
  }

  /** Called after each successful write; used to time "event → cue visible". */
  onWrite(cb: (slot: SlotName, text: string, at: number) => void): () => void {
    return this.scheduler.onWrite((slot, text, at) => cb(slot as SlotName, text, at))
  }
}
