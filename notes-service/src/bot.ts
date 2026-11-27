// The bot's update handling. Every update is claimed in SQLite first, so a
// replayed update (redelivery after a crash, a lost offset) does nothing.
// T2: pairing through invite links. Note intake (T3) and the status card (T6) plug in here.
import { Bot, GrammyError, InlineKeyboard, type Context } from 'grammy'
import { autoRetry } from '@grammyjs/auto-retry'
import { copy } from './copy.ts'
import { checkInvite, cleanName, declineInvite, joinWithInvite } from './pairing.ts'
import type { Note, Store } from './store.ts'

/** Notes a sender may create per minute; more get a polite refusal (once a minute). */
export const NOTES_PER_MINUTE = 5
/** Longer than this, the lens shows a shortened version (G9 fitting). */
export const LONG_NOTE = 80

export interface BotHooks {
  /** A new note: relay it to the glasses app now (T4). */
  onNote(note: Note): void
}

export const ALLOWED_UPDATES = ['message', 'edited_message', 'callback_query', 'my_chat_member'] as const
const TOKEN = '([A-Za-z0-9_-]{1,64})'

export function createBot(token: string, apiRoot: string, store: Store, log: (line: string) => void, hooks: BotHooks = { onNote: () => {} }): Bot {
  const bot = new Bot(token, { client: { apiRoot } })
  // 429s are retried after `retry_after` (Telegram didn't act on them). A 5xx
  // or a network error may have gone through, so it is never retried blind:
  // that would risk a repeated send.
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 60, rethrowInternalServerErrors: true, rethrowHttpErrors: true }))

  bot.use(async (ctx, next) => {
    if (!store.claimUpdate(ctx.update.update_id)) {
      log(`[bot] update ${ctx.update.update_id} seen before: skipped`)
      return
    }
    await next()
  })

  // A block or unblock in a private chat. Blocking ends the pairing (the phone shows it).
  bot.on('my_chat_member', ctx => {
    const status = ctx.myChatMember.new_chat_member.status
    if (ctx.chat.type === 'private' && status === 'kicked' && store.revokePairing(ctx.from.id, 'blocked')) {
      log(`[bot] user ${ctx.from.id} blocked the bot: pairing ended`)
    }
  })

  // Private chats only for now (group mode is the T15 stretch).
  const dm = bot.chatType('private')

  const statusText = (userId: number) => {
    const p = store.activePairing(userId)
    if (!p) return null
    return copy.status({ title: store.getTalk(p.talk_id)?.title ?? p.talk_id, recipient: store.getPresenter(p.recipient_presenter_id)?.name ?? 'the presenter', name: p.display_name })
  }

  // T2: /start <token> from an invite link shows who the notes go to; pairing happens on Join.
  dm.command('start', async ctx => {
    const payload = ctx.match.trim()
    if (!payload) return void (await ctx.reply(statusText(ctx.from.id) ?? copy.welcome))
    const check = checkInvite(store, payload)
    if (!check.ok) {
      const mine = check.problem === 'used' && check.invite?.used_by === ctx.from.id && store.activePairing(ctx.from.id)?.invite_token === payload
      log(`[pair] user ${ctx.from.id} opened a ${check.problem} invite`)
      return void (await ctx.reply(mine ? (statusText(ctx.from.id) ?? copy.invite.used) : copy.invite[check.problem]))
    }
    const { invite } = check
    const talk = store.getTalk(invite.talk_id)!
    const recipient = store.getPresenter(invite.recipient_presenter_id)!
    const current = store.activePairing(ctx.from.id)
    const replaces = current && current.talk_id !== talk.talk_id ? (store.getTalk(current.talk_id)?.title ?? current.talk_id) : null
    await ctx.reply(
      copy.inviteCard({ title: talk.title, recipient: recipient.name, wearsGlasses: recipient.wears_glasses, name: invite.display_name ?? cleanName(ctx.from.first_name), replaces }),
      { reply_markup: new InlineKeyboard().text(copy.joinButton, `join:${payload}`).text(copy.notMeButton, `notme:${payload}`) },
    )
  })

  dm.command('help', ctx => ctx.reply(copy.help))
  dm.command('status', ctx => ctx.reply(statusText(ctx.from.id) ?? copy.statusNotPaired)) // T6 adds the notes
  dm.command('withdraw', ctx => ctx.reply(copy.withdrawNothing)) // T7

  // T3: a paired teammate's text during a live session becomes exactly one note.
  const lastLimitWarning = new Map<number, number>()
  dm.on('message', async ctx => {
    const msg = ctx.message
    const paired = store.activePairing(ctx.from.id)
    if (!paired) return void (await ctx.reply(copy.notPaired))
    const text = msg.text?.trim()
    if (!text) return void (await ctx.reply(copy.textOnly))
    if (text.startsWith('/')) return void (await ctx.reply(copy.unknownCommand))
    const title = store.getTalk(paired.talk_id)?.title ?? 'The talk'
    const session = store.liveSession(paired.talk_id)
    if (!session) {
      // Not queued: an old tip shouldn't surface minutes later.
      return void (await ctx.reply(store.lastSession(paired.talk_id)?.state === 'ended' ? copy.ended(title) : copy.notStarted(title)))
    }
    const now = Date.now()
    if (store.recentNotesBy(ctx.from.id, now - 60_000) >= NOTES_PER_MINUTE) {
      log(`[note] user ${ctx.from.id} over ${NOTES_PER_MINUTE}/min: refused`)
      if (now - (lastLimitWarning.get(ctx.from.id) ?? 0) >= 60_000) {
        lastLimitWarning.set(ctx.from.id, now)
        await ctx.reply(copy.rateLimited)
      }
      return
    }
    const { note, created } = store.addNote({
      session_id: session.session_id,
      chat_id: ctx.chat.id,
      message_id: msg.message_id,
      sender_user_id: ctx.from.id,
      sender_name: paired.display_name,
      recipient_presenter_id: paired.recipient_presenter_id,
      text,
    })
    if (!created) return // the same Telegram message again: one note, one card
    log(`[note] ${note.note_id} from "${note.sender_name}" → ${note.recipient_presenter_id} (${text.length} chars)`)
    hooks.onNote(note) // to the glasses first: the card can wait a moment
    const recipient = store.getPresenter(paired.recipient_presenter_id)?.name ?? 'the presenter'
    const card = await ctx.reply(copy.noteReceived(recipient, text.length > LONG_NOTE), {
      reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
    })
    store.setStatusMessage(note.note_id, card.message_id)
  })

  // Button presses are answered first, so the teammate never sees a spinner.
  bot.callbackQuery(new RegExp(`^join:${TOKEN}$`), async ctx => {
    await ctx.answerCallbackQuery()
    const result = joinWithInvite(store, ctx.match[1], { id: ctx.from.id, chat_id: ctx.chat?.id ?? ctx.from.id, first_name: ctx.from.first_name })
    if (result.ok) {
      const p = result.pairing
      log(`[pair] user ${ctx.from.id} joined ${p.talk_id} → ${p.recipient_presenter_id} as "${p.display_name}"${result.movedFrom ? ` (left ${result.movedFrom})` : ''}`)
      const title = store.getTalk(p.talk_id)?.title ?? p.talk_id
      const movedFrom = result.movedFrom ? (store.getTalk(result.movedFrom)?.title ?? result.movedFrom) : null
      await editCard(ctx, copy.joined({ title, recipient: store.getPresenter(p.recipient_presenter_id)?.name ?? 'the presenter', name: p.display_name, movedFrom }))
    } else if (result.problem !== 'already') {
      // ('already' is a double press: the card already says they joined.)
      log(`[pair] user ${ctx.from.id} pressed Join on a ${result.problem} invite`)
      await editCard(ctx, copy.invite[result.problem])
    }
  })

  bot.callbackQuery(new RegExp(`^notme:${TOKEN}$`), async ctx => {
    await ctx.answerCallbackQuery()
    const check = declineInvite(store, ctx.match[1])
    if (check.ok) log(`[pair] user ${ctx.from.id} pressed Not me: invite cancelled`)
    await editCard(ctx, check.ok ? copy.declined : copy.invite[check.problem])
  })

  // Anything else (old or unknown buttons): still answer, so there is no spinner.
  bot.on('callback_query', ctx => ctx.answerCallbackQuery())

  return bot
}

/** Replace the card's text and drop its buttons. "Not modified" (a repeat) is fine. */
async function editCard(ctx: Context, text: string) {
  try {
    await ctx.editMessageText(text)
  } catch (err) {
    if (err instanceof GrammyError && err.description.includes('message is not modified')) return
    throw err
  }
}
