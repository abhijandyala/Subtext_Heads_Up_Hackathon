// T6: the sender's status card. One bot message per note, sent as a reply to
// the teammate's message (T3) and edited in place as the note moves. Words
// never overclaim: "hidden" is not "used", only Adhvik's note_spoken is "said".
//
// Edits are coalesced: at most one per card per second, always the latest
// state. Editing is idempotent (the same text again is "not modified"), so a
// failed edit is simply retried later and can never post a second card.
// Optional reactions on the teammate's own message: 👀 shown, 🫡 said.
import { GrammyError, HttpError, InlineKeyboard, type Api } from 'grammy'
import { FINAL_STATES } from './states.ts'
import type { Note, Store } from './store.ts'

export const LONG_NOTE = 80
export const EDIT_EVERY_MS = 1000

export interface CardFacts {
  recipient: string
  /** It was on the lens at some point (for "withdrawn" and "hidden" wording). */
  wasShown: boolean
  /** Its session has ended (an expired note: "the talk ended" vs "too old"). */
  sessionEnded: boolean
  expireMinutes: number
}

export function cardText(n: Note, f: CardFacts): string {
  const r = f.recipient
  const body: Record<Note['state'], string> = {
    received: `Got it. Waiting for a pause in ${r}’s talk.`,
    pending: `Can’t reach ${r}’s glasses right now. It’ll go through if it’s still relevant.`,
    // "a pause", not "the next pause": with several notes waiting, the next
    // pause may go to another one first (T12).
    delivered: `On ${r}’s glasses, waiting for a pause.`,
    shown: `Shown to ${r}.`,
    hidden: `Shown to ${r}, then hidden from the lens. (Hiding doesn’t mean it was used or ignored.)`,
    spoken: `${r} said it.`,
    withdrawn: f.wasShown ? `Withdrawn and taken off ${r}’s lens.` : 'Withdrawn. It won’t be shown.',
    expired: f.sessionEnded ? 'Not shown: the talk ended.' : `Not shown: it waited over ${f.expireMinutes} minutes, so it’s too old now.`,
    rejected: 'Not delivered.',
  }
  let text = (n.revision > 1 && !FINAL_STATES.has(n.state) ? 'Updated. ' : '') + body[n.state]
  if (!FINAL_STATES.has(n.state)) {
    if (n.text.length > LONG_NOTE) text += '\n\nLong note: the glasses show a short version.'
    text += '\n\nEdit your message to correct it.'
  }
  return text
}

/** Withdraw while it can still matter; no buttons once final. */
export function cardButtons(n: Note): InlineKeyboard | undefined {
  return FINAL_STATES.has(n.state) ? undefined : new InlineKeyboard().text('Withdraw', `wd:${n.note_id}`)
}

const REACTION: Partial<Record<Note['state'], string>> = { shown: '👀', hidden: '👀', spoken: '🫡' }

type CardApi = Pick<Api, 'editMessageText' | 'setMessageReaction'>

export class CardUpdater {
  /** Last text + buttons sent per card, so an unchanged state costs nothing. */
  private sent = new Map<string, string>()
  private reacted = new Map<string, string>()
  private lastEditAt = new Map<string, number>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private failures = new Map<string, number>()
  private stopped = false
  /** True while edits fail for network/5xx reasons (Telegram unreachable). */
  offline = false
  edits = 0

  constructor(
    private readonly api: CardApi,
    private readonly store: Store,
    private readonly opts: { log: (line: string) => void; expireMinutes: number; everyMs?: number; onEdited?: (n: Note, at: number) => void },
  ) {}

  get queued() {
    return this.timers.size
  }

  facts(n: Note): CardFacts {
    return {
      recipient: this.store.getPresenter(n.recipient_presenter_id)?.name ?? 'the presenter',
      wasShown: this.store.events(n.note_id).some(e => e.state === 'shown'),
      sessionEnded: this.store.getSession(n.session_id)?.state === 'ended',
      expireMinutes: this.opts.expireMinutes,
    }
  }

  /** The card was just sent with this content (T3). */
  sentNow(n: Note, text: string) {
    this.sent.set(n.note_id, text + JSON.stringify(cardButtons(n)?.inline_keyboard ?? []))
    this.lastEditAt.set(n.note_id, Date.now())
  }

  /** The note changed: bring its card up to date soon (coalesced). */
  update(noteId: string) {
    if (this.stopped || this.timers.has(noteId)) return
    const wait = Math.max(0, (this.lastEditAt.get(noteId) ?? 0) + (this.opts.everyMs ?? EDIT_EVERY_MS) - Date.now())
    this.schedule(noteId, wait)
  }

  stop() {
    this.stopped = true
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }

  private schedule(noteId: string, ms: number) {
    this.timers.set(
      noteId,
      setTimeout(() => {
        this.timers.delete(noteId)
        void this.flush(noteId)
      }, ms),
    )
  }

  private async flush(noteId: string) {
    const n = this.store.getNote(noteId)
    if (!n || n.status_message_id === null || this.stopped) return
    const text = cardText(n, this.facts(n))
    const buttons = cardButtons(n)
    const key = text + JSON.stringify(buttons?.inline_keyboard ?? [])
    try {
      if (this.sent.get(noteId) !== key) {
        this.lastEditAt.set(noteId, Date.now())
        try {
          await this.api.editMessageText(n.chat_id, n.status_message_id, text, buttons ? { reply_markup: buttons } : {})
          this.edits++
          this.opts.onEdited?.(n, Date.now())
        } catch (err) {
          if (!(err instanceof GrammyError && err.description.includes('message is not modified'))) throw err
        }
        this.sent.set(noteId, key)
      }
      await this.react(n)
      this.failures.delete(noteId)
      this.offline = false
    } catch (err) {
      if (err instanceof GrammyError && err.error_code !== 429 && err.error_code < 500) {
        // The card is gone, or the user blocked the bot: nothing more to do.
        this.opts.log(`[card] ${noteId}: giving up (${err.description})`)
        this.sent.set(noteId, key)
        return
      }
      const tries = (this.failures.get(noteId) ?? 0) + 1
      this.failures.set(noteId, tries)
      this.offline = err instanceof HttpError || (err instanceof GrammyError && err.error_code >= 500)
      const retryMs = Math.min(30_000, 1000 * 2 ** Math.min(tries, 5))
      this.opts.log(`[card] ${noteId}: edit failed (${err instanceof GrammyError ? err.description : 'network'}); retry in ${retryMs} ms`)
      if (!this.stopped && !this.timers.has(noteId)) this.schedule(noteId, retryMs)
    }
  }

  private async react(n: Note) {
    const want = REACTION[n.state] ?? (n.state === 'withdrawn' ? '' : undefined)
    if (want === undefined || this.reacted.get(n.note_id) === want) return
    if (want === '' && !this.reacted.has(n.note_id)) return
    try {
      await this.api.setMessageReaction(n.chat_id, n.message_id, want ? [{ type: 'emoji', emoji: want as '👀' }] : [])
    } catch (err) {
      // A reaction is a nicety: never retry it, never let it block the card.
      if (err instanceof HttpError || (err instanceof GrammyError && err.error_code >= 500)) throw err
    }
    this.reacted.set(n.note_id, want)
  }
}
