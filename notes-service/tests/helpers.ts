import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { WebSocket } from 'ws'
import type { Config } from '../src/config.ts'
import { startService, type Service, type TimingEvent } from '../src/service.ts'
import { FakeTelegram } from '../tools/fake-telegram/server.ts'

// Deliberately not token-shaped, so the secret scan never trips on tests.
export const TOKEN = '123456:fake-test-token'
export const APP_TOKEN = 'test-app-token'
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c()
})

export async function until(what: string, check: () => boolean, ms = 5000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return
    await sleep(20)
  }
  throw new Error(`timed out: ${what}`)
}

/** A running service on a fake Bot API with an empty database. */
export async function running(extra: Partial<Config> = {}) {
  const tg = await new FakeTelegram(TOKEN).start()
  const dir = mkdtempSync(join(tmpdir(), 'notes-'))
  cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }))
  const config: Config = { token: TOKEN, apiRoot: tg.url, dbPath: join(dir, 'notes.db'), port: 0, pollTimeoutS: 1, appToken: APP_TOKEN, resendMs: 250, cardEveryMs: 150, ...extra }
  const logs: string[] = []
  const timings: TimingEvent[] = []
  let svc = await startService(config, { log: l => logs.push(l), timing: e => timings.push(e) })
  let stopped = false
  cleanups.push(() => (stopped ? undefined : svc.stop()))
  /** Wait until every update pushed so far is handled and confirmed. */
  const settle = async () => {
    await until('updates handled', () => tg.idle && tg.pending().every(id => id < (out.svc.poller.offset ?? 0)))
  }
  /** Stop and start again on the same database (a restart mid-session). */
  const restart = async (between?: () => void) => {
    stopped = true
    await svc.stop()
    between?.()
    svc = await startService(config, { log: l => logs.push(l), timing: e => timings.push(e) })
    stopped = false
    out.svc = svc
    return svc
  }
  const out = { tg, svc, logs, timings, settle, restart, config }
  return out
}

export type Running = Awaited<ReturnType<typeof running>>
export type { Service }

export type RelayMsg = { v: number; type: string; msg_id: string } & Record<string, unknown>

/**
 * A stand-in for the glasses app on the notes relay. With `autoAck` it reports
 * `delivered` for every teammate_note it receives, like NotesClient does.
 */
export async function fakeApp(port: number, opts: { talk_id: string; session_id: string; app_token?: string; autoAck?: boolean; hello?: boolean }) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`)
  const got: RelayMsg[] = []
  let closed: { code: number; reason: string } | null = null
  let n = 0
  const send = (body: Record<string, unknown>) => ws.send(JSON.stringify({ v: 0, msg_id: `app-${++n}`, ...body }))
  ws.on('message', data => {
    const m = JSON.parse(data.toString()) as RelayMsg
    got.push(m)
    if (opts.autoAck !== false && m.type === 'teammate_note') send({ type: 'note_state', session_id: opts.session_id, note_id: m.note_id, revision: m.revision, state: 'delivered' })
  })
  ws.on('close', (code, reason) => (closed = { code, reason: reason.toString() }))
  await new Promise<void>((resolve, reject) => (ws.once('open', () => resolve()), ws.once('error', reject)))
  cleanups.push(() => ws.terminate())
  if (opts.hello !== false) send({ type: 'relay_hello', talk_id: opts.talk_id, session_id: opts.session_id, app_token: opts.app_token ?? APP_TOKEN })
  return {
    ws,
    got,
    send,
    closed: () => closed,
    notes: (noteId?: string) => got.filter(m => m.type === 'teammate_note' && (!noteId || m.note_id === noteId)),
    report: (note_id: string, revision: number, state: string) => send({ type: 'note_state', session_id: opts.session_id, note_id, revision, state }),
    close: () => ws.close(),
    drop: () => ws.terminate(),
  }
}
