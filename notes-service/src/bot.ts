// The bot's update handling. Every update is claimed in SQLite first, so a
// replayed update (redelivery after a crash, a lost offset) does nothing.
// T2: pairing through invite links. Note intake (T3) and the status card (T6) plug in here.
import { Bot, GrammyError, InlineKeyboard, type Composer, type Context } from 'grammy'
import { autoRetry } from '@grammyjs/auto-retry'
import { copy } from './copy.ts'
import { checkInvite, cleanName, declineInvite, joinWithInvite } from './pairing.ts'
import { FINAL_STATES } from './states.ts'
import { noteIdFor, type Note, type Store } from './store.ts'

/** Notes a sender may create per minute; more get a polite refusal (once a minute). */
export const NOTES_PER_MINUTE = 5

export interface BotHooks {
  /** A new note: relay it to the glasses app now (T4). `telegramMs` is the message's own `date` (whole seconds). */
  onNote(note: Note, telegramMs?: number): void
  /** The sender corrected or withdrew a note: relay it and update its card (T7). */
  onChange(note: Note): void
  /** The status card's content for a note (T6). */
  card(note: Note): { text: string; buttons?: InlineKeyboard }
  /** The card was sent: remember it and catch up with anything that happened meanwhile. */
  cardSent(note: Note, text: string): void
  /** T14: a paired teammate is taking over. True if the presenter's glasses got it. */
  onHandoff?(sessionId: string, who: { name: string; presenter_id: string | null }): boolean
}

const NO_HOOKS: BotHooks = { onNote: () => {}, onChange: () => {}, card: () => ({ text: '' }), cardSent: () => {} }
/** One "taking over" per teammate per this long. */
export const HANDOFF_EVERY_MS = 20_000

export const ALLOWED_UPDATES = ['message', 'edited_message', 'callback_query', 'my_chat_member'] as const
const TOKEN = '([A-Za-z0-9_-]{1,64})'

/**
 * `speaker`: section 4's handlers for the speaker's own account (src/speaker-bot.ts), installed
 * ahead of the teammate handlers. This file never imports them: no teammate path reaches facts.
 */
export function createBot(token: string, apiRoot: string, store: Store, log: (line: string) => void, hooks: BotHooks = NO_HOOKS, speaker?: Composer<Context>): Bot {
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
  if (speaker) bot.use(speaker)

  // A block or unblock in a private chat. Blocking ends the pairing (the phone shows it).
  bot.on('my_chat_member', async (ctx, next) => {
    const status = ctx.myChatMember.new_chat_member.status
    if (ctx.chat.type === 'private' && status === 'kicked' && store.revokePairing(ctx.from.id, 'blocked')) {
      log(`[bot] user ${ctx.from.id} blocked the bot: pairing ended`)
    }
    return next() // T15: being added to a group is handled below
  })

  // Private chats: pairing, notes, status. (T15's group mode is further down.)
  const dm = bot.chatType('private')

  const statusText = (userId: number) => {
    const p = store.activePairing(userId)
    if (!p) return null
    const pairing = copy.status({ title: store.getTalk(p.talk_id)?.title ?? p.talk_id, recipient: store.getPresenter(p.recipient_presenter_id)?.name ?? 'the presenter', name: p.display_name })
    const live = store.liveSession(p.talk_id)
    if (!live) return pairing
    // Only this teammate's own notes (T9).
    const counts: Record<string, number> = {}
    for (const n of store.notesBy(live.session_id, userId)) {
      const k = n.state === 'hidden' ? 'shown' : ['received', 'pending', 'delivered'].includes(n.state) ? 'waiting' : n.state
      counts[k] = (counts[k] ?? 0) + 1
    }
    return `${pairing}\n\n${copy.statusNotes(counts)}`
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

  // T14: "I'm taking over" (/next). Never a note and never a fact: just who is speaking now.
  const lastHandoff = new Map<number, number>()
  dm.command('next', async ctx => {
    const paired = store.activePairing(ctx.from.id)
    if (!paired) return void (await ctx.reply(copy.notPaired))
    const recipient = store.getPresenter(paired.recipient_presenter_id)?.name ?? 'the presenter'
    const title = store.getTalk(paired.talk_id)?.title ?? 'The talk'
    const session = store.liveSession(paired.talk_id)
    if (!session) return void (await ctx.reply(store.lastSession(paired.talk_id)?.state === 'ended' ? copy.ended(title) : copy.notStarted(title)))
    const now = Date.now()
    if (now - (lastHandoff.get(ctx.from.id) ?? 0) < HANDOFF_EVERY_MS) return void (await ctx.reply(copy.handoffAgain(recipient)))
    lastHandoff.set(ctx.from.id, now)
    // Their presenter ID: the one their invite named, or a presenter of this talk with their name.
    const invite = paired.invite_token ? store.getInvite(paired.invite_token) : undefined
    const byName = store.listPresenters(paired.talk_id).find(p => p.name.toLowerCase() === paired.display_name.toLowerCase())
    const presenter_id = invite?.sender_presenter_id ?? byName?.presenter_id ?? null
    const sent = hooks.onHandoff?.(session.session_id, { name: paired.display_name, presenter_id }) ?? false
    log(`[handoff] user ${ctx.from.id} taking over in ${session.session_id}: ${sent ? 'sent' : 'glasses not connected'}`)
    await ctx.reply(sent ? copy.handoffSent(recipient) : copy.handoffNotSent(recipient))
  })
  dm.command('status', ctx => ctx.reply(statusText(ctx.from.id) ?? copy.statusNotPaired)) // T6 adds the notes

  // T7: withdraw by reply (to the note or to its card), or the sender's latest open note.
  dm.command('withdraw', async ctx => {
    const replyTo = ctx.message.reply_to_message?.message_id
    const note =
      replyTo !== undefined
        ? (store.getNote(noteIdFor(ctx.chat.id, replyTo)) ?? store.noteByStatusMessage(ctx.chat.id, replyTo))
        : store.latestOpenNote(ctx.from.id)
    if (!note) return void (await ctx.reply(copy.withdrawNothing))
    await ctx.reply(withdraw(note, ctx.from.id))
  })

  /** Withdraw `note` for `userId`; returns what to tell them. Only the sender can. */
  const withdraw = (note: Note, userId: number): string => {
    if (note.sender_user_id !== userId) return copy.notYours
    if (FINAL_STATES.has(note.state)) return copy.tooLate(note.state, recipientOf(note))
    const after = store.setNoteState(note.note_id, 'withdrawn', 'telegram')
    if (!after) return copy.tooLate(note.state, recipientOf(note))
    log(`[note] ${note.note_id} withdrawn by its sender`)
    hooks.onChange(after)
    return copy.withdrawnOk
  }
  const recipientOf = (n: Note) => store.getPresenter(n.recipient_presenter_id)?.name ?? 'the presenter'

  // T7: editing the original message corrects the note (a new revision), if the text changed.
  dm.on('edited_message', async ctx => {
    const msg = ctx.editedMessage
    const note = store.getNote(noteIdFor(ctx.chat.id, msg.message_id))
    const text = msg.text?.trim()
    if (!note || !text || text === note.text || note.sender_user_id !== ctx.from?.id) return
    if (FINAL_STATES.has(note.state)) return void (await ctx.reply(copy.editTooLate(note.state, recipientOf(note)), { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } }))
    const revised = store.reviseNote(note.note_id, text)
    if (!revised) return
    log(`[note] ${note.note_id} corrected → r${revised.revision}`)
    hooks.onChange(revised)
  })

  // T3: a paired teammate's text during a live session becomes exactly one note.
  const lastLimitWarning = new Map<number, number>()
  /** One note from `text` (a DM, or a group's /note): checks, stores, relays, and answers with its card. */
  const intake = async (ctx: Context, text: string) => {
    const msg = ctx.message!
    const from = ctx.from!
    const paired = store.activePairing(from.id)
    if (!paired) return void (await ctx.reply(ctx.chat?.type === 'private' ? copy.notPaired : copy.groupNotPaired, replyTo(msg.message_id)))
    const title = store.getTalk(paired.talk_id)?.title ?? 'The talk'
    const session = store.liveSession(paired.talk_id)
    if (!session) {
      // Not queued: an old tip shouldn't surface minutes later.
      return void (await ctx.reply(store.lastSession(paired.talk_id)?.state === 'ended' ? copy.ended(title) : copy.notStarted(title), replyTo(msg.message_id)))
    }
    const now = Date.now()
    if (store.recentNotesBy(from.id, now - 60_000) >= NOTES_PER_MINUTE) {
      log(`[note] user ${from.id} over ${NOTES_PER_MINUTE}/min: refused`)
      if (now - (lastLimitWarning.get(from.id) ?? 0) >= 60_000) {
        lastLimitWarning.set(from.id, now)
        await ctx.reply(copy.rateLimited, replyTo(msg.message_id))
      }
      return
    }
    const { note, created } = store.addNote({
      session_id: session.session_id,
      chat_id: ctx.chat!.id,
      message_id: msg.message_id,
      sender_user_id: from.id,
      sender_name: paired.display_name,
      recipient_presenter_id: paired.recipient_presenter_id,
      text,
    })
    if (!created) return // the same Telegram message again: one note, one card
    log(`[note] ${note.note_id} from "${note.sender_name}" → ${note.recipient_presenter_id} (${text.length} chars${ctx.chat?.type === 'private' ? '' : ', group'})`)
    hooks.onNote(note, msg.date * 1000) // to the glasses first: the card can wait a moment
    // One card per note, sent once (never retried: a failed send may have gone through).
    const current = store.getNote(note.note_id) ?? note
    const { text: cardText, buttons } = hooks.card(current)
    const card = await ctx.reply(cardText, { ...replyTo(msg.message_id), ...(buttons ? { reply_markup: buttons } : {}) })
    store.setStatusMessage(note.note_id, card.message_id)
    hooks.cardSent(store.getNote(note.note_id)!, cardText)
  }
  dm.on('message', async ctx => {
    if (!store.activePairing(ctx.from.id)) return void (await ctx.reply(copy.notPaired))
    const text = ctx.message.text?.trim()
    if (!text) return void (await ctx.reply(copy.textOnly))
    if (text.startsWith('/')) return void (await ctx.reply(copy.unknownCommand))
    await intake(ctx, text)
  })

  // T15: a team group. With Telegram's privacy mode on (the default), the bot sees only commands
  // meant for it, so notes are sent with /note …; plain chat in the group stays invisible to it.
  // A note is still the sender's own (their private pairing decides the talk and the presenter).
  const group = bot.chatType(['group', 'supergroup'])
  const noteText = (t: string | undefined) => t?.replace(/^\/note(@\w+)?\s*/i, '').trim() ?? ''
  group.command('note', async ctx => {
    const text = ctx.match.trim()
    if (!text) return void (await ctx.reply(copy.groupNoteEmpty, replyTo(ctx.message.message_id)))
    await intake(ctx, text)
  })
  group.command(['help', 'start'], ctx => ctx.reply(copy.groupHelp))
  group.command('withdraw', async ctx => {
    const replyToId = ctx.message.reply_to_message?.message_id
    const note = replyToId !== undefined ? (store.getNote(noteIdFor(ctx.chat.id, replyToId)) ?? store.noteByStatusMessage(ctx.chat.id, replyToId)) : store.latestOpenNote(ctx.from.id)
    if (!note) return void (await ctx.reply(copy.withdrawNothing, replyTo(ctx.message.message_id)))
    await ctx.reply(withdraw(note, ctx.from.id), replyTo(ctx.message.message_id))
  })
  group.on('edited_message', async ctx => {
    const msg = ctx.editedMessage
    const note = store.getNote(noteIdFor(ctx.chat.id, msg.message_id))
    const text = noteText(msg.text)
    if (!note || !text || text === note.text || note.sender_user_id !== ctx.from?.id) return
    if (FINAL_STATES.has(note.state)) return void (await ctx.reply(copy.editTooLate(note.state, recipientOf(note)), replyTo(msg.message_id)))
    const revised = store.reviseNote(note.note_id, text)
    if (!revised) return
    log(`[note] ${note.note_id} corrected in the group → r${revised.revision}`)
    hooks.onChange(revised)
  })
  // Added to a group: say how it works there (once).
  bot.on('my_chat_member', async (ctx, next) => {
    const st = ctx.myChatMember.new_chat_member.status
    if ((ctx.chat.type === 'group' || ctx.chat.type === 'supergroup') && (st === 'member' || st === 'administrator') && !['member', 'administrator'].includes(ctx.myChatMember.old_chat_member.status)) {
      log(`[group] added to group ${ctx.chat.id}`)
      await ctx.reply(copy.groupHelp)
    }
    return next()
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

  // T7: the card's Withdraw button. Answered at once, with the outcome as a toast.
  bot.callbackQuery(/^wd:(tg-[0-9-]+)$/, async ctx => {
    const note = store.getNote(ctx.match[1])
    const outcome = note ? withdraw(note, ctx.from.id) : copy.withdrawNothing
    await ctx.answerCallbackQuery({ text: outcome })
  })

  // Anything else (old or unknown buttons): still answer, so there is no spinner.
  bot.on('callback_query', ctx => ctx.answerCallbackQuery())

  return bot
}

const replyTo = (message_id: number) => ({ reply_parameters: { message_id, allow_sending_without_reply: true } })

/** Replace the card's text and drop its buttons. "Not modified" (a repeat) is fine. */
async function editCard(ctx: Context, text: string) {
  try {
    await ctx.editMessageText(text)
  } catch (err) {
    if (err instanceof GrammyError && err.description.includes('message is not modified')) return
    throw err
  }
}
