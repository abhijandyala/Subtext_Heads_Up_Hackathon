// SDK-free description of everything the app needs from the glasses.
// Only src/bridge/real.ts may import '@evenrealities/even_hub_sdk'.
// Everything else (session logic, lens layout, input, audio) talks to this
// interface, so it can run under Vitest or in a plain browser with the fake.

/** Firmware text brightness: 0 (dimmest, nearly invisible) … 4 (brightest). */
export type Brightness = 0 | 1 | 2 | 3 | 4

/** One text container on the lens. Callers address slots by name only;
 *  the bridge owns container IDs so an ID/name mismatch can't happen. */
export interface TextSlotSpec {
  name: string // ≤16 chars, unique per page
  x: number // 0–576
  y: number // 0–288
  width: number
  height: number
  brightness?: Brightness // default 4
  /** Exactly one slot per page must capture input. */
  capture?: boolean
  initialText?: string
  padding?: number // 0–32, default 0
}

export interface PageSpec {
  slots: TextSlotSpec[]
}

export type PageResult = 'success' | 'invalid' | 'oversize' | 'outOfMemory' | 'error'

/** Input envelopes exactly as the SDK delivers them, minus SDK classes.
 *  Numbers are the SDK enum values (see docs/sdk-notes.md). */
export interface RawInputEvent {
  sysEvent?: { eventType?: number; eventSource?: number; systemExitReasonCode?: number }
  textEvent?: { eventType?: number; containerName?: string }
  listEvent?: { eventType?: number; containerName?: string; currentSelectItemIndex?: number }
  menuItemClickEvent?: { itemID?: number }
  /** ms, performance.now() when the bridge received it */
  receivedAt: number
}

export type MicSource = 'glasses' | 'phone'
export type SpeakerRole = 'self' | 'other' | 'unknown'

export interface AudioFrame {
  /** PCM s16le, 16 kHz, mono */
  pcm: Uint8Array
  source: MicSource
  /** Raw glasses direction tag, null for phone mic / older hosts. */
  direction: number | null
  /** Even app's own guess; a hint, not an identity claim. */
  speakerRole: SpeakerRole
  /** ms, performance.now() when the bridge received it */
  receivedAt: number
}

export type Unsubscribe = () => void

export interface LensBridge {
  readonly kind: 'real' | 'fake'
  /** Build the page. Call once per app start (createStartUpPageContainer). */
  createPage(page: PageSpec): Promise<PageResult>
  /** Replace the whole page (rebuildPageContainer). Brief flicker; all slot
   *  state is reset. Only valid after createPage succeeded. */
  rebuildPage(page: PageSpec): Promise<boolean>
  /** In-place, flicker-free text update of one slot. Resolves false on failure. */
  setText(slot: string, text: string, brightness?: Brightness): Promise<boolean>
  /** Only valid after createPage succeeded. */
  startMic(source?: MicSource): Promise<boolean>
  stopMic(): Promise<boolean>
  /** 'confirm' shows the system exit dialog (required on the root page). */
  exit(mode: 'confirm' | 'immediate'): Promise<boolean>
  onInput(cb: (e: RawInputEvent) => void): Unsubscribe
  onAudio(cb: (f: AudioFrame) => void): Unsubscribe
  /** Persistent across app restarts (browser localStorage is not). */
  getItem(key: string): Promise<string>
  setItem(key: string, value: string): Promise<boolean>
}

export const LENS_WIDTH = 576
export const LENS_HEIGHT = 288
export const MAX_TEXT_SLOTS = 4 // our own cap: older simulators rejected >4 containers
export const MAX_SLOT_NAME = 16

/** Shared validation so the fake rejects exactly what the device would. */
export function validatePage(page: PageSpec): string | null {
  const { slots } = page
  if (slots.length === 0) return 'page has no slots'
  if (slots.length > MAX_TEXT_SLOTS) return `more than ${MAX_TEXT_SLOTS} slots`
  const captures = slots.filter(s => s.capture).length
  if (captures !== 1) return `exactly one slot must capture input (found ${captures})`
  const names = new Set<string>()
  for (const s of slots) {
    if (!s.name || s.name.length > MAX_SLOT_NAME) return `bad slot name "${s.name}"`
    if (names.has(s.name)) return `duplicate slot name "${s.name}"`
    names.add(s.name)
    if (s.x < 0 || s.y < 0 || s.width <= 0 || s.height <= 0) return `slot "${s.name}" has bad geometry`
    if (s.x + s.width > LENS_WIDTH || s.y + s.height > LENS_HEIGHT) return `slot "${s.name}" is off the lens`
    if (s.brightness !== undefined && (s.brightness < 0 || s.brightness > 4)) return `slot "${s.name}" bad brightness`
    if (s.padding !== undefined && (s.padding < 0 || s.padding > 32)) return `slot "${s.name}" bad padding`
  }
  return null
}
