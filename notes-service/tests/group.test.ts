// T15: the team's group chat. Notes are sent with /note …; the bot answers only to its commands.
// A note from the group is still its sender's own (their private pairing decides talk and presenter).
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { createInvite, joinWithInvite } from '../src/pairing.ts'
import { fakeApp, running, until } from './helpers.ts'

const ADHVIK = { id: 501, first_name: 'Adhvik' }
const SAM = { id: 502, first_name: 'Sam' }
const GROUP = { id: -100123, title: 'Pitch team' }
const TALK = { talk_id: 'talk-1', session_id: 's-1' }

async function ready() {
  const r = await running()
  const s = r.svc.store
  s.upsertTalk('talk-1', 'Pitch · Speaking cues')
  s.upsertPresenter({ presenter_id: 'abhi', talk_id: 'talk-1', name: 'Abhi', wears_glasses: true })
  joinWithInvite(s, createInvite(s, { talk_id: 'talk-1', recipient_presenter_id: 'abhi' }).token, { id: ADHVIK.id, chat_id: ADHVIK.id, first_name: 'Adhvik' })
  return r
}
const inGroup = (r: Awaited<ReturnType<typeof ready>>) => r.tg.sent.filter(m => m.chat_id === GROUP.id)

describe('T15 group chat mode', () => {
  it('explains itself when added, and answers only its own commands', async () => {
    const r = await ready()
    r.tg.addToGroup(SAM, GROUP)
    await r.settle()
    expect(inGroup(r).at(-1)!.text).toBe(copy.groupHelp)
    const before = r.tg.sent.length
    r.tg.text(ADHVIK, 'lunch after this?', { group: GROUP }) // (privacy mode wouldn't even deliver it)
    await r.settle()
    expect(r.tg.sent.length).toBe(before)
  })

  it('a paired teammate’s /note is their note: relayed with their name, card in the group; edit and withdraw work there', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, TALK)
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    const u = r.tg.text(ADHVIK, '/note Mention the pilot', { group: GROUP })
    await r.settle()
    const id = `tg-${GROUP.id}-${u.message.message_id}`
    await until('note', () => app.notes(id).length > 0)
    expect(app.notes(id)[0]).toMatchObject({ sender: { name: 'Adhvik' }, recipient_presenter_id: 'abhi', text: 'Mention the pilot' })
    const card = inGroup(r).at(-1)!
    expect(card.payload.reply_parameters).toMatchObject({ message_id: u.message.message_id })
    expect(r.tg.buttons(GROUP.id, card.message_id)).toEqual([`wd:${id}`])

    // Editing the /note message corrects it (the command itself isn't part of the note).
    r.tg.edit(ADHVIK, u.message.message_id, '/note Mention the clinic pilot', { group: GROUP })
    await r.settle()
    await until('revision', () => app.notes(id).some(n => n.revision === 2))
    expect(app.notes(id).find(n => n.revision === 2)!.text).toBe('Mention the clinic pilot')

    // Only the sender can withdraw it: Sam's press is refused, Adhvik's /withdraw works.
    r.tg.press(SAM, card.message_id, `wd:${id}`, { group: GROUP })
    await r.settle()
    expect(r.tg.callsTo('answerCallbackQuery').at(-1)!.payload.text).toBe(copy.notYours)
    r.tg.text(ADHVIK, '/withdraw', { group: GROUP, replyTo: u.message.message_id })
    await r.settle()
    expect(inGroup(r).at(-1)!.text).toBe(copy.withdrawnOk)
    await until('withdrawn', () => app.got.some(m => m.type === 'teammate_note_withdrawn' && m.note_id === id))
  })

  it('an unpaired member is sent to pair privately; an empty /note gets an example; nothing is stored', async () => {
    const r = await ready()
    await fakeApp(r.svc.port, TALK)
    r.tg.text(SAM, '/note Mention the pilot', { group: GROUP })
    await r.settle()
    expect(inGroup(r).at(-1)!.text).toBe(copy.groupNotPaired)
    r.tg.text(ADHVIK, '/note', { group: GROUP })
    await r.settle()
    expect(inGroup(r).at(-1)!.text).toBe(copy.groupNoteEmpty)
    expect(r.svc.store.listNotes('s-1')).toHaveLength(0)
  })
})
