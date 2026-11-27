// T0: boot order matters.
//   lock → database → getMe (token OK?) → this database belongs to this bot?
//   → deleteWebhook (keeping queued notes) → commands/profile → poll → /health
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname } from 'node:path'
import { GrammyError, type Bot } from 'grammy'
import { createBot } from './bot.ts'
import { botIdOf, redactor, type Config } from './config.ts'
import { COMMANDS, DESCRIPTION, SHORT_DESCRIPTION } from './copy.ts'
import { takeLock } from './lock.ts'
import { Poller, type PollState } from './poller.ts'
import { NotesRelay, RELAY_PATH } from './relay.ts'
import { Store } from './store.ts'

export interface Service {
  bot: Bot
  store: Store
  poller: Poller
  relay: NotesRelay
  /** What the glasses app must present on the relay (never logged). */
  appToken: string
  port: number
  health(): Health
  stop(): Promise<void>
}

export interface Health {
  ok: boolean
  bot: string
  polling: PollState
  last_update_at: string | null
  updates_handled: number
  /** Glasses apps on the notes relay (T4). */
  apps: number
  error: string | null
}

export async function startService(
  config: Config,
  opts: { log?: (line: string) => void; onFatal?: (state: PollState, message: string) => void } = {},
): Promise<Service> {
  const redact = redactor(config.token)
  const log = (line: string) => (opts.log ?? console.log)(redact(line))
  mkdirSync(dirname(config.dbPath), { recursive: true }) // first run: data/ doesn't exist yet
  const release = takeLock(`${config.dbPath}.lock`)
  let store: Store | undefined
  let server: Server | undefined
  let relayForCleanup: NotesRelay | undefined
  try {
    store = new Store(config.dbPath)
    const db = store
    let relay: NotesRelay | null = null
    const bot = createBot(config.token, config.apiRoot, store, log, { onNote: note => relay?.noteChanged(note) })
    try {
      await bot.init()
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 401) throw new Error('Telegram rejected the bot token (401). Check TELEGRAM_BOT_TOKEN.')
      throw new Error(redact(`could not reach Telegram: ${err instanceof Error ? err.message : String(err)}`))
    }
    const owner = store.getKv('bot_id')
    const botId = String(botIdOf(config.token))
    if (owner && owner !== botId) {
      throw new Error(`${config.dbPath} belongs to another bot (id ${owner}). Use one database per bot (NOTES_DB), since the poll offset is per bot.`)
    }
    store.setKv('bot_id', botId)
    store.setKv('bot_username', bot.botInfo.username ?? '')

    // Polling and a webhook can't both be on. Never drop pending updates: they are teammates' notes.
    await bot.api.deleteWebhook({ drop_pending_updates: false })
    await syncProfile(bot, store, log)

    let appToken = config.appToken ?? store.getKv('app_token')
    if (!appToken) {
      appToken = randomBytes(18).toString('base64url')
      store.setKv('app_token', appToken)
    }
    relay = new NotesRelay({ store: db, appToken, log, resendMs: config.resendMs })
    const notesRelay = relay
    relayForCleanup = relay

    const poller = new Poller(bot, store, { timeoutS: config.pollTimeoutS, log, onFatal: opts.onFatal })
    void poller.start()
    log(`[service] @${bot.botInfo.username} polling (database ${config.dbPath}, offset ${poller.offset ?? 'none yet'})`)

    const health = (): Health => ({
      ok: poller.state === 'running' || poller.state === 'starting',
      bot: `@${bot.botInfo.username}`,
      polling: poller.state,
      last_update_at: poller.lastUpdateAt === null ? null : new Date(poller.lastUpdateAt).toISOString(),
      updates_handled: poller.handled,
      apps: notesRelay.connected,
      error: poller.lastError,
    })
    server = createServer((req, res) => {
      if (req.method === 'GET' && req.url?.split('?')[0] === '/health') {
        const h = health()
        res.writeHead(h.ok ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify(h))
      } else if (req.method === 'GET' && req.url?.split('?')[0] === '/') {
        res.writeHead(200, { 'content-type': 'text/plain' }).end('notes-service: see /health')
      } else res.writeHead(404).end()
    })
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject)
      server!.listen(config.port, config.host ?? '127.0.0.1', () => resolve())
    })
    notesRelay.attach(server)
    const port = (server.address() as { port: number }).port
    log(`[service] health on http://127.0.0.1:${port}/health · notes relay on ws://127.0.0.1:${port}${RELAY_PATH}`)

    const s = store
    const srv = server
    return {
      bot,
      store: s,
      poller,
      relay: notesRelay,
      appToken,
      port,
      health,
      async stop() {
        await poller.stop()
        await notesRelay.close()
        await new Promise<void>(resolve => srv.close(() => resolve()))
        s.close()
        release()
      },
    }
  } catch (err) {
    await relayForCleanup?.close()
    server?.close()
    store?.close()
    release()
    throw err
  }
}

/** Commands and profile text live in the repo; they're only re-sent when they change. */
async function syncProfile(bot: Bot, store: Store, log: (line: string) => void) {
  const want = createHash('sha256').update(JSON.stringify({ COMMANDS, DESCRIPTION, SHORT_DESCRIPTION })).digest('hex').slice(0, 16)
  if (store.getKv('profile_hash') === want) return
  await bot.api.setMyCommands([...COMMANDS], { scope: { type: 'all_private_chats' } })
  await bot.api.setMyDescription(DESCRIPTION)
  await bot.api.setMyShortDescription(SHORT_DESCRIPTION)
  store.setKv('profile_hash', want)
  log('[service] commands and profile text updated')
}
