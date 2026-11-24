import type { LensBridge } from './types'

export type BridgeKind = 'real' | 'fake'

/** Pick the bridge. The real one is loaded lazily so the fake build never
 *  touches the SDK (it waits forever for a host app that isn't there). */
export async function createLensBridge(kind: BridgeKind): Promise<LensBridge> {
  if (kind === 'fake') {
    const { createFakeBridge } = await import('./fake')
    return createFakeBridge()
  }
  const { createRealBridge } = await import('./real')
  return createRealBridge()
}

/** `?bridge=fake` in the URL runs the app in a normal browser without the simulator. */
export function bridgeKindFromUrl(search = globalThis.location?.search ?? ''): BridgeKind {
  return new URLSearchParams(search).get('bridge') === 'fake' ? 'fake' : 'real'
}

export * from './types'
