// T0: the bot's update handling. Every update is claimed in SQLite first, so a
// replayed update (redelivery after a crash, a lost offset) does nothing.
// Pairing (T2), note intake (T3) and the status card (T6) plug in here.
import { Bot, type Context } from 'grammy'
import { autoRetry } from '@grammyjs/auto-retry'
import { copy } from './copy.ts'
import type { Store } from './store.ts'

export const ALLOWED_UPDATES = ['message', 'edited_message', 'callback_query', 'my_chat_member'] as const

export function createBot(token: string, apiRoot: string, store: Store, log: (line: string) => void): Bot {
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

  dm.command('start', async ctx => {
    const payload = ctx.match.trim()
    await ctx.reply(payload ? copy.inviteInvalid : copy.welcome) // T2 checks the token
  })
  dm.command('help', ctx => ctx.reply(copy.help))
  dm.command('status', ctx => ctx.reply(copy.statusNotPaired)) // T6
  dm.command('withdraw', ctx => ctx.reply(copy.withdrawNothing)) // T7

  dm.on('message', async (ctx: Context) => {
    const paired = ctx.from && store.activePairing(ctx.from.id)
    if (!paired) return void (await ctx.reply(copy.notPaired))
    if (!ctx.message?.text) return void (await ctx.reply(copy.textOnly))
    // T3: a paired teammate's text becomes a note.
  })

  // Answer every button press at once so the teammate never sees a spinner (T2, T7 add actions).
  bot.on('callback_query', ctx => ctx.answerCallbackQuery())

  return bot
}
