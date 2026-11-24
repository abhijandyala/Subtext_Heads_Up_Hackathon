// Drives probe.html running inside the simulator: send render commands,
// wait for them to land, take lens screenshots through the automation API.
import { WebSocketServer, type WebSocket } from 'ws'
import type { Brightness, TextSlotSpec } from '../../src/bridge/types'
import { decodePng, type Image } from './png'

export interface Probe {
  page(slots: TextSlotSpec[]): Promise<unknown>
  set(texts: Record<string, string>, brightness?: Record<string, Brightness>): Promise<{ ok: unknown; ms: number }>
  eval(module: string, fn: string, ...args: unknown[]): Promise<{ ok: unknown; ms: number }>
  screenshot(settleMs?: number): Promise<Image>
  screenshotPng(settleMs?: number): Promise<Uint8Array>
  close(): Promise<void>
}

export async function connectProbe(opts: { port?: number; simUrl?: string; timeoutMs?: number } = {}): Promise<Probe> {
  const port = opts.port ?? 8790
  const simUrl = opts.simUrl ?? 'http://127.0.0.1:9898'
  const wss = new WebSocketServer({ port })
  console.log(`[probe] waiting for probe.html on ws://localhost:${port} …`)
  const ws: WebSocket = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('probe page did not connect; is the simulator on probe.html?')), opts.timeoutMs ?? 60_000)
    wss.once('connection', socket => {
      clearTimeout(timer)
      resolve(socket)
    })
  })
  console.log('[probe] connected')

  let nextId = 1
  const pending = new Map<number, (v: { ok: unknown; ms: number }) => void>()
  ws.on('message', data => {
    const msg = JSON.parse(String(data)) as { id: number; ok: unknown; ms: number }
    pending.get(msg.id)?.(msg)
    pending.delete(msg.id)
  })
  const call = (body: Record<string, unknown>) =>
    new Promise<{ ok: unknown; ms: number }>(resolve => {
      const id = nextId++
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, ...body }))
    })

  const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  async function screenshotPng(settleMs = 120) {
    await wait(settleMs)
    const res = await fetch(`${simUrl}/api/screenshot/glasses`)
    return new Uint8Array(await res.arrayBuffer())
  }

  return {
    page: slots => call({ cmd: 'page', slots }).then(r => r.ok),
    set: (texts, brightness) => call({ cmd: 'set', texts, brightness }),
    eval: (module, fn, ...args) => call({ cmd: 'eval', module, fn, args }),
    screenshotPng,
    screenshot: async settleMs => decodePng(await screenshotPng(settleMs)),
    close: async () => {
      ws.close()
      await new Promise<void>(r => wss.close(() => r()))
    },
  }
}
