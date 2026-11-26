import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import type { Config } from '../src/config.ts'
import { startService, type Service } from '../src/service.ts'
import { FakeTelegram } from '../tools/fake-telegram.ts'

// Deliberately not token-shaped, so the secret scan never trips on tests.
export const TOKEN = '123456:fake-test-token'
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
export async function running() {
  const tg = await new FakeTelegram(TOKEN).start()
  const dir = mkdtempSync(join(tmpdir(), 'notes-'))
  cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }))
  const config: Config = { token: TOKEN, apiRoot: tg.url, dbPath: join(dir, 'notes.db'), port: 0, pollTimeoutS: 1 }
  const logs: string[] = []
  const svc = await startService(config, { log: l => logs.push(l) })
  cleanups.push(() => svc.stop())
  /** Wait until every update pushed so far is handled and confirmed. */
  const settle = async () => {
    await until('updates handled', () => tg.pending().every(id => id < (svc.poller.offset ?? 0)))
  }
  return { tg, svc, logs, settle }
}

export type Running = Awaited<ReturnType<typeof running>>
export type { Service }
