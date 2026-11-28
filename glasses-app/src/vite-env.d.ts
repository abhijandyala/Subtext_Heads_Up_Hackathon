/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** WebSocket URL of Adhvik's service or the fake gateway. */
  readonly VITE_GATEWAY_URL?: string
  readonly VITE_TALK_ID?: string
  readonly VITE_NOTES_URL?: string
  readonly VITE_NOTES_TOKEN?: string
}

/** mammoth's prebuilt browser bundle (P3: Word files on the phone). */
declare module 'mammoth/mammoth.browser.js'
