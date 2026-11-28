// T0 against a fake Bot API: boot order, replies, replays, restarts, conflicts.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { loadConfig, redactor, type Config } from '../src/config.ts'
import { startService, type Service } from '../src/service.ts'
import { Store } from '../src/store.ts'
import { FakeTelegram } from '../tools/fake-telegram/server.ts'

// Deliberately not token-shaped, so the secret scan never trips on tests.
const TOKEN = '123456:fake-test-token'
const ADHVIK = { id: 501, first_name: 'Adhvik' }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c()
})

async function setup() {
  const tg = await new FakeTelegram(TOKEN).start()
  const dir = mkdtempSync(join(tmpdir(), 'notes-svc-'))
  cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }))
  const config: Config = { token: TOKEN, apiRoot: tg.url, dbPath: join(dir, 'notes.db'), port: 0, pollTimeoutS: 1 }
  const logs: string[] = []
  const boot = async (extra: Partial<Parameters<typeof startService>[1]> = {}) => {
    const svc = await startService(config, { log: l => logs.push(l), ...extra })
    cleanups.push(() => svc.stop())
    return svc
  }
  return { tg, config, logs, boot }
}

async function until(what: string, check: () => boolean, ms = 5000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return
    await sleep(20)
  }
  throw new Error(`timed out: ${what}`)
}
/** Wait until the service has confirmed everything queued (it polled past it). */
const drained = (svc: Service, tg: FakeTelegram, handled: number) => until('updates handled', () => svc.poller.handled >= handled && tg.idle && tg.pending().every(id => id < (svc.poller.offset ?? 0)))

describe('notes-service boot', () => {
  it('removes any webhook without dropping queued updates, then registers commands once', async () => {
    const { tg, boot } = await setup()
    const svc = await boot()
    const del = tg.callsTo('deleteWebhook')
    expect(del).toHaveLength(1)
    expect(del[0].payload.drop_pending_updates).toBe(false)
    expect(tg.callsTo('setMyCommands')[0].payload).toMatchObject({ scope: { type: 'all_private_chats' } })
    expect((tg.callsTo('setMyCommands')[0].payload.commands as Array<{ command: string }>).map(c => c.command)).toEqual(['start', 'status', 'withdraw', 'help', 'next', 'conflicts', 'stop'])
    await svc.stop()
    cleanups.pop()
    await boot()
    expect(tg.callsTo('setMyCommands')).toHaveLength(2) // private + group (T15); unchanged profile: not re-sent
    expect(tg.callsTo('setMyCommands')[1].payload).toMatchObject({ scope: { type: 'all_group_chats' } })
    expect((tg.callsTo('setMyCommands')[1].payload.commands as Array<{ command: string }>).map(c => c.command)).toEqual(['note', 'withdraw', 'help'])
    expect(tg.callsTo('deleteWebhook')).toHaveLength(2)
  })

  it('answers /start, /help and an unpaired message', async () => {
    const { tg, boot } = await setup()
    const svc = await boot()
    tg.text(ADHVIK, '/start')
    tg.text(ADHVIK, '/start AbCdEf0123456789_-xyzQ')
    tg.text(ADHVIK, '/help')
    tg.text(ADHVIK, 'Mention the pilot')
    await drained(svc, tg, 4)
    expect(tg.sent.map(s => s.text)).toEqual([copy.welcome, copy.invite.unknown, copy.help, copy.notPaired])
    expect(tg.sent.every(s => s.chat_id === ADHVIK.id)).toBe(true)
  })

  it('handles a replayed update once: no new rows, no second reply', async () => {
    const { tg, boot } = await setup()
    const svc = await boot()
    const u = tg.text(ADHVIK, '/start')
    await drained(svc, tg, 1)
    const rows = svc.store.counts()
    tg.replay(u) // Telegram redelivers the same update_id
    await drained(svc, tg, 2)
    expect(tg.sent).toHaveLength(1)
    expect(svc.store.counts()).toEqual({ ...rows, kv: rows.kv })
  })

  it('does not re-handle old updates after a restart (offset kept in SQLite)', async () => {
    const { tg, boot } = await setup()
    let svc = await boot()
    tg.text(ADHVIK, '/start')
    tg.text(ADHVIK, '/help')
    await until('two replies', () => tg.sent.length === 2)
    // Stop before the next poll confirms them: Telegram still has both queued.
    await svc.stop()
    cleanups.pop()
    svc = await boot()
    tg.text(ADHVIK, '/status')
    await until('third reply', () => tg.sent.length === 3)
    await sleep(300)
    expect(tg.sent.map(s => s.text)).toEqual([copy.welcome, copy.help, copy.statusNotPaired])
  })

  it('still sends nothing twice when the offset is lost (the update log catches it)', async () => {
    const { tg, config, boot, logs } = await setup()
    let svc = await boot()
    const u = tg.text(ADHVIK, '/start')
    await drained(svc, tg, 1)
    await svc.stop()
    cleanups.pop()
    const db = new Store(config.dbPath)
    db.deleteKv('poll_offset')
    db.close()
    tg.replay(u)
    svc = await boot()
    await drained(svc, tg, 1)
    expect(logs.join('\n')).toContain(`update ${u.update_id} seen before: skipped`)
    await sleep(200)
    expect(tg.sent).toHaveLength(1)
  })

  it('waits out a 429 and sends once', async () => {
    const { tg, boot } = await setup()
    const svc = await boot()
    tg.failNext.set('sendMessage', { status: 429, retryAfterS: 1 })
    tg.text(ADHVIK, '/help')
    await until('reply', () => tg.sent.length === 1, 4000)
    expect(tg.callsTo('sendMessage')).toHaveLength(2) // the refused attempt + the real one
    await drained(svc, tg, 1)
    expect(tg.sent).toHaveLength(1)
  })

  it('never retries a send that failed with a 5xx (it may have gone through)', async () => {
    const { tg, boot, logs } = await setup()
    const svc = await boot()
    tg.failNext.set('sendMessage', { status: 500 })
    tg.text(ADHVIK, '/help')
    tg.text(ADHVIK, '/start')
    await drained(svc, tg, 2)
    expect(tg.callsTo('sendMessage')).toHaveLength(2) // one each, no retry
    expect(tg.sent.map(s => s.text)).toEqual([copy.welcome])
    expect(logs.join('\n')).toMatch(/update \d+ failed/)
  })

  it('stops polling with a clear error on a 409 conflict', async () => {
    const { tg, boot, logs } = await setup()
    tg.conflict = true
    const fatal: string[] = []
    const svc = await boot({ onFatal: (state) => fatal.push(state) })
    await until('conflict', () => svc.poller.state === 'conflict')
    expect(fatal).toEqual(['conflict'])
    expect(svc.health()).toMatchObject({ ok: false, polling: 'conflict' })
    expect(logs.join('\n')).toContain('another process is polling this bot')
  })

  it('refuses a second copy on the same database', async () => {
    const { boot } = await setup()
    await boot()
    await expect(boot().then(() => 'started')).rejects.toThrow(/already owns this bot's database/)
  })

  it('takes over a lock left by a dead process', async () => {
    const { config, boot } = await setup()
    writeFileSync(`${config.dbPath}.lock`, '999999')
    const svc = await boot() // (never hand the service itself to expect: grammY's API proxy turns any property into a call)
    expect(svc.health().bot).toBe('@speaking_cues_test_bot')
  })

  it('refuses a database that belongs to another bot', async () => {
    const { config } = await setup()
    const other = await new FakeTelegram('777777:other-fake-token').start()
    cleanups.push(() => other.stop())
    const first = await startService({ ...config, token: '777777:other-fake-token', apiRoot: other.url }, { log: () => {} })
    await first.stop()
    await expect(startService(config, { log: () => {} })).rejects.toThrow(/belongs to another bot \(id 777777\)/)
  })

  it('creates the data folder on a first run', async () => {
    const { config } = await setup()
    const svc = await startService({ ...config, dbPath: join(config.dbPath, '..', 'fresh', 'data', 'bot.db') }, { log: () => {} })
    cleanups.push(() => svc.stop())
    expect(svc.poller.state).not.toBe('conflict')
  })

  it('serves /health', async () => {
    const { tg, boot } = await setup()
    const svc = await boot()
    tg.text(ADHVIK, '/help')
    await drained(svc, tg, 1)
    const res = await fetch(`http://127.0.0.1:${svc.port}/health`)
    expect(res.status).toBe(200)
    const h = (await res.json()) as Record<string, unknown>
    expect(h).toMatchObject({ ok: true, bot: '@speaking_cues_test_bot', polling: 'running', updates_handled: 1, apps: 0 })
    expect(typeof h.last_update_at).toBe('string')
    expect(JSON.stringify(h)).not.toContain(TOKEN)
  })

  it('rejects a bad token at boot', async () => {
    const { config } = await setup()
    await expect(startService({ ...config, token: '123456:wrong' }, { log: () => {} })).rejects.toThrow(/rejected the bot token \(401\)/)
  })
})

describe('config', () => {
  it('explains a missing token', () => {
    expect(() => loadConfig({})).toThrow(/@BotFather/)
  })
  it('keeps one database per bot by default', () => {
    expect(loadConfig({ TELEGRAM_BOT_TOKEN: TOKEN }).dbPath).toMatch(/data\/bot-123456\.db$/)
  })
  it('redacts the token and anything token-shaped from log lines', () => {
    const redact = redactor(TOKEN)
    expect(redact(`GET https://api.telegram.org/bot${TOKEN}/getMe failed`)).toBe('GET https://api.telegram.org/bot<token>/getMe failed')
    const realShaped = ['4839574812', 'AAHsc3wq9fakefakefakefakefakefakeXY'].join(':')
    expect(redact(`oops ${realShaped}`)).toBe('oops <token>')
  })
})
