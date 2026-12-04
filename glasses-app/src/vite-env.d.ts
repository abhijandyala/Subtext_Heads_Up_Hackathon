/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** WebSocket URL of Adhvik's service or the fake gateway. */
  readonly VITE_GATEWAY_URL?: string
  /** Rokid Step 3: the speech service's SUBTEXT_TOKEN, sent as ?token= on the gateway URL. */
  readonly VITE_GATEWAY_TOKEN?: string
  readonly VITE_TALK_ID?: string
  readonly VITE_NOTES_URL?: string
  readonly VITE_NOTES_TOKEN?: string
}

/** mammoth's prebuilt browser bundle (P3: Word files on the phone). */
declare module 'mammoth/mammoth.browser.js'
