// T11: a scripted teammate on the fake Telegram. Each step is what a real
// person does in the bot chat: open the invite (`/start <token>`), press Join,
// send a note, edit it, press Withdraw on its card, or (Telegram's side) get
// the same update delivered twice. Used by the route tests and by the
// simulator check (glasses-app `npm run notes-e2e`, a `npm run sim-test` stage).
import type { FakeTelegram, FakeUser } from './server.ts'

export type Update = ReturnType<FakeTelegram['text']>

export class Teammate {
  /** Every update this teammate caused, in order (for `again`). */
  readonly updates: Array<Record<string, unknown> & { update_id: number }> = []

  constructor(
    readonly tg: FakeTelegram,
    readonly user: FakeUser,
  ) {}

  get chatId() {
    return this.user.id
  }

  /** Opens the invite link: Telegram sends the bot `/start <token>`. */
  open(inviteToken: string) {
    return this.track(this.tg.text(this.user, `/start ${inviteToken}`))
  }

  /** Presses the first button whose callback data starts with `prefix` on the bot's latest message that has one. */
  press(prefix: string) {
    const msg = [...this.tg.sent].reverse().find(m => m.chat_id === this.chatId && this.tg.buttons(this.chatId, m.message_id).some(b => b.startsWith(prefix)))
    if (!msg) throw new Error(`no "${prefix}" button in ${this.user.first_name}'s chat`)
    const data = this.tg.buttons(this.chatId, msg.message_id).find(b => b.startsWith(prefix))!
    return this.track(this.tg.press(this.user, msg.message_id, data))
  }

  /** Presses Join on the invite card. */
  join() {
    return this.press('join:')
  }

  /** Sends a text message (a note while the talk is live). Returns its note id too. */
  say(text: string, opts: { replyTo?: number } = {}) {
    const u = this.track(this.tg.text(this.user, text, opts))
    return { ...u, note_id: `tg-${this.chatId}-${u.message.message_id}` }
  }

  /** Edits one of their own messages (a correction). */
  edit(messageId: number, text: string) {
    return this.track(this.tg.edit(this.user, messageId, text))
  }

  /** Presses Withdraw on a note's status card. */
  withdraw(noteId: string, cardMessageId: number) {
    return this.track(this.tg.press(this.user, cardMessageId, `wd:${noteId}`))
  }

  /** Telegram delivers one of this teammate's updates again (same update_id). */
  again(update: { update_id: number }) {
    const u = this.updates.find(x => x.update_id === update.update_id)
    if (!u) throw new Error(`update ${update.update_id} is not ${this.user.first_name}'s`)
    this.tg.replay(u)
  }

  /** The bot's messages in this chat, oldest first. */
  inbox() {
    return this.tg.sent.filter(m => m.chat_id === this.chatId)
  }

  private track<T extends { update_id: number }>(u: T): T {
    this.updates.push(u as unknown as Record<string, unknown> & { update_id: number })
    return u
  }
}

/**
 * Messages the bot sent more than once: same chat, same reply target, same
 * text. Telegram has no idempotency key, so this must stay empty (PRD p.21).
 */
export function duplicateSends(tg: FakeTelegram) {
  const seen = new Map<string, number>()
  for (const m of tg.sent) {
    const reply = (m.payload.reply_parameters as { message_id?: number } | undefined)?.message_id ?? '-'
    const key = `${m.chat_id}|${reply}|${m.text}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  return [...seen].filter(([, n]) => n > 1).map(([key, n]) => ({ key, n }))
}

/** Cards sent as a reply to each teammate message (each must be exactly 1). */
export function cardsPerMessage(tg: FakeTelegram, chatId: number) {
  const out = new Map<number, number>()
  for (const m of tg.sent) {
    const reply = (m.payload.reply_parameters as { message_id?: number } | undefined)?.message_id
    if (m.chat_id === chatId && reply !== undefined) out.set(reply, (out.get(reply) ?? 0) + 1)
  }
  return out
}
