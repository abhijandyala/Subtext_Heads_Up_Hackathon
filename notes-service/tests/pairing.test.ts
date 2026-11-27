// T2: invite links, the confirmation card, Join / Not me, refusals, re-pairing.
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { checkInvite, cleanName, createInvite, INVITE_TTL_MS, inviteLink, joinWithInvite, MAX_NAME, PAYLOAD_PATTERN, removeTeammate } from '../src/pairing.ts'
import { Store } from '../src/store.ts'
import { running, type Running } from './helpers.ts'

const ADHVIK = { id: 501, first_name: 'Adhvik' }
const SAM = { id: 502, first_name: 'Sam' }

function seed(store: Store) {
  store.upsertTalk('talk-1', 'Pitch · Speaking cues')
  store.upsertPresenter({ presenter_id: 'abhi', talk_id: 'talk-1', name: 'Abhi', wears_glasses: true })
  store.upsertTalk('talk-2', 'Demo day')
  store.upsertPresenter({ presenter_id: 'kim', talk_id: 'talk-2', name: 'Kim', wears_glasses: true })
}
const invite = (store: Store, o: Partial<Parameters<typeof createInvite>[1]> = {}, now?: number) =>
  createInvite(store, { talk_id: 'talk-1', recipient_presenter_id: 'abhi', ...o }, now)

describe('invites', () => {
  it('makes a 22-character single-use token that fits a deep link', () => {
    const store = new Store(':memory:')
    seed(store)
    const i = invite(store)
    expect(i.token).toHaveLength(22)
    expect(i.token).toMatch(PAYLOAD_PATTERN)
    expect(i.expires_at - i.created_at).toBe(INVITE_TTL_MS)
    expect(inviteLink('speaking_cues_dev_bot', i.token)).toBe(`https://t.me/speaking_cues_dev_bot?start=${i.token}`)
    expect(new Set(Array.from({ length: 200 }, () => invite(store).token)).size).toBe(200)
  })

  it('refuses a presenter from another talk', () => {
    const store = new Store(':memory:')
    seed(store)
    expect(() => invite(store, { recipient_presenter_id: 'kim' })).toThrow(/doesn't present/)
  })

  it('checks unknown, malformed, expired, used and revoked tokens', () => {
    const store = new Store(':memory:')
    seed(store)
    const now = Date.now()
    expect(checkInvite(store, 'nope')).toMatchObject({ ok: false, problem: 'unknown' })
    expect(checkInvite(store, '../etc/passwd')).toMatchObject({ ok: false, problem: 'unknown' })
    const old = invite(store, {}, now - INVITE_TTL_MS - 1)
    expect(checkInvite(store, old.token, now)).toMatchObject({ ok: false, problem: 'expired' })
    const used = invite(store)
    expect(joinWithInvite(store, used.token, { id: 501, chat_id: 501, first_name: 'Adhvik' }).ok).toBe(true)
    expect(checkInvite(store, used.token)).toMatchObject({ ok: false, problem: 'used' })
    const revoked = invite(store)
    store.revokeInvite(revoked.token)
    expect(checkInvite(store, revoked.token)).toMatchObject({ ok: false, problem: 'revoked' })
  })

  it('keeps names short and clean for the lens', () => {
    expect(cleanName('Adhvik')).toBe('Adhvik')
    expect(cleanName('  Mary   Jane  ')).toBe('Mary Jane')
    expect(cleanName('Alexandria Ocasio-Cortez')).toBe('Alexandria')
    expect([...cleanName('Supercalifragilisticexpialidocious')]).toHaveLength(MAX_NAME)
    expect(cleanName('Ad‮hvik\u0007')).toBe('Adhvik')
    expect(cleanName('​ ')).toBe('Teammate')
  })

  it('tells a removed teammate once', async () => {
    const store = new Store(':memory:')
    seed(store)
    joinWithInvite(store, invite(store).token, { id: 501, chat_id: 501, first_name: 'Adhvik' })
    const sent: Array<[number, string]> = []
    const api = { sendMessage: async (chat: number | string, text: string) => (sent.push([Number(chat), text]), {}) } as never
    expect(await removeTeammate(api, store, 501)).toBe(true)
    expect(await removeTeammate(api, store, 501)).toBe(false)
    expect(sent).toEqual([[501, copy.unpaired('Pitch · Speaking cues')]])
    expect(store.activePairing(501)).toBeUndefined()
  })
})

describe('pairing through the bot', () => {
  const ready = async () => {
    const r = await running()
    seed(r.svc.store)
    return r
  }
  /** Open an invite link as `who`; returns the card's message id. */
  const open = async (r: Running, who: typeof ADHVIK, token: string) => {
    const before = r.tg.sent.length
    r.tg.text(who, `/start ${token}`)
    await r.settle()
    expect(r.tg.sent.length).toBe(before + 1)
    return r.tg.sent.at(-1)!
  }
  const press = async (r: Running, who: typeof ADHVIK, messageId: number, data: string) => {
    r.tg.press(who, messageId, data)
    await r.settle()
  }

  it('shows the talk title and recipient, and pairs on Join', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const card = await open(r, ADHVIK, i.token)
    expect(card.text).toContain('Pitch · Speaking cues')
    expect(card.text).toContain('Your notes go to Abhi (wearing G2 glasses)')
    expect(card.text).toContain('“Adhvik · your note”')
    expect(r.tg.buttons(ADHVIK.id, card.message_id)).toEqual([`join:${i.token}`, `notme:${i.token}`])
    expect(r.svc.store.activePairing(ADHVIK.id)).toBeUndefined() // not before Join

    await press(r, ADHVIK, card.message_id, `join:${i.token}`)
    expect(r.svc.store.activePairing(ADHVIK.id)).toMatchObject({ talk_id: 'talk-1', recipient_presenter_id: 'abhi', display_name: 'Adhvik', chat_id: ADHVIK.id })
    const edit = r.tg.edits.at(-1)!
    expect(edit.text).toBe(copy.joined({ title: 'Pitch · Speaking cues', recipient: 'Abhi', name: 'Adhvik', movedFrom: null }))
    expect(r.tg.buttons(ADHVIK.id, card.message_id)).toEqual([]) // buttons gone
    // The press was answered before any other work.
    const methods = r.tg.calls.map(c => c.method).filter(m => m === 'answerCallbackQuery' || m === 'editMessageText')
    expect(methods).toEqual(['answerCallbackQuery', 'editMessageText'])

    r.tg.text(ADHVIK, '/status')
    r.tg.text(ADHVIK, 'Mention the pilot')
    await r.settle()
    expect(r.tg.sent.slice(-2).map(s => s.text)).toEqual([
      copy.status({ title: 'Pitch · Speaking cues', recipient: 'Abhi', name: 'Adhvik' }),
      copy.notStarted('Pitch · Speaking cues'),
    ])
  })

  it('uses the speaker’s name override', async () => {
    const r = await ready()
    const i = invite(r.svc.store, { display_name: 'Adhvik (CTO)' })
    const card = await open(r, ADHVIK, i.token)
    expect(card.text).toContain('“Adhvik (CTO) · your note”')
    await press(r, ADHVIK, card.message_id, `join:${i.token}`)
    expect(r.svc.store.activePairing(ADHVIK.id)?.display_name).toBe('Adhvik (CTO)')
  })

  it('refuses a reused link, and tells its owner they are already in', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const card = await open(r, ADHVIK, i.token)
    await press(r, ADHVIK, card.message_id, `join:${i.token}`)
    expect((await open(r, SAM, i.token)).text).toBe(copy.invite.used)
    expect((await open(r, ADHVIK, i.token)).text).toBe(copy.status({ title: 'Pitch · Speaking cues', recipient: 'Abhi', name: 'Adhvik' }))
    expect(r.svc.store.activePairing(SAM.id)).toBeUndefined()
  })

  it('refuses a link after 15 minutes', async () => {
    const r = await ready()
    const i = invite(r.svc.store, {}, Date.now() - INVITE_TTL_MS - 1000)
    expect((await open(r, ADHVIK, i.token)).text).toBe(copy.invite.expired)
  })

  it('refuses Join if the link expired while the card sat there', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const card = await open(r, ADHVIK, i.token)
    r.svc.store.db.prepare('UPDATE invites SET expires_at = ? WHERE token = ?').run(Date.now() - 1, i.token)
    await press(r, ADHVIK, card.message_id, `join:${i.token}`)
    expect(r.tg.edits.at(-1)?.text).toBe(copy.invite.expired)
    expect(r.svc.store.activePairing(ADHVIK.id)).toBeUndefined()
  })

  it('lets only the first of two people with the same link join', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const a = await open(r, ADHVIK, i.token)
    const b = await open(r, SAM, i.token)
    await press(r, ADHVIK, a.message_id, `join:${i.token}`)
    await press(r, SAM, b.message_id, `join:${i.token}`)
    expect(r.svc.store.activePairing(ADHVIK.id)).toBeDefined()
    expect(r.svc.store.activePairing(SAM.id)).toBeUndefined()
    expect(r.tg.edits.find(e => e.chat_id === SAM.id)?.text).toBe(copy.invite.used)
  })

  it('treats a double press and a replayed press as one Join', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const card = await open(r, ADHVIK, i.token)
    const first = r.tg.press(ADHVIK, card.message_id, `join:${i.token}`)
    r.tg.press(ADHVIK, card.message_id, `join:${i.token}`) // a second, separate press
    await r.settle()
    const rows = r.svc.store.counts()
    r.tg.replay(first) // Telegram redelivers the first press (same update_id)
    await r.settle()
    expect(r.tg.edits).toHaveLength(1)
    expect(r.logs).toContain(`[bot] update ${first.update_id} seen before: skipped`) // it did reach the service
    expect(r.tg.callsTo('answerCallbackQuery')).toHaveLength(2) // the replay isn't handled at all
    expect(r.svc.store.counts()).toEqual(rows)
    expect(r.svc.store.counts().pairings).toBe(1)
  })

  it('cancels the link on Not me', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const card = await open(r, SAM, i.token)
    await press(r, SAM, card.message_id, `notme:${i.token}`)
    expect(r.tg.edits.at(-1)?.text).toBe(copy.declined)
    expect(r.svc.store.activePairing(SAM.id)).toBeUndefined()
    expect((await open(r, ADHVIK, i.token)).text).toBe(copy.invite.revoked)
  })

  it('moves a re-paired teammate to the new talk and says so', async () => {
    const r = await ready()
    const first = invite(r.svc.store)
    const c1 = await open(r, ADHVIK, first.token)
    await press(r, ADHVIK, c1.message_id, `join:${first.token}`)
    const second = createInvite(r.svc.store, { talk_id: 'talk-2', recipient_presenter_id: 'kim' })
    const c2 = await open(r, ADHVIK, second.token)
    expect(c2.text).toContain('You’re currently paired with “Pitch · Speaking cues”. Joining moves you to this talk.')
    await press(r, ADHVIK, c2.message_id, `join:${second.token}`)
    expect(r.tg.edits.at(-1)?.text).toBe(copy.joined({ title: 'Demo day', recipient: 'Kim', name: 'Adhvik', movedFrom: 'Pitch · Speaking cues' }))
    expect(r.svc.store.activePairing(ADHVIK.id)).toMatchObject({ talk_id: 'talk-2', recipient_presenter_id: 'kim' })
  })

  it('ends the pairing when the teammate blocks the bot', async () => {
    const r = await ready()
    const i = invite(r.svc.store)
    const card = await open(r, ADHVIK, i.token)
    await press(r, ADHVIK, card.message_id, `join:${i.token}`)
    r.tg.block(ADHVIK)
    await r.settle()
    expect(r.svc.store.activePairing(ADHVIK.id)).toBeUndefined()
    expect(r.svc.store.getPairing(ADHVIK.id)?.revoked_reason).toBe('blocked')
  })

  it('answers unknown buttons and refuses unknown links', async () => {
    const r = await ready()
    const msg = await open(r, ADHVIK, 'AAAAAAAAAAAAAAAAAAAAAA')
    expect(msg.text).toBe(copy.invite.unknown)
    // An old card from before a restart, with data we no longer use.
    r.tg.messages.set(`${ADHVIK.id}:${msg.message_id}`, { text: 'old', buttons: ['legacy:1'] })
    await press(r, ADHVIK, msg.message_id, 'legacy:1')
    expect(r.tg.callsTo('answerCallbackQuery')).toHaveLength(1)
  })
})
