// The ONLY module allowed to import the Even Hub SDK (enforced by a test).
import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerUpgrade,
  StartUpPageCreateResult,
  AudioInputSource,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import {
  validatePage,
  type AudioFrame,
  type Brightness,
  type LensBridge,
  type MicSource,
  type PageResult,
  type PageSpec,
  type RawInputEvent,
  type SpeakerRole,
} from './types'

/** Firmware limit for textContainerUpgrade content. */
const MAX_UPGRADE_CHARS = 2000

const RESULT_NAMES: Record<number, PageResult> = {
  [StartUpPageCreateResult.success]: 'success',
  [StartUpPageCreateResult.invalid]: 'invalid',
  [StartUpPageCreateResult.oversize]: 'oversize',
  [StartUpPageCreateResult.outOfMemory]: 'outOfMemory',
}

export async function createRealBridge(): Promise<LensBridge> {
  const sdk: EvenAppBridge = await waitForEvenAppBridge()
  return new RealBridge(sdk)
}

class RealBridge implements LensBridge {
  readonly kind = 'real' as const
  private slotIds = new Map<string, number>()
  private pageCreated = false
  private pageAttempted = false
  private inputListeners = new Set<(e: RawInputEvent) => void>()
  private audioListeners = new Set<(f: AudioFrame) => void>()

  constructor(private sdk: EvenAppBridge) {
    // One SDK subscription for the app's lifetime; fan out internally.
    sdk.onEvenHubEvent(event => this.dispatch(event))
  }

  async createPage(page: PageSpec): Promise<PageResult> {
    const problem = validatePage(page)
    if (problem) {
      console.error('[bridge] invalid page:', problem)
      return 'invalid'
    }
    // Community hardware notes: a failed retry blocks input for ~2 s, so we
    // latch "attempted", not "succeeded".
    if (this.pageAttempted) {
      console.warn('[bridge] createPage called twice; ignoring')
      return this.pageCreated ? 'success' : 'error'
    }
    this.pageAttempted = true

    const textObject = this.toContainers(page)

    try {
      const code = await this.sdk.createStartUpPageContainer(
        new CreateStartUpPageContainer({ containerTotalNum: textObject.length, textObject }),
      )
      let result = RESULT_NAMES[code] ?? 'error'
      // The host accepts the startup page once per app session. After a
      // WebView reload (Vite hot reload, possibly an Android cold start) it
      // answers 'invalid' even though the page is valid (we validated above),
      // so replace the existing page instead.
      if (result === 'invalid') {
        console.warn('[bridge] startup page rejected (page already exists?); rebuilding instead')
        const rebuilt = await this.sdk.rebuildPageContainer(
          new RebuildPageContainer({ containerTotalNum: textObject.length, textObject }),
        )
        if (rebuilt) result = 'success'
      }
      this.pageCreated = result === 'success'
      return result
    } catch (err) {
      console.error('[bridge] createPage threw', err)
      return 'error'
    }
  }

  async rebuildPage(page: PageSpec): Promise<boolean> {
    const problem = validatePage(page)
    if (problem || !this.pageCreated) {
      console.error('[bridge] cannot rebuild:', problem ?? 'page not created yet')
      return false
    }
    const textObject = this.toContainers(page)
    try {
      return await this.sdk.rebuildPageContainer(
        new RebuildPageContainer({ containerTotalNum: textObject.length, textObject }),
      )
    } catch (err) {
      console.error('[bridge] rebuildPage threw', err)
      return false
    }
  }

  private toContainers(page: PageSpec) {
    this.slotIds.clear()
    return page.slots.map((s, i) => {
      const id = i + 1
      this.slotIds.set(s.name, id)
      return new TextContainerProperty({
        xPosition: s.x,
        yPosition: s.y,
        width: s.width,
        height: s.height,
        borderWidth: 0,
        borderColor: 0,
        paddingLength: s.padding ?? 0,
        containerID: id,
        containerName: s.name,
        content: s.initialText ?? ' ',
        textColor: s.brightness ?? 4,
        isEventCapture: s.capture ? 1 : 0,
      })
    })
  }

  async setText(slot: string, text: string, brightness?: Brightness): Promise<boolean> {
    const id = this.slotIds.get(slot)
    if (id === undefined || !this.pageCreated) {
      console.warn(`[bridge] setText on unknown slot "${slot}" or before page exists`)
      return false
    }
    // An empty string may be ignored by firmware; a space reliably clears.
    const content = (text.length === 0 ? ' ' : text).slice(0, MAX_UPGRADE_CHARS)
    try {
      return await this.sdk.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: id,
          containerName: slot,
          content,
          ...(brightness === undefined ? {} : { textColor: brightness }),
        }),
      )
    } catch (err) {
      console.error('[bridge] setText threw', err)
      return false
    }
  }

  async startMic(source: MicSource = 'glasses'): Promise<boolean> {
    if (!this.pageCreated) {
      console.warn('[bridge] startMic before page exists (would silently fail)')
      return false
    }
    const sdkSource = source === 'phone' ? AudioInputSource.Phone : AudioInputSource.Glasses
    try {
      return await this.sdk.audioControl(true, sdkSource)
    } catch (err) {
      console.error('[bridge] startMic threw', err)
      return false
    }
  }

  async stopMic(): Promise<boolean> {
    try {
      return await this.sdk.audioControl(false)
    } catch (err) {
      console.error('[bridge] stopMic threw', err)
      return false
    }
  }

  async exit(mode: 'confirm' | 'immediate'): Promise<boolean> {
    return this.sdk.shutDownPageContainer(mode === 'confirm' ? 1 : 0)
  }

  onInput(cb: (e: RawInputEvent) => void) {
    this.inputListeners.add(cb)
    return () => void this.inputListeners.delete(cb)
  }

  onAudio(cb: (f: AudioFrame) => void) {
    this.audioListeners.add(cb)
    return () => void this.audioListeners.delete(cb)
  }

  getItem(key: string) {
    return this.sdk.getLocalStorage(key)
  }

  setItem(key: string, value: string) {
    return this.sdk.setLocalStorage(key, value)
  }

  private dispatch(event: EvenHubEvent) {
    const receivedAt = performance.now()

    const audio = event.audioEvent
    if (audio?.audioPcm) {
      const frame: AudioFrame = {
        pcm: audio.audioPcm,
        source: audio.source === AudioInputSource.Phone ? 'phone' : 'glasses',
        direction: audio.direction ?? null,
        speakerRole: (audio.speakerRole as SpeakerRole) ?? 'unknown',
        receivedAt,
      }
      for (const cb of this.audioListeners) cb(frame)
      return
    }

    // Copy plain fields only; eventType stays undefined when the wire omitted it.
    const raw: RawInputEvent = { receivedAt }
    if (event.sysEvent) {
      raw.sysEvent = {
        eventType: event.sysEvent.eventType,
        eventSource: event.sysEvent.eventSource,
        systemExitReasonCode: event.sysEvent.systemExitReasonCode,
      }
    }
    if (event.textEvent) {
      raw.textEvent = { eventType: event.textEvent.eventType, containerName: event.textEvent.containerName }
    }
    if (event.listEvent) {
      raw.listEvent = {
        eventType: event.listEvent.eventType,
        containerName: event.listEvent.containerName,
        currentSelectItemIndex: event.listEvent.currentSelectItemIndex,
      }
    }
    if (event.menuItemClickEvent) raw.menuItemClickEvent = { itemID: event.menuItemClickEvent.itemID }

    if (raw.sysEvent || raw.textEvent || raw.listEvent || raw.menuItemClickEvent) {
      for (const cb of this.inputListeners) cb(raw)
    }
  }
}
