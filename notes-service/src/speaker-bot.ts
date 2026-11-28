// Section 4 (Q0–Q4): the speaker's side of the bot. Prep conflicts the assistant
// found arrive as cards in the SPEAKER's Telegram; the speaker settles each one
// with buttons or a typed value. The card is always rebuilt from the same
// versioned record the phone uses (P5), so a decision in either place shows in
// both, and a choice made on an out-of-date card is refused with the latest shown.
//
// This is the only bot code that can write a correction, and only for the
// Telegram account linked as that talk's speaker (an owner-made link from the
// phone). Teammates' handlers never reach it (tests/security.test.ts).
// Logs keep IDs and lengths, never values or excerpts.
import { randomBytes, randomUUID } from 'node:crypto'
import { Composer, GrammyError, HttpError, InlineKeyboard, type Api, type Context } from 'grammy'
import { cleanName } from './pairing.ts'
import { prepView, type PrepLink } from './prep.ts'
import type { ConflictCard, Resolution, Store } from './store.ts'

export const SPEAKER_LINK_TTL_MS = 15 * 60 * 1000
/** `spk_` + 22 characters: never mistaken for a teammate invite (exactly 22). */
export const SPEAKER_TOKEN = /^spk_[A-Za-z0-9_-]{22}$/
export const CARD_EDIT_EVERY_MS = 1000

export function createSpeakerInvite(store: Store, talkId: string, now = Date.now()) {
  const talk = store.getTalk(talkId)
  if (!talk) throw new Error(`unknown talk ${talkId}`)
  const presenter = talk.wearer_presenter_id ?? store.listPresenters(talkId)[0]?.presenter_id
  if (!presenter) throw new Error('add a presenter to this talk first')
  store.revokeSpeakerInvites(talkId)
  const invite = { token: `spk_${randomBytes(16).toString('base64url')}`, talk_id: talkId, presenter_id: presenter, created_at: now, expires_at: now + SPEAKER_LINK_TTL_MS }
  store.insertSpeakerInvite(invite)
  return invite
}

type View = ReturnType<typeof prepView>
type ConflictView = View['conflicts'][number] & { conflict_id: string; subject: string; options: Array<{ value: string; source: { source_id: string; ref: string; excerpt?: string } }> }
type Decision = { resolution: Resolution; option_index?: number; value?: string }
type Mode = 'view' | 'choose' | 'prompt' | { confirm: Decision }
interface Ui {
  mode: Mode
  /** The record version this card last showed. */
  version: number
  notice?: string
  /** Set right after this card saved a decision, so a double-pressed Confirm is just "Saved". */
  justSaved?: number
}

const STATUS: Record<string, string> = {
  saved: 'Saved · not sent yet: the assistant is offline',
  sent: 'Sent · waiting for the assistant to use it',
  in_use: 'In use · live prompts use it',
}

export const speakerCopy = {
  linkCard: (title: string) =>
    `Link this Telegram account as the speaker of “${title}”?\n\nYou’ll get that talk’s prep conflicts here (two of your sources disagreeing on a fact) and can settle them. Nothing else is sent.`,
  linkButton: 'Link',
  notMeButton: 'Not me',
  linked: (title: string) => `Linked. You’re the speaker of “${title}”.\n\nConflicts arrive here as cards. /conflicts lists them, /stop unlinks.`,
  notLinked: 'OK, not linked.',
  bad: {
    unknown: 'That speaker link isn’t valid. Make a new one on the phone (Team tab).',
    expired: 'That speaker link has expired (links last 15 minutes). Make a new one on the phone.',
    used: 'That speaker link has already been used. Make a new one on the phone.',
    revoked: 'That speaker link was replaced by a newer one. Use the newest link from the phone.',
  },
  onlySpeaker: 'Only the speaker can change facts.',
  gone: 'This card is out of date. Send /conflicts for the current ones.',
  saved: 'Saved.',
  chooseAgain: 'Please choose again.',
  changed: (where: string) => `This changed ${where} a moment ago.`,
  prompt: (subject: string) => `What’s right for “${subject.toLowerCase()}”? Reply to this message with the value.`,
  confirmAbove: 'Check it on the card above, then press Confirm.',
  textOnly: 'Send the value as text.',
  none: (title: string) => `“${title}”: nothing to decide right now.`,
  open: (title: string, n: number) => `“${title}”: ${n} fact${n === 1 ? '' : 's'} to decide. Cards below.`,
  stopped: (titles: string[]) => `Unlinked. You won’t get conflict cards for ${titles.map(t => `“${t}”`).join(', ')} anymore.`,
  unlinkedByPhone: (title: string) => `The phone unlinked you as the speaker of “${title}”. Conflict cards stop here.`,
}

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

export class SpeakerBot {
  private ui = new Map<number, Ui>()
  /** Force-reply prompts ("Other value") → the card they belong to. */
  private prompts = new Map<string, { handle: number; version: number }>()
  private sentKey = new Map<number, string>()
  private lastEditAt = new Map<number, number>()
  private timers = new Map<number, ReturnType<typeof setTimeout>>()
  private failures = new Map<number, number>()
  private syncing = new Map<string, Promise<void>>()
  private stopped = false
  edits = 0

  constructor(
    private readonly opts: {
      store: Store
      api: Pick<Api, 'sendMessage' | 'editMessageText'>
      prep: PrepLink
      log: (line: string) => void
      everyMs?: number
    },
  ) {}

  private get store() {
    return this.opts.store
  }
  private log(l: string) {
    this.opts.log(l)
  }
  private title(talkId: string) {
    return this.store.getTalk(talkId)?.title ?? talkId
  }

  stop() {
    this.stopped = true
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }

  /** Wait for card sends and edits in flight (tests). */
  async idle() {
    for (let i = 0; i < 200 && (this.syncing.size || this.timers.size); i++) await new Promise(r => setTimeout(r, 20))
  }

  // ── the record → cards ─────────────────────────────────────────────────────
  /** The talk's record changed (a result arrived, a decision was made, a status moved): bring cards up to date. */
  sync(talkId: string): Promise<void> {
    const prev = this.syncing.get(talkId) ?? Promise.resolve()
    const next = prev.then(() => this.doSync(talkId)).catch(err => this.log(`[speaker] sync ${talkId} failed: ${err instanceof Error ? err.message : String(err)}`))
    this.syncing.set(talkId, next)
    void next.finally(() => this.syncing.get(talkId) === next && this.syncing.delete(talkId))
    return next
  }

  private async doSync(talkId: string) {
    if (this.stopped) return
    const view = prepView(this.store, talkId, this.opts.prep.state)
    const link = this.store.speakerLink(talkId)
    for (const card of this.store.openConflictCards(talkId)) {
      const k = this.conflictOf(view, card.conflict_id)
      if (!link || card.chat_id !== link.chat_id) {
        // No longer this talk's speaker's chat: the card stops working.
        this.store.closeConflictCard(card.handle)
        this.render(card.handle)
      } else if (!k && view.conflicts_current) {
        // The sources agree now (or the fact is gone): say so, and drop the buttons.
        this.store.closeConflictCard(card.handle)
        this.log(`[speaker] card ${card.handle}: conflict ${card.conflict_id} gone`)
        this.render(card.handle)
      } else if (k) this.render(card.handle)
    }
    if (!link) return
    // Q1: one card per unresolved conflict, sent once.
    for (const k of view.conflicts as ConflictView[]) {
      if (k.decision || this.store.conflictCard(talkId, String(k.conflict_id), link.chat_id)) continue
      await this.sendCard(talkId, String(k.conflict_id), link.chat_id)
    }
  }

  private conflictOf(view: View, conflictId: string): ConflictView | undefined {
    return (view.conflicts as ConflictView[]).find(c => String(c.conflict_id) === conflictId)
  }

  /** Claim, then send. A failed send is never retried blind (it may have gone through); /conflicts re-sends. */
  private async sendCard(talkId: string, conflictId: string, chatId: number) {
    const card = this.store.claimConflictCard(talkId, conflictId, chatId)
    if (!card) return
    const content = this.content(card)
    if (!content) return
    try {
      const msg = await this.opts.api.sendMessage(chatId, content.text, content.buttons ? { reply_markup: content.buttons } : {})
      this.store.setConflictCardMessage(card.handle, msg.message_id)
      this.sentKey.set(card.handle, content.key)
      this.lastEditAt.set(card.handle, Date.now())
      this.log(`[speaker] card ${card.handle} for conflict ${conflictId} sent`)
      this.render(card.handle) // anything that changed while it was being sent
    } catch (err) {
      this.log(`[speaker] card ${card.handle} for conflict ${conflictId}: send failed (${err instanceof GrammyError ? err.description : 'network'}); /conflicts re-sends it`)
    }
  }

  private uiOf(card: ConflictCard, k: ConflictView | undefined): Ui {
    let ui = this.ui.get(card.handle)
    const version = k?.version ?? 0
    if (!ui) {
      ui = { mode: k?.decision ? 'view' : 'choose', version }
      this.ui.set(card.handle, ui)
    } else if (ui.version !== version) {
      // Decided elsewhere (or here): the card follows the record.
      ui.mode = k?.decision ? 'view' : 'choose'
      ui.version = version
    }
    return ui
  }

  /** What the card should say right now, from the record. */
  private content(card: ConflictCard): { text: string; buttons?: InlineKeyboard; key: string } | null {
    const view = prepView(this.store, card.talk_id, this.opts.prep.state)
    const k = this.conflictOf(view, card.conflict_id)
    const link = this.store.speakerLink(card.talk_id)
    const out = (text: string, buttons?: InlineKeyboard) => ({ text, buttons, key: text + JSON.stringify(buttons?.inline_keyboard ?? []) })
    if (card.closed_at !== null || !k) {
      if (!link || link.chat_id !== card.chat_id) return out(`${k ? `⚖️ ${k.subject}\n\n` : ''}You’re no longer the speaker of “${this.title(card.talk_id)}” here, so this card is closed.`)
      if (!k) return out('⚖️ A fact your sources disagreed on\n\nYour sources agree now, so there’s nothing to decide.')
      if (this.store.conflictCard(card.talk_id, card.conflict_id, card.chat_id)) return out('Moved: the current card for this fact is further down.')
      return out(`⚖️ ${k.subject}\n\nThis card is closed. Send /conflicts for the current one.`)
    }
    const ui = this.uiOf(card, k)
    const name = (id: string) => this.store.getSource(id)?.name ?? 'source'
    const where = (o: ConflictView['options'][number]) => `${name(o.source.source_id)} · ${o.source.ref}`
    const lines = [`⚖️ ${k.subject}`, '']
    k.options.forEach(o => lines.push(`${o.value} · ${where(o)}${o.source.excerpt ? `: “${short(o.source.excerpt, 90)}”` : ''}`))
    lines.push('')
    if (ui.notice) lines.push(`⚠️ ${ui.notice}`, '')
    const v = k.version
    const data = (a: string) => `cf:${card.handle}:${v}:${a}`
    const describe = (d: Decision) =>
      d.resolution === 'exclude' ? 'not used' : d.resolution === 'custom_value' ? `${d.value} (your value)` : k.options[d.option_index ?? -1] ? `${k.options[d.option_index!].value} (${where(k.options[d.option_index!])})` : 'an option'
    const mode = ui.mode
    if (typeof mode === 'object') {
      const d = mode.confirm
      lines.push(
        d.resolution === 'exclude'
          ? `Don’t use “${k.subject.toLowerCase()}” at all in this talk? Neither value will be used for live prompts.`
          : d.resolution === 'custom_value'
            ? `Use ${d.value} for “${k.subject.toLowerCase()}” in this talk? (your value)`
            : `Use ${k.options[d.option_index!].value} for “${k.subject.toLowerCase()}” in this talk? (from ${where(k.options[d.option_index!])})`,
      )
      return out(lines.join('\n'), new InlineKeyboard().text('Confirm', data('k')).text('Back', data('b')))
    }
    if (mode === 'view' && k.decision) {
      const dec = k.decision
      const by = `decided ${dec.via === 'telegram' ? 'in Telegram' : 'on your phone'}`
      lines.push(
        dec.resolution === 'exclude'
          ? `✅ Not used in this talk, ${by}.`
          : `✅ Using ${describe({ resolution: dec.resolution, option_index: dec.option_index ?? undefined, value: dec.value ?? undefined })}, ${by}.`,
      )
      lines.push(dec.resolution === 'exclude' && dec.status === 'in_use' ? 'In use · live prompts leave it out' : (STATUS[dec.status] ?? dec.status))
      return out(lines.join('\n'), new InlineKeyboard().text('Change', data('c')))
    }
    if (mode === 'prompt') {
      lines.push('Reply to my message below with the right value.')
      return out(lines.join('\n'), new InlineKeyboard().text('Back', data('b')))
    }
    lines.push('Which is right for this talk? Undecided facts aren’t used for live prompts.')
    const kb = new InlineKeyboard()
    k.options.forEach((o, i) => kb.text(`Use ${short(o.value, 24)}`, data(`o${i}`)).row())
    kb.text('Other value', data('v')).text('Don’t use', data('x'))
    if (k.decision) kb.row().text('Cancel', data('b'))
    return out(lines.join('\n'), kb)
  }

  /** Bring one card up to date soon: at most one edit per card per second, always the latest. */
  render(handle: number) {
    if (this.stopped || this.timers.has(handle)) return
    const wait = Math.max(0, (this.lastEditAt.get(handle) ?? 0) + (this.opts.everyMs ?? CARD_EDIT_EVERY_MS) - Date.now())
    this.timers.set(
      handle,
      setTimeout(() => {
        this.timers.delete(handle)
        void this.flush(handle)
      }, wait),
    )
  }

  private async flush(handle: number) {
    const card = this.store.getConflictCard(handle)
    if (!card || card.message_id === null || this.stopped) return
    const content = this.content(card)
    if (!content || this.sentKey.get(handle) === content.key) return
    this.lastEditAt.set(handle, Date.now())
    try {
      await this.opts.api.editMessageText(card.chat_id, card.message_id, content.text, content.buttons ? { reply_markup: content.buttons } : {})
      this.edits++
      this.sentKey.set(handle, content.key)
      this.failures.delete(handle)
    } catch (err) {
      if (err instanceof GrammyError && err.description.includes('message is not modified')) return void this.sentKey.set(handle, content.key)
      if (err instanceof GrammyError && err.error_code !== 429 && err.error_code < 500) {
        this.log(`[speaker] card ${handle}: giving up (${err.description})`)
        return void this.sentKey.set(handle, content.key)
      }
      const tries = (this.failures.get(handle) ?? 0) + 1
      this.failures.set(handle, tries)
      const retry = Math.min(30_000, 1000 * 2 ** Math.min(tries, 5))
      this.log(`[speaker] card ${handle}: edit failed (${err instanceof HttpError ? 'network' : err instanceof GrammyError ? err.description : 'error'}); retry in ${retry} ms`)
      if (!this.stopped && !this.timers.has(handle))
        this.timers.set(
          handle,
          setTimeout(() => {
            this.timers.delete(handle)
            void this.flush(handle)
          }, retry),
        )
    }
  }

  // ── decisions ──────────────────────────────────────────────────────────────
  /** Q2/Q3: save a decision made on a card showing `seenVersion`. Refused (with the latest) if it changed meanwhile. */
  private decide(card: ConflictCard, userId: number, seenVersion: number, d: Decision): { ok: true } | { ok: false; where: string } {
    const link = this.store.speakerLink(card.talk_id)!
    const r = this.store.addCorrection({
      correction_id: `cor-${randomUUID().slice(0, 12)}`,
      talk_id: card.talk_id,
      conflict_id: card.conflict_id,
      point_id: null,
      resolution: d.resolution,
      option_index: d.option_index ?? null,
      value: d.value ?? null,
      author_presenter_id: link.presenter_id,
      via: 'telegram',
      seenVersion,
    })
    if (!r.ok) return { ok: false, where: r.latest?.via === 'telegram' ? 'in Telegram' : 'on your phone' }
    this.log(`[speaker] decision ${r.correction.correction_id} v${r.correction.version} for ${card.talk_id} conflict ${card.conflict_id} by user ${userId} (${d.resolution})`)
    this.opts.prep.correctionAdded(r.correction) // → the assistant (Sent), then In use when its result says so
    void this.sync(card.talk_id)
    return { ok: true }
  }

  /** A stale press: refuse, and show the latest decision with Change. Nothing is overwritten (PRD p.8). */
  private refuse(card: ConflictCard, where: string) {
    const k = this.conflictOf(prepView(this.store, card.talk_id, this.opts.prep.state), card.conflict_id)
    const ui = this.uiOf(card, k)
    ui.mode = k?.decision ? 'view' : 'choose'
    ui.notice = `${speakerCopy.changed(where)} The latest is shown.`
    this.render(card.handle)
    return speakerCopy.changed(where)
  }

  // ── Telegram handlers (installed ahead of the teammate handlers) ───────────
  composer(): Composer<Context> {
    const c = new Composer<Context>()
    const dm = c.chatType('private')

    // Q0: /start spk_<token> from the phone's speaker link.
    dm.command('start', async (ctx, next) => {
      const token = ctx.match.trim()
      if (!SPEAKER_TOKEN.test(token)) return next()
      const inv = this.store.getSpeakerInvite(token)
      const problem = !inv ? 'unknown' : inv.revoked_at !== null ? 'revoked' : inv.used_at !== null ? 'used' : Date.now() >= inv.expires_at ? 'expired' : null
      if (problem || !inv) {
        this.log(`[speaker] user ${ctx.from.id} opened a ${problem} speaker link`)
        return void (await ctx.reply(speakerCopy.bad[problem ?? 'unknown']))
      }
      await ctx.reply(speakerCopy.linkCard(this.title(inv.talk_id)), { reply_markup: new InlineKeyboard().text(speakerCopy.linkButton, `sl:${token}`).text(speakerCopy.notMeButton, `sn:${token}`) })
    })

    c.callbackQuery(/^sl:(spk_[A-Za-z0-9_-]{22})$/, async ctx => {
      await ctx.answerCallbackQuery()
      const inv = this.store.getSpeakerInvite(ctx.match[1])
      const link = this.store.linkSpeaker(ctx.match[1], { telegram_user_id: ctx.from.id, chat_id: ctx.chat?.id ?? ctx.from.id, name: cleanName(ctx.from.first_name) })
      if (!link) return void (await edit(ctx, speakerCopy.bad[inv?.revoked_at ? 'revoked' : inv?.used_at ? 'used' : inv ? 'expired' : 'unknown']))
      this.log(`[speaker] user ${ctx.from.id} linked as the speaker (${link.presenter_id}) of ${link.talk_id}`)
      await edit(ctx, speakerCopy.linked(this.title(link.talk_id)))
      await this.sync(link.talk_id)
    })
    c.callbackQuery(/^sn:(spk_[A-Za-z0-9_-]{22})$/, async ctx => {
      await ctx.answerCallbackQuery()
      const inv = this.store.getSpeakerInvite(ctx.match[1])
      if (inv && inv.used_at === null) this.store.revokeSpeakerInvites(inv.talk_id)
      await edit(ctx, speakerCopy.notLinked)
    })

    // Q1: /conflicts lists what's open and sends fresh cards (a missing or buried one comes back).
    dm.command('conflicts', async (ctx, next) => {
      const links = this.store.speakerLinksOf(ctx.from.id)
      if (!links.length) return next()
      for (const link of links) {
        const view = prepView(this.store, link.talk_id, this.opts.prep.state)
        const open = (view.conflicts as ConflictView[]).filter(k => !k.decision)
        await ctx.reply(open.length ? speakerCopy.open(this.title(link.talk_id), open.length) : speakerCopy.none(this.title(link.talk_id)))
        for (const k of open) {
          const old = this.store.conflictCard(link.talk_id, String(k.conflict_id), link.chat_id)
          if (old) {
            this.store.closeConflictCard(old.handle)
            this.render(old.handle)
          }
          await this.sendCard(link.talk_id, String(k.conflict_id), link.chat_id)
        }
      }
    })

    dm.command('stop', async (ctx, next) => {
      const links = this.store.speakerLinksOf(ctx.from.id)
      if (!links.length) return next()
      for (const l of links) {
        this.store.unlinkSpeaker(l.talk_id, 'stop')
        this.log(`[speaker] user ${ctx.from.id} unlinked from ${l.talk_id} (/stop)`)
        void this.sync(l.talk_id)
      }
      await ctx.reply(speakerCopy.stopped(links.map(l => this.title(l.talk_id))))
    })

    c.on('my_chat_member', async (ctx, next) => {
      if (ctx.chat.type === 'private' && ctx.myChatMember.new_chat_member.status === 'kicked')
        for (const l of this.store.speakerLinksOf(ctx.from.id)) {
          this.store.unlinkSpeaker(l.talk_id, 'blocked')
          this.log(`[speaker] user ${ctx.from.id} blocked the bot: speaker link for ${l.talk_id} ended`)
        }
      return next()
    })

    // Q2: the card's buttons. Answered at once; a refusal is the answer's text.
    c.callbackQuery(/^cf:(\d{1,9}):(\d{1,6}):(o\d{1,2}|x|v|k|b|c)$/, async ctx => {
      const card = this.store.getConflictCard(Number(ctx.match[1]))
      const seen = Number(ctx.match[2])
      const action = ctx.match[3]
      if (!card || card.closed_at !== null) return void (await ctx.answerCallbackQuery({ text: speakerCopy.gone }))
      // Q4: only the talk's linked speaker. A teammate, an unlinked account or a forged callback gets nothing.
      const link = this.store.speakerLink(card.talk_id)
      if (!link || link.telegram_user_id !== ctx.from.id || link.chat_id !== card.chat_id) {
        this.log(`[speaker] user ${ctx.from.id} pressed a conflict button for ${card.talk_id} but isn't its speaker: refused`)
        return void (await ctx.answerCallbackQuery({ text: speakerCopy.onlySpeaker, show_alert: true }))
      }
      const view = prepView(this.store, card.talk_id, this.opts.prep.state)
      const k = this.conflictOf(view, card.conflict_id)
      if (!k) return void (await ctx.answerCallbackQuery({ text: speakerCopy.gone }))
      const ui = this.uiOf(card, k)
      if (seen !== k.version) {
        // A double-pressed Confirm right after this card saved: not a conflict.
        if (action === 'k' && ui.justSaved === seen + 1 && k.version === seen + 1) return void (await ctx.answerCallbackQuery({ text: speakerCopy.saved }))
        return void (await ctx.answerCallbackQuery({ text: this.refuse(card, k.decision?.via === 'telegram' ? 'in Telegram' : 'on your phone') }))
      }
      ui.notice = undefined
      if (action.startsWith('o')) {
        const i = Number(action.slice(1))
        if (!k.options[i]) return void (await ctx.answerCallbackQuery({ text: speakerCopy.chooseAgain }))
        ui.mode = { confirm: { resolution: 'use_option', option_index: i } }
      } else if (action === 'x') ui.mode = { confirm: { resolution: 'exclude' } }
      else if (action === 'b') ui.mode = k.decision ? 'view' : 'choose'
      else if (action === 'c') ui.mode = 'choose'
      else if (action === 'v') {
        ui.mode = 'prompt'
        await ctx.answerCallbackQuery()
        const prompt = await ctx.api.sendMessage(card.chat_id, speakerCopy.prompt(k.subject), { reply_markup: { force_reply: true, input_field_placeholder: 'e.g. 31' } })
        this.prompts.set(`${card.chat_id}:${prompt.message_id}`, { handle: card.handle, version: seen })
        this.render(card.handle)
        return
      } else if (action === 'k') {
        if (typeof ui.mode !== 'object') {
          ui.mode = k.decision ? 'view' : 'choose'
          this.render(card.handle)
          return void (await ctx.answerCallbackQuery({ text: speakerCopy.chooseAgain }))
        }
        const result = this.decide(card, ctx.from.id, seen, ui.mode.confirm)
        if (!result.ok) return void (await ctx.answerCallbackQuery({ text: this.refuse(card, result.where) }))
        ui.justSaved = seen + 1
        ui.mode = 'view'
        await ctx.answerCallbackQuery({ text: speakerCopy.saved })
        return
      }
      await ctx.answerCallbackQuery()
      this.render(card.handle)
    })

    // "Other value": the speaker's reply to the force-reply prompt → a read-back on the card.
    dm.on('message', async (ctx, next) => {
      const to = ctx.message.reply_to_message?.message_id
      const p = to === undefined ? undefined : this.prompts.get(`${ctx.chat.id}:${to}`)
      if (!p) return next()
      const card = this.store.getConflictCard(p.handle)
      const link = card && this.store.speakerLink(card.talk_id)
      if (!card || !link || link.telegram_user_id !== ctx.from.id) return next()
      const value = ctx.message.text?.trim().replace(/\s+/g, ' ').slice(0, 200)
      if (!value) return void (await ctx.reply(speakerCopy.textOnly))
      this.prompts.delete(`${ctx.chat.id}:${to}`)
      const k = this.conflictOf(prepView(this.store, card.talk_id, this.opts.prep.state), card.conflict_id)
      const ui = this.uiOf(card, k)
      ui.mode = { confirm: { resolution: 'custom_value', value } }
      ui.notice = undefined
      this.log(`[speaker] other value for card ${card.handle} (${value.length} chars)`)
      this.render(card.handle)
      await ctx.reply(speakerCopy.confirmAbove, card.message_id ? { reply_parameters: { message_id: card.message_id, allow_sending_without_reply: true } } : {})
    })

    return c
  }

  /** The phone unlinked the speaker (DELETE /talks/:id/speaker). */
  async unlinkFromPhone(talkId: string) {
    const link = this.store.unlinkSpeaker(talkId, 'phone')
    if (!link) return false
    this.log(`[speaker] the phone unlinked user ${link.telegram_user_id} from ${talkId}`)
    await this.sync(talkId)
    await this.opts.api.sendMessage(link.chat_id, speakerCopy.unlinkedByPhone(this.title(talkId))).catch(() => {})
    return true
  }
}

async function edit(ctx: Context, text: string) {
  try {
    await ctx.editMessageText(text)
  } catch (err) {
    if (err instanceof GrammyError && err.description.includes('message is not modified')) return
    throw err
  }
}
