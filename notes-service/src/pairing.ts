// T2: invite links. The speaker (the phone, T10; `npm run invite` for now)
// creates a single-use link that expires in 15 minutes. The teammate opens
// it, sees which talk and which presenter their notes go to, and presses Join.
import { randomBytes } from 'node:crypto'
import type { Api } from 'grammy'
import { copy } from './copy.ts'
import type { Invite, Pairing, Store } from './store.ts'

export const INVITE_TTL_MS = 15 * 60 * 1000
/** Telegram deep-link payloads: up to 64 characters from A–Z a–z 0–9 _ - */
export const PAYLOAD_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
/** Longest name we put in front of a note on the lens ("Adhvik · Mention the pilot"). */
export const MAX_NAME = 16

export type InviteProblem = 'unknown' | 'expired' | 'used' | 'revoked'
export type InviteCheck = { ok: true; invite: Invite } | { ok: false; problem: InviteProblem; invite?: Invite }

/** 16 random bytes → 22 characters of base64url: fits the deep-link rules with room to spare. */
export const newInviteToken = () => randomBytes(16).toString('base64url')

export function inviteLink(botUsername: string, token: string) {
  return `https://t.me/${botUsername}?start=${token}`
}

export function createInvite(
  store: Store,
  opts: { talk_id: string; recipient_presenter_id: string; sender_presenter_id?: string | null; display_name?: string | null; ttlMs?: number },
  now = Date.now(),
): Invite {
  const talk = store.getTalk(opts.talk_id)
  if (!talk) throw new Error(`unknown talk ${opts.talk_id}`)
  const recipient = store.getPresenter(opts.recipient_presenter_id)
  if (!recipient || recipient.talk_id !== talk.talk_id) throw new Error(`${opts.recipient_presenter_id} doesn't present in ${opts.talk_id}`)
  const invite = {
    token: newInviteToken(),
    talk_id: talk.talk_id,
    recipient_presenter_id: recipient.presenter_id,
    sender_presenter_id: opts.sender_presenter_id ?? null,
    display_name: opts.display_name ? cleanName(opts.display_name) : null,
    created_at: now,
    expires_at: now + (opts.ttlMs ?? INVITE_TTL_MS),
  }
  store.insertInvite(invite)
  return store.getInvite(invite.token)!
}

export function checkInvite(store: Store, token: string, now = Date.now()): InviteCheck {
  const invite = PAYLOAD_PATTERN.test(token) ? store.getInvite(token) : undefined
  if (!invite) return { ok: false, problem: 'unknown' }
  if (invite.revoked_at !== null) return { ok: false, problem: 'revoked', invite }
  if (invite.used_at !== null) return { ok: false, problem: 'used', invite }
  if (now >= invite.expires_at) return { ok: false, problem: 'expired', invite }
  return { ok: true, invite }
}

/**
 * The name shown on the lens. The speaker's override wins, else the Telegram
 * first name. Control characters and extra spaces go, and a long name is cut
 * to its first word (then to MAX_NAME).
 */
export function cleanName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  let name = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    // T9: the lens shows "Name · note". A name holding the separator (or a
    // lookalike) could fake a second speaker or an approved-looking line.
    .replace(/[\u00b7\u2022\u2027\u2219\u22c5\u30fb\uff65\u25e6\u2023\u2043|:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (name.length > MAX_NAME) name = name.split(' ')[0]
  if ([...name].length > MAX_NAME) name = [...name].slice(0, MAX_NAME).join('')
  return name || 'Teammate'
}

export type JoinResult =
  | { ok: true; pairing: Pairing; movedFrom: string | null }
  | { ok: false; problem: InviteProblem | 'already' ; pairing?: Pairing }

/**
 * Press Join: use the invite (single use, checked again: the card may have sat
 * for a while) and pair this Telegram user, all in one transaction.
 */
export function joinWithInvite(store: Store, token: string, user: { id: number; chat_id: number; first_name: string }, now = Date.now()): JoinResult {
  return store.tx(() => {
    const check = checkInvite(store, token, now)
    if (!check.ok) {
      const current = store.activePairing(user.id)
      if (check.problem === 'used' && check.invite?.used_by === user.id && current?.invite_token === token) return { ok: false, problem: 'already', pairing: current }
      return { ok: false, problem: check.problem }
    }
    const before = store.activePairing(user.id)
    if (!store.useInvite(token, user.id)) return { ok: false, problem: 'used' }
    const invite = check.invite
    const pairing = store.pair({
      telegram_user_id: user.id,
      chat_id: user.chat_id,
      talk_id: invite.talk_id,
      display_name: invite.display_name ?? cleanName(user.first_name),
      recipient_presenter_id: invite.recipient_presenter_id,
      invite_token: token,
    })
    const movedFrom = before && before.talk_id !== invite.talk_id ? before.talk_id : null
    return { ok: true, pairing, movedFrom }
  })
}

/** "Not me": the link reached the wrong person, so nobody else can use it either. */
export function declineInvite(store: Store, token: string, now = Date.now()): InviteCheck {
  const check = checkInvite(store, token, now)
  if (check.ok) store.revokeInvite(token)
  return check
}

/**
 * End a pairing (the phone's "remove", T10) and tell the teammate politely,
 * once: a repeated call finds nothing active and sends nothing.
 */
export async function removeTeammate(api: Pick<Api, 'sendMessage'>, store: Store, telegramUserId: number, reason = 'removed'): Promise<boolean> {
  const pairing = store.activePairing(telegramUserId)
  if (!pairing || !store.revokePairing(telegramUserId, reason)) return false
  const title = store.getTalk(pairing.talk_id)?.title ?? 'the talk'
  try {
    await api.sendMessage(pairing.chat_id, copy.unpaired(title))
  } catch {
    /* blocked the bot already: the pairing is ended either way */
  }
  return true
}
