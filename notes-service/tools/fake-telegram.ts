// A small fake of the Telegram Bot API for tests (T0/T1; T11 grows it into
// the scripted fake). It keeps Telegram's update semantics: updates stay
// queued until a getUpdates with offset > update_id confirms them, so a
// service that forgets its offset gets them again.
import { createServer, type IncomingMessage, type Server } from 'node:http'

export interface FakeUser { id: number; first_name: string; username?: string }
export interface Call { method: string; payload: Record<string, unknown> }

export class FakeTelegram {
  readonly calls: Call[] = []
  /** Every message the bot sent, in order. */
  readonly sent: Array<{ chat_id: number; text: string; message_id: number; payload: Record<string, unknown> }> = []
  /** Every edit the bot made to its own messages, in order. */
  readonly edits: Array<{ chat_id: number; message_id: number; text: string; payload: Record<string, unknown> }> = []
  /** Current text and buttons of each bot message, keyed `${chat_id}:${message_id}`. */
  readonly messages = new Map<string, { text: string; buttons: string[] }>()
  private nextCallbackId = 1
  /** Answer getUpdates with 409, as Telegram does when a second process polls. */
  conflict = false
  /** Telegram unreachable: every request's socket is dropped (a network error for the bot). */
  offline = false
  /** Reactions the bot set, keyed `${chat_id}:${message_id}` (latest wins; '' = removed). */
  readonly reactions = new Map<string, string>()
  /** Fail the next call to a method once: 429 (with retry_after) or 5xx. */
  readonly failNext = new Map<string, { status: number; retryAfterS?: number }>()
  private failQueue = new Map<string, Array<{ status: number; retryAfterS?: number }>>()
  /** Fail the next calls to a method, in order (a retry storm). */
  fail(method: string, ...fails: Array<{ status: number; retryAfterS?: number }>) {
    this.failQueue.set(method, [...(this.failQueue.get(method) ?? []), ...fails])
  }
  private queue: Array<Record<string, unknown> & { update_id: number }> = []
  private nextUpdateId = 1000
  private nextMessageId = 1
  private waiters = new Set<() => void>()
  private server: Server | null = null
  url = ''

  constructor(
    readonly token: string,
    readonly bot = { id: Number(token.split(':')[0]), is_bot: true, first_name: 'Speaking Cues (test)', username: 'speaking_cues_test_bot' },
  ) {}

  async start(port = 0) {
    this.server = createServer((req, res) => void this.handle(req).then(body => res.writeHead(body.status, { 'content-type': 'application/json' }).end(JSON.stringify(body.json))))
    await new Promise<void>(resolve => this.server!.listen(port, '127.0.0.1', () => resolve()))
    this.url = `http://127.0.0.1:${(this.server.address() as { port: number }).port}`
    return this
  }

  async stop() {
    for (const w of this.waiters) w()
    await new Promise<void>(resolve => (this.server ? this.server.close(() => resolve()) : resolve()))
    this.server?.closeAllConnections()
  }

  /** Queue a raw update; returns its update_id. */
  push(update: Record<string, unknown>): number {
    const update_id = this.nextUpdateId++
    this.queue.push({ update_id, ...update })
    for (const w of this.waiters) w()
    return update_id
  }

  /** Re-queue an update exactly as before (same update_id), like a redelivery. */
  replay(update: Record<string, unknown> & { update_id: number }) {
    this.queue.push(update)
    this.queue.sort((a, b) => a.update_id - b.update_id)
    for (const w of this.waiters) w()
  }

  /** A private-chat text message from `from` (optionally a reply). Returns the full update. */
  text(from: FakeUser, text: string, opts: { replyTo?: number } = {}) {
    const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined
    const chat = { id: from.id, type: 'private', first_name: from.first_name }
    const reply_to_message = opts.replyTo === undefined ? undefined : { message_id: opts.replyTo, date: 0, chat, text: this.messages.get(`${from.id}:${opts.replyTo}`)?.text ?? '' }
    const update = { message: { message_id: this.nextMessageId++, date: Math.floor(Date.now() / 1000), chat, from: { ...from, is_bot: false }, text, entities, reply_to_message } }
    const update_id = this.push(update)
    return { update_id, ...update }
  }

  /** The user edits one of their own messages (Telegram sends edited_message, same message_id). */
  edit(from: FakeUser, messageId: number, text: string) {
    const update = {
      edited_message: { message_id: messageId, date: Math.floor(Date.now() / 1000) - 5, edit_date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: 'private', first_name: from.first_name }, from: { ...from, is_bot: false }, text },
    }
    const update_id = this.push(update)
    return { update_id, ...update }
  }

  /** Current text of a bot message. */
  textOf(chatId: number, messageId: number) {
    return this.messages.get(`${chatId}:${messageId}`)?.text
  }

  /** Press an inline button on one of the bot's messages (by its callback data). */
  press(from: FakeUser, messageId: number, data: string) {
    const msg = this.messages.get(`${from.id}:${messageId}`)
    if (!msg) throw new Error(`no bot message ${messageId} in chat ${from.id}`)
    const update = {
      callback_query: {
        id: String(this.nextCallbackId++),
        from: { ...from, is_bot: false },
        chat_instance: `ci-${from.id}`,
        data,
        message: { message_id: messageId, date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: 'private', first_name: from.first_name }, from: { ...this.bot }, text: msg.text },
      },
    }
    const update_id = this.push(update)
    return { update_id, ...update }
  }

  /** The user blocks the bot (Telegram sends my_chat_member with status "kicked"). */
  block(from: FakeUser) {
    return this.push({
      my_chat_member: {
        chat: { id: from.id, type: 'private', first_name: from.first_name },
        from: { ...from, is_bot: false },
        date: Math.floor(Date.now() / 1000),
        old_chat_member: { status: 'member', user: { ...this.bot } },
        new_chat_member: { status: 'kicked', user: { ...this.bot }, until_date: 0 },
      },
    })
  }

  /** Buttons' callback data on a bot message. */
  buttons(chatId: number, messageId: number) {
    return this.messages.get(`${chatId}:${messageId}`)?.buttons ?? []
  }

  pending() {
    return this.queue.map(u => u.update_id)
  }

  callsTo(method: string) {
    return this.calls.filter(c => c.method === method)
  }

  private async handle(req: IncomingMessage): Promise<{ status: number; json: unknown }> {
    if (this.offline) {
      req.socket.destroy()
      return { status: 503, json: {} }
    }
    const m = /^\/bot([^/]+)\/(\w+)/.exec(req.url ?? '')
    if (!m) return { status: 404, json: { ok: false, error_code: 404, description: 'Not Found' } }
    if (m[1] !== this.token) return { status: 401, json: { ok: false, error_code: 401, description: 'Unauthorized' } }
    const method = m[2]
    const payload = await readJson(req)
    this.calls.push({ method, payload })
    const ok = (result: unknown) => ({ status: 200, json: { ok: true, result } })
    const fail = this.failQueue.get(method)?.shift() ?? this.failNext.get(method)
    if (fail) {
      this.failNext.delete(method)
      const json =
        fail.status === 429
          ? { ok: false, error_code: 429, description: `Too Many Requests: retry after ${fail.retryAfterS ?? 1}`, parameters: { retry_after: fail.retryAfterS ?? 1 } }
          : { ok: false, error_code: fail.status, description: 'Internal Server Error' }
      return { status: fail.status, json }
    }
    switch (method) {
      case 'getMe':
        return ok({ ...this.bot, can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false })
      case 'setMessageReaction': {
        const r = (payload.reaction as Array<{ emoji?: string }> | undefined) ?? []
        this.reactions.set(`${payload.chat_id}:${payload.message_id}`, r[0]?.emoji ?? '')
        return ok(true)
      }
      case 'deleteWebhook':
      case 'setMyCommands':
      case 'setMyDescription':
      case 'setMyShortDescription':
      case 'answerCallbackQuery':
        return ok(true)
      case 'getUpdates': {
        if (this.conflict) return { status: 409, json: { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request; make sure that only one bot instance is running' } }
        const offset = typeof payload.offset === 'number' ? payload.offset : undefined
        if (offset !== undefined) this.queue = this.queue.filter(u => u.update_id >= offset)
        if (!this.queue.length && Number(payload.timeout ?? 0) > 0) {
          await new Promise<void>(resolve => {
            const done = () => (this.waiters.delete(done), clearTimeout(t), resolve())
            const t = setTimeout(done, Math.min(Number(payload.timeout) * 1000, 2000))
            this.waiters.add(done)
            req.once('close', done)
          })
        }
        return ok(this.queue.slice(0, Number(payload.limit ?? 100)))
      }
      case 'sendMessage': {
        const message_id = this.nextMessageId++
        const chat_id = Number(payload.chat_id)
        this.sent.push({ chat_id, text: String(payload.text), message_id, payload })
        this.messages.set(`${chat_id}:${message_id}`, { text: String(payload.text), buttons: buttonData(payload.reply_markup) })
        return ok({ message_id, date: Math.floor(Date.now() / 1000), chat: { id: chat_id, type: 'private' }, from: { ...this.bot }, text: payload.text })
      }
      case 'editMessageText': {
        const key = `${payload.chat_id}:${payload.message_id}`
        const msg = this.messages.get(key)
        if (!msg) return { status: 400, json: { ok: false, error_code: 400, description: 'Bad Request: message to edit not found' } }
        const buttons = buttonData(payload.reply_markup)
        if (msg.text === payload.text && msg.buttons.join() === buttons.join()) {
          return { status: 400, json: { ok: false, error_code: 400, description: 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same as a current content and reply markup of the message' } }
        }
        this.messages.set(key, { text: String(payload.text), buttons })
        this.edits.push({ chat_id: Number(payload.chat_id), message_id: Number(payload.message_id), text: String(payload.text), payload })
        return ok({ message_id: Number(payload.message_id), date: Math.floor(Date.now() / 1000), chat: { id: Number(payload.chat_id), type: 'private' }, from: { ...this.bot }, text: payload.text })
      }
      default:
        return { status: 400, json: { ok: false, error_code: 400, description: `Bad Request: the fake doesn't know ${method}` } }
    }
  }
}

function buttonData(markup: unknown): string[] {
  const rows = (markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> } | undefined)?.inline_keyboard ?? []
  return rows.flat().flatMap(b => (b.callback_data ? [b.callback_data] : []))
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return Object.fromEntries(new URLSearchParams(raw))
  }
}
