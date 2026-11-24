// Dev-only page (probe.html) that renders whatever a measurement script asks,
// so tools/lens-probe can screenshot the simulator lens and measure fonts,
// layouts and render timing. Not part of the app bundle.
import { createLensBridge } from '../bridge'
import type { Brightness, TextSlotSpec } from '../bridge/types'
import { Lens } from '../lens/lens'
import type { LensView } from '../lens/view'

type Command =
  | { id: number; cmd: 'page'; slots: TextSlotSpec[] }
  | { id: number; cmd: 'set'; texts: Record<string, string>; brightness?: Record<string, Brightness> }
  | { id: number; cmd: 'eval'; module: string; fn: string; args: unknown[] }

const status = document.getElementById('probe')!
const url = new URLSearchParams(location.search).get('probe') ?? 'ws://localhost:8790'

const bridge = await createLensBridge('real')
const initial: TextSlotSpec[] = [{ name: 'probe', x: 0, y: 0, width: 576, height: 288, capture: true, initialText: 'probe ready' }]
const created = await bridge.createPage({ slots: initial })
status.textContent = `page ${created}; connecting to ${url}`

// Extra handlers for higher-level checks (layout, LensView rendering).
const lens = new Lens(bridge)
const handlers: Record<string, (args: unknown[]) => Promise<unknown>> = {
  'lens.page': async () => lens.rebuild(),
  'lens.view': async ([view]) => {
    const frame = await lens.show(view as LensView)
    return Object.fromEntries(Object.entries(frame).map(([slot, c]) => [slot, { text: c.text, width: c.fit?.width ?? 0, steps: c.fit?.steps ?? [] }]))
  },
}

// Each tool run opens its own server, so keep reconnecting.
function connect() {
  const ws = new WebSocket(url)
  ws.onopen = () => (status.textContent = `page ${created}; connected to ${url}`)
  ws.onclose = () => {
    status.textContent = `page ${created}; waiting for a tool on ${url}`
    setTimeout(connect, 1000)
  }
  ws.onmessage = ev => void handle(ws, ev)
}
connect()

async function handle(ws: WebSocket, ev: MessageEvent) {
  const c = JSON.parse(String(ev.data)) as Command
  const t0 = performance.now()
  let ok: unknown = false
  try {
    if (c.cmd === 'page') ok = await bridge.rebuildPage({ slots: c.slots })
    else if (c.cmd === 'set') {
      const results: Record<string, boolean> = {}
      for (const [slot, text] of Object.entries(c.texts)) {
        results[slot] = await bridge.setText(slot, text, c.brightness?.[slot])
      }
      ok = results
    } else if (c.cmd === 'eval') {
      const handler = handlers[`${c.module}.${c.fn}`]
      ok = handler ? await handler(c.args) : `no handler ${c.module}.${c.fn}`
    }
  } catch (err) {
    ok = `error: ${(err as Error).message}`
  }
  ws.send(JSON.stringify({ id: c.id, ok, ms: Math.round((performance.now() - t0) * 10) / 10 }))
}
