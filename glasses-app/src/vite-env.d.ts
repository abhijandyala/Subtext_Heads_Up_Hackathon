/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** WebSocket URL of Adhvik's service or the fake gateway. */
  readonly VITE_GATEWAY_URL?: string
}
