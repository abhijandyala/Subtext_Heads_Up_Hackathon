// T3: a paired teammate's message during a live session becomes exactly one note.
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { NOTES_PER_MINUTE } from '../src/bot.ts'
import { createInvite, joinWithInvite } from '../src/pairing.ts'
import { running, type Running } from './helpers.ts'

const ADHVIK = { id: 501, first_name: 'Adhvik' }
const SAM = { id: 502, first_name: 'Sam' }
const TITLE = 'Pitch · Speaking cues'

async function paired() {
  const r = await running()
  const s = r.svc.store
  s.upsertTalk('talk-1', TITLE)
  s.upsertPresenter({ presenter_id: 'abhi', talk_id: 'talk-1', name: 'Abhi', wears_glasses: true })
  for (const u of [ADHVIK, SAM]) joinWithInvite(s, createInvite(s, { talk_id: 'talk-1', recipient_presenter_id: 'abhi' }).token, { id: u.id, chat_id: u.id, first_name: u.first_name })
  return r
}
const live = (r: Running) => r.svc.store.startSession('s-1', 'talk-1')

describe('note intake', () => {
  it('turns a message into a note and answers with one status card, as a reply', async () => {
    const r = await paired()
    live(r)
    const u = r.tg.text(ADHVIK, 'Mention the pilot')
    await r.settle()
    const notes = r.svc.store.listNotes('s-1')
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ note_id: `tg-${ADHVIK.id}-${u.message.message_id}`, sender_name: 'Adhvik', recipient_presenter_id: 'abhi', text: 'Mention the pilot', revision: 1 })
    expect(r.tg.sent).toHaveLength(1)
    // No glasses app on the relay yet, so the first card already says so (T6 wording).
    expect(r.tg.sent[0].text.startsWith('Can’t reach Abhi’s glasses right now.')).toBe(true)
    expect(r.tg.buttons(ADHVIK.id, r.tg.sent[0].message_id)).toEqual([`wd:tg-${ADHVIK.id}-${u.message.message_id}`])
    expect(r.tg.sent[0].payload.reply_parameters).toMatchObject({ message_id: u.message.message_id })
    expect(notes[0].status_message_id).toBe(r.tg.sent[0].message_id)
    // No glasses app connected: the note waits as pending.
    expect(notes[0].state).toBe('pending')
  })

  it('makes one note and one card from an update delivered three times', async () => {
    const r = await paired()
    live(r)
    const u = r.tg.text(ADHVIK, 'Mention the pilot')
    await r.settle()
    r.tg.replay(u)
    r.tg.replay(u)
    await r.settle()
    expect(r.logs.filter(l => l === `[bot] update ${u.update_id} seen before: skipped`)).toHaveLength(2) // both reached the service
    expect(r.svc.store.listNotes('s-1')).toHaveLength(1)
    expect(r.tg.sent).toHaveLength(1)
  })

  it('limits a burst to 5 notes a minute and says so once', async () => {
    const r = await paired()
    live(r)
    for (let i = 1; i <= 10; i++) r.tg.text(ADHVIK, `note ${i}`)
    await r.settle()
    const notes = r.svc.store.listNotes('s-1')
    expect(notes.map(n => n.text)).toEqual(Array.from({ length: NOTES_PER_MINUTE }, (_, i) => `note ${i + 1}`))
    expect(r.tg.sent.filter(m => m.text === copy.rateLimited)).toHaveLength(1)
    expect(r.tg.sent.filter(m => r.tg.buttons(ADHVIK.id, m.message_id).length > 0)).toHaveLength(NOTES_PER_MINUTE) // one card each
    // Another sender isn't affected.
    r.tg.text(SAM, 'Time check: 2 min')
    await r.settle()
    expect(r.svc.store.listNotes('s-1')).toHaveLength(NOTES_PER_MINUTE + 1)
  })

  it('refuses notes before Start and after End, without queueing them', async () => {
    const r = await paired()
    r.tg.text(ADHVIK, 'too early')
    await r.settle()
    expect(r.tg.sent.at(-1)?.text).toBe(copy.notStarted(TITLE))
    live(r)
    r.svc.store.endSession('s-1')
    r.tg.text(ADHVIK, 'too late')
    await r.settle()
    expect(r.tg.sent.at(-1)?.text).toBe(copy.ended(TITLE))
    expect(r.svc.store.counts().notes).toBe(0)
  })

  it('answers non-text and unknown commands without making notes', async () => {
    const r = await paired()
    live(r)
    r.tg.push({ message: { message_id: 900, date: 0, chat: { id: ADHVIK.id, type: 'private' }, from: { ...ADHVIK, is_bot: false }, sticker: { file_id: 'x', file_unique_id: 'y', type: 'regular', width: 1, height: 1, is_animated: false, is_video: false } } })
    r.tg.text(ADHVIK, '/foo')
    await r.settle()
    expect(r.tg.sent.map(m => m.text)).toEqual([copy.textOnly, copy.unknownCommand])
    expect(r.svc.store.counts().notes).toBe(0)
  })

  it('warns that a long note is shortened on the lens', async () => {
    const r = await paired()
    live(r)
    r.tg.text(ADHVIK, 'Mention that the pilot with the logistics company started in March and already covers three warehouses')
    await r.settle()
    expect(r.tg.sent[0].text).toContain('Long note: the glasses show a short version.')
  })

  it('never sends a second card when the first send failed with a 5xx', async () => {
    const r = await paired()
    live(r)
    r.tg.failNext.set('sendMessage', { status: 502 })
    r.tg.text(ADHVIK, 'Mention the pilot')
    await r.settle()
    expect(r.tg.callsTo('sendMessage')).toHaveLength(1)
    expect(r.tg.sent).toHaveLength(0)
    expect(r.svc.store.listNotes('s-1')).toHaveLength(1) // the note still exists and is relayed
  })
})
