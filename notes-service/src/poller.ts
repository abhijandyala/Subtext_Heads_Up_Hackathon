// T0: long polling with the offset saved in SQLite after every update, so a
// restart continues exactly where it stopped. (grammY's bot.start() keeps the
// offset in memory only.) Telegram confirms an update once we poll with
// offset = update_id + 1; anything redelivered anyway is caught by claimUpdate.
import { GrammyError, HttpError, type Bot } from 'grammy'
import type { Update } from 'grammy/types'
import { ALLOWED_UPDATES } from './bot.ts'
import type { Store } from './store.ts'

export type PollState = 'starting' | 'running' | 'retrying' | 'conflict' | 'unauthorized' | 'stopped'
const OFFSET_KEY = 'poll_offset'
// grammY types its signal with the abort-controller polyfill; Node's own is compatible at runtime.
type GrammySignal = Parameters<Bot['api']['getUpdates']>[1]

export class Poller {
  state: PollState = 'starting'
  lastUpdateAt: number | null = null
  handled = 0
  lastError: string | null = null
  private abort = new AbortController()
  private loop: Promise<void> | null = null

  constructor(
    private readonly bot: Bot,
    private readonly store: Store,
    private readonly opts: { timeoutS: number; log: (line: string) => void; onFatal?: (state: PollState, message: string) => void },
  ) {}

  get offset(): number | undefined {
    const v = this.store.getKv(OFFSET_KEY)
    return v === undefined ? undefined : Number(v)
  }

  start() {
    this.loop ??= this.run()
    return this.loop
  }

  async stop() {
    if (this.state !== 'conflict' && this.state !== 'unauthorized') this.state = 'stopped'
    this.abort.abort()
    await this.loop?.catch(() => {})
  }

  private async run() {
    let backoffMs = 1000
    while (!this.abort.signal.aborted) {
      let updates: Update[]
      try {
        updates = await this.bot.api.getUpdates({ offset: this.offset, timeout: this.opts.timeoutS, allowed_updates: [...ALLOWED_UPDATES] }, this.abort.signal as unknown as GrammySignal)
        this.state = 'running'
        backoffMs = 1000
      } catch (err) {
        if (this.abort.signal.aborted) break
        if (err instanceof GrammyError && (err.error_code === 409 || err.error_code === 401)) {
          this.state = err.error_code === 409 ? 'conflict' : 'unauthorized'
          this.lastError =
            err.error_code === 409
              ? 'Telegram says another process is polling this bot (409). Stop the other copy (laptop or server): two pollers lose notes.'
              : 'Telegram rejected the bot token (401). Check TELEGRAM_BOT_TOKEN, or get a new one from @BotFather (/token).'
          this.opts.log(`[poll] ${this.lastError}`)
          this.opts.onFatal?.(this.state, this.lastError)
          return
        }
        this.state = 'retrying'
        this.lastError = err instanceof HttpError ? 'network error reaching Telegram' : err instanceof Error ? err.message : String(err)
        this.opts.log(`[poll] getUpdates failed (${this.lastError}); retrying in ${backoffMs} ms`)
        await sleep(backoffMs, this.abort.signal)
        backoffMs = Math.min(backoffMs * 2, 15_000)
        continue
      }
      for (const update of updates) {
        try {
          await this.bot.handleUpdate(update)
        } catch (err) {
          const e = (err as { error?: unknown }).error ?? err
          this.opts.log(`[bot] update ${update.update_id} failed: ${e instanceof Error ? e.message : String(e)}`)
        }
        // Saved even when handling failed: a poison update must not block the queue.
        // Never moved back: a redelivered old update must not re-open the ones after it.
        if (update.update_id + 1 > (this.offset ?? 0)) this.store.setKv(OFFSET_KEY, String(update.update_id + 1))
        this.handled++
        this.lastUpdateAt = Date.now()
        if (this.abort.signal.aborted) break
      }
    }
    if (this.state !== 'conflict' && this.state !== 'unauthorized') this.state = 'stopped'
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })
}
