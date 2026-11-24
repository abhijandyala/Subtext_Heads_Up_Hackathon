// Dev-only page (probe.html) that renders whatever a measurement script asks,
// so tools/lens-probe can screenshot the simulator lens and measure fonts,
// layouts and render timing. Not part of the app bundle.
import { createLensBridge } from '../bridge'
import type { Brightness, LensBridge, TextSlotSpec } from '../bridge/types'
import { Lens } from '../lens/lens'
import { EMPTY_VIEW, type LensView } from '../lens/view'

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

// Optional per-write delay so the real SDK path behaves like hardware
// (~83 ms per textContainerUpgrade over BLE; the simulator answers in ~2 ms).
let writeDelayMs = 0
const delayed: LensBridge = Object.create(bridge)
delayed.setText = async (slot, text, brightness) => {
  if (writeDelayMs > 0) await new Promise(r => setTimeout(r, writeDelayMs))
  return bridge.setText(slot, text, brightness)
}

// Extra handlers for higher-level checks (layout, LensView rendering).
const lens = new Lens(delayed)
let burstRun = 0
const handlers: Record<string, (args: unknown[]) => Promise<unknown>> = {
  'lens.page': async () => lens.rebuild(),
  'lens.view': async ([view]) => {
    const frame = lens.show(view as LensView)
    await lens.idle()
    return Object.fromEntries(Object.entries(frame).map(([slot, c]) => [slot, { text: c.text, width: c.fit?.width ?? 0, steps: c.fit?.steps ?? [] }]))
  },
  // G10: n cue updates `spacingMs` apart, then wait until the lens is current.
  'probe.writeDelay': async ([ms]) => {
    writeDelayMs = ms as number
    return writeDelayMs
  },
  'lens.burst': async ([n, spacingMs]) => {
    burstRun += 1
    const before = lens.stats.writes
    const t0 = performance.now()
    for (let i = 1; i <= (n as number); i++) {
      lens.show({ ...EMPTY_VIEW, label: `BURST ${burstRun}`, cue: `Update ${i} of ${n}`, focus: 'cue' })
      if ((spacingMs as number) > 0) await new Promise(r => setTimeout(r, spacingMs as number))
    }
    await lens.idle()
    return { final: lens.shownText('cue'), writes: lens.stats.writes - before, ms: Math.round(performance.now() - t0) }
  },
  // How long do timers and single writes really take inside the WebView?
  'probe.timers': async () => {
    const timeouts: number[] = []
    for (let i = 0; i < 10; i++) {
      const t = performance.now()
      await new Promise(r => setTimeout(r, 5))
      timeouts.push(Math.round(performance.now() - t))
    }
    const ticks: number[] = []
    await new Promise<void>(resolve => {
      let last = performance.now()
      const id = setInterval(() => {
        const t = performance.now()
        ticks.push(Math.round(t - last))
        last = t
        if (ticks.length >= 10) {
          clearInterval(id)
          resolve()
        }
      }, 100)
    })
    const microtask = await new Promise<number>(resolve => {
      const t = performance.now()
      queueMicrotask(() => resolve(Math.round((performance.now() - t) * 1000) / 1000))
    })
    const writes: number[] = []
    for (let i = 0; i < 10; i++) {
      const t = performance.now()
      await bridge.setText('cue', `timing write ${i}`)
      writes.push(Math.round((performance.now() - t) * 10) / 10)
    }
    return { setTimeout5: timeouts, setInterval100: ticks, microtaskMs: microtask, setTextMs: writes }
  },
  // G10: latency per kind of change. "cueVisible" = time until the cue slot
  // shows the new fact (the scheduler writes it first); "allDone" = whole frame.
  'lens.latency': async ([rounds]) => {
    const out = { cueOnly: [] as number[], fullFrameCueVisible: [] as number[], fullFrameAllDone: [] as number[] }
    const base = { label: 'DECK · SLIDE 4', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, status: 'Listening', focus: 'cue' as const, sim: false }
    lens.show({ ...base, cue: 'warm-up' })
    await lens.idle()
    for (let i = 0; i < (rounds as number); i++) {
      // Only the cue changes: one write.
      let cueText = `First customer · ${i + 2} days`
      let t0 = performance.now()
      let cueAt = 0
      let off = lens.onWrite((slot, text, at) => slot === 'cue' && text === cueText && (cueAt = at))
      lens.show({ ...base, cue: cueText })
      await lens.idle()
      off()
      out.cueOnly.push(cueAt - t0)
      // Every slot changes: four writes, cue first.
      cueText = `Recurring revenue · $${30 + i}/month`
      t0 = performance.now()
      cueAt = 0
      off = lens.onWrite((slot, text, at) => slot === 'cue' && text === cueText && (cueAt = at))
      lens.show({ label: `DECK · SLIDE ${i + 5}`, cue: cueText, mate: { sender: 'Adhvik', text: `Mention pilot ${i}` }, status: `${20 - i} s left · move to ask`, focus: 'cue', sim: false })
      await lens.idle()
      off()
      out.fullFrameCueVisible.push(cueAt - t0)
      out.fullFrameAllDone.push(performance.now() - t0)
      // back to the base frame for the next round
      lens.show({ ...base, cue: `First customer · ${i + 2} days` })
      await lens.idle()
    }
    return { ...out, stats: lens.stats }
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
