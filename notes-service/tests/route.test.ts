// T11: the whole route on the fake Telegram, driven by a scripted teammate:
// phone API invite → /start <token> → Join → notes, an edit, Withdraw, and
// Telegram's failure modes (a redelivered update, a 429 storm, a 5xx), with
// a fake glasses app on the relay. Zero repeated sends is a release gate.
import { describe, expect, it } from 'vitest'
import { Teammate, cardsPerMessage, duplicateSends } from '../tools/fake-telegram/teammate.ts'
import { fakeApp, running, until, type Running } from './helpers.ts'

const SESSION = { talk_id: 'talk-1', session_id: 's-1' }

async function api(r: Running, method: string, path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${r.svc.port}${path}`, {
    method,
    headers: { authorization: `Bearer ${r.svc.ownerToken}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, json: res.status === 204 ? null : ((await res.json()) as Record<string, unknown>) }
}

/** The phone creates the talk and an invite; Adhvik opens it and presses Join. */
async function pairedThroughTelegram() {
  const r = await running({ seedDemo: false })
  await api(r, 'PUT', '/talks/talk-1', { title: 'Pitch · Speaking cues', presenters: [{ presenter_id: 'abhi', name: 'Abhi', wears_glasses: true }] })
  const invite = await api(r, 'POST', '/talks/talk-1/invites', { recipient: 'abhi' })
  const adhvik = new Teammate(r.tg, { id: 501, first_name: 'Adhvik' })
  adhvik.open(String(invite.json!.token))
  await r.settle()
  adhvik.join()
  await r.settle()
  return { r, adhvik }
}
async function withApp(r: Running) {
  const app = await fakeApp(r.svc.port, SESSION)
  await until('relay ready', () => app.got.some(m => m.type === 'relay_ready'))
  return app
}
const cardOf = (r: Running, noteId: string) => {
  const m = r.svc.store.getNote(noteId)?.status_message_id
  return m == null ? '' : (r.tg.textOf(501, m) ?? '')
}

describe('T11 scripted teammate on the fake Telegram', () => {
  it('pairs through /start <invite> and Join, then a note, an edit and Withdraw reach the app once each', async () => {
    const { r, adhvik } = await pairedThroughTelegram()
    expect(r.svc.store.activePairing(501)).toMatchObject({ talk_id: 'talk-1', recipient_presenter_id: 'abhi', display_name: 'Adhvik' })
    // Join turns the invite card itself into the confirmation (edited in place).
    const inviteCard = adhvik.inbox().find(m => r.tg.buttons(501, m.message_id).length === 0 && r.tg.textOf(501, m.message_id)?.startsWith('You’re in.'))
    expect(r.tg.textOf(501, inviteCard!.message_id)).toMatch(/^You’re in\. Your notes go to Abhi/)

    const app = await withApp(r)
    const n = adhvik.say('Mention the pilot')
    await until('note on the app', () => app.notes(n.note_id).length === 1)
    adhvik.edit(n.message.message_id, 'Mention the pilot results')
    await until('revision 2', () => app.notes(n.note_id).some(m => m.revision === 2))
    await until('card sent', () => r.svc.store.getNote(n.note_id)?.status_message_id != null)
    adhvik.withdraw(n.note_id, r.svc.store.getNote(n.note_id)!.status_message_id!)
    await until('withdrawn on the app', () => app.got.some(m => m.type === 'teammate_note_withdrawn' && m.note_id === n.note_id))
    await until('card says withdrawn', () => cardOf(r, n.note_id).startsWith('Withdrawn'))

    expect(app.notes(n.note_id).map(m => [m.revision, m.text])).toEqual([
      [1, 'Mention the pilot'],
      [2, 'Mention the pilot results'],
    ])
    expect(r.svc.store.getNote(n.note_id)?.state).toBe('withdrawn')
    expect([...cardsPerMessage(r.tg, 501).values()]).toEqual([1])
    expect(duplicateSends(r.tg)).toEqual([])
  })

  it('a redelivery of every update in the conversation changes nothing', async () => {
    const { r, adhvik } = await pairedThroughTelegram()
    const app = await withApp(r)
    const n = adhvik.say('Mention the pilot')
    await until('note on the app', () => app.notes(n.note_id).length === 1)
    adhvik.edit(n.message.message_id, 'Mention the pilot results')
    await until('revision 2', () => app.notes(n.note_id).length === 2)
    await r.settle()
    const offset = r.svc.poller.offset
    const before = { rows: r.svc.store.counts(), sent: r.tg.sent.length, edits: r.tg.edits.length, toApp: app.got.length, note: r.svc.store.getNote(n.note_id) }

    for (const u of adhvik.updates) adhvik.again(u) // /start, Join, the note, the edit
    await r.settle()

    expect(r.logs.filter(l => / seen before: skipped$/.test(l))).toHaveLength(adhvik.updates.length)
    expect(r.svc.poller.offset).toBe(offset)
    adhvik.again(adhvik.updates[0]) // the oldest alone: it must not move the offset back
    await r.settle()
    expect(r.svc.poller.offset).toBe(offset)
    expect(r.svc.store.counts()).toEqual(before.rows)
    expect(r.tg.sent).toHaveLength(before.sent)
    expect(app.got).toHaveLength(before.toApp)
    expect(r.svc.store.getNote(n.note_id)).toEqual(before.note)
    expect(duplicateSends(r.tg)).toEqual([])
  })

  it('a 429 storm on every method: each note still reaches the app once, one card each, zero duplicate sends', async () => {
    const { r, adhvik } = await pairedThroughTelegram()
    const app = await withApp(r)
    const sendCallsBefore = r.tg.callsTo('sendMessage').length
    const storm = { status: 429, retryAfterS: 1 }
    r.tg.fail('getUpdates', storm)
    r.tg.fail('sendMessage', storm, storm, storm)
    r.tg.fail('editMessageText', storm, storm, storm)
    r.tg.fail('setMessageReaction', storm, storm)
    const notes = ['Mention the pilot', 'Slide 6 next', 'Time check · 2 min left'].map(t => adhvik.say(t))
    for (const n of notes) await until(`${n.note_id} on the app`, () => app.notes(n.note_id).length === 1, 10_000)
    for (const n of notes) {
      app.report(n.note_id, 1, 'shown')
      await until(`${n.note_id} card shown`, () => cardOf(r, n.note_id).startsWith('Shown to Abhi.'), 15_000)
    }

    expect(r.tg.callsTo('sendMessage').length - sendCallsBefore).toBe(notes.length + 3) // 3 refused, then one per note
    expect(notes.map(n => cardsPerMessage(r.tg, 501).get(n.message.message_id))).toEqual([1, 1, 1])
    expect(notes.map(n => app.notes(n.note_id).length)).toEqual([1, 1, 1])
    // Reactions wait out their own 429s (auto-retry), after the card.
    await until('reactions', () => notes.every(n => r.tg.reactions.get(`501:${n.message.message_id}`) === '👀'), 10_000)
    expect(duplicateSends(r.tg)).toEqual([])
  }, 40_000)

  it('a 5xx on a card send is never retried (it may have gone through); the note still reaches the app', async () => {
    const { r, adhvik } = await pairedThroughTelegram()
    const app = await withApp(r)
    const sendCallsBefore = r.tg.callsTo('sendMessage').length
    r.tg.fail('sendMessage', { status: 502 })
    const n = adhvik.say('Mention the pilot')
    await until('note on the app', () => app.notes(n.note_id).length === 1)
    await r.settle()
    expect(r.tg.callsTo('sendMessage').length - sendCallsBefore).toBe(1)
    expect(cardsPerMessage(r.tg, 501).get(n.message.message_id)).toBeUndefined()
    expect(duplicateSends(r.tg)).toEqual([])
  })

  it('reports timing events for latency measurement (T12): Telegram date, card sent, card edited; no note text', async () => {
    const { r, adhvik } = await pairedThroughTelegram()
    const app = await withApp(r)
    const n = adhvik.say('Mention the pilot')
    await until('note on the app', () => app.notes(n.note_id).length === 1)
    app.report(n.note_id, 1, 'shown')
    await until('card shown', () => cardOf(r, n.note_id).startsWith('Shown to Abhi.'))
    const mine = r.timings.filter(e => e.note_id === n.note_id)
    const kinds = mine.map(e => (e.kind === 'card_edited' ? `${e.kind}:${e.state}` : e.kind))
    expect(kinds.slice(0, 2)).toEqual(['received', 'card_sent'])
    expect(kinds.at(-1)).toBe('card_edited:shown') // maybe after an edit for delivered, depending on timing
    const received = mine[0] as Extract<(typeof mine)[number], { kind: 'received' }>
    expect(received.telegram_ms).toBe(n.message.date * 1000)
    expect(received.at).toBe(r.svc.store.getNote(n.note_id)!.created_at)
    expect(JSON.stringify(r.timings)).not.toContain('pilot')
  })
})
