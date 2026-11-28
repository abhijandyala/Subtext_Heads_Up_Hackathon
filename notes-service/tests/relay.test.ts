// T4: the notes relay against a fake glasses-app socket.
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { createInvite, joinWithInvite } from '../src/pairing.ts'
import { fakeApp, running, sleep, until, type Running } from './helpers.ts'

const ADHVIK = { id: 501, first_name: 'Adhvik' }
const TALK = { talk_id: 'talk-1', session_id: 's-1' }

async function ready() {
  const r = await running()
  const s = r.svc.store
  s.upsertTalk('talk-1', 'Pitch · Speaking cues')
  s.upsertPresenter({ presenter_id: 'abhi', talk_id: 'talk-1', name: 'Abhi', wears_glasses: true })
  joinWithInvite(s, createInvite(s, { talk_id: 'talk-1', recipient_presenter_id: 'abhi' }).token, { id: ADHVIK.id, chat_id: ADHVIK.id, first_name: 'Adhvik' })
  return r
}
async function note(r: Running, text: string) {
  const u = r.tg.text(ADHVIK, text)
  await r.settle()
  return `tg-${ADHVIK.id}-${u.message.message_id}`
}
const state = (r: Running, id: string) => r.svc.store.getNote(id)?.state

describe('notes relay', () => {
  it('refuses a wrong token and an unknown talk', async () => {
    const r = await ready()
    const bad = await fakeApp(r.svc.port, { ...TALK, app_token: 'nope' })
    await until('closed', () => bad.closed() !== null)
    expect(bad.closed()?.code).toBe(4001)
    expect(bad.got[0]).toMatchObject({ type: 'relay_error', reason: 'bad app_token' })
    const other = await fakeApp(r.svc.port, { talk_id: 'talk-x', session_id: 's-9' })
    await until('closed', () => other.closed() !== null)
    expect(other.closed()?.code).toBe(4004)
    expect(r.svc.store.getSession('s-9')).toBeUndefined()
  })

  it('opens the talk’s live route on hello and delivers a note within a second, in the contract’s shape', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, TALK)
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    expect(r.svc.store.liveSession('talk-1')?.session_id).toBe('s-1')
    expect(r.svc.health().apps).toBe(1)
    const t0 = Date.now()
    const id = await note(r, 'Mention the pilot')
    await until('note', () => app.notes(id).length > 0, 1000)
    expect(Date.now() - t0).toBeLessThan(1000)
    const m = app.notes(id)[0]
    expect(m).toMatchObject({ v: 0, type: 'teammate_note', session_id: 's-1', note_id: id, revision: 1, sender: { name: 'Adhvik' }, recipient_presenter_id: 'abhi', text: 'Mention the pilot' })
    expect(typeof m.msg_id).toBe('string')
    expect(Date.parse(m.sent_wall as string)).not.toBeNaN()
    await until('delivered', () => state(r, id) === 'delivered')
    await sleep(700) // acked: no more resends
    expect(app.notes(id)).toHaveLength(1)
  })

  it('resends until the app acks', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, { ...TALK, autoAck: false })
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    const id = await note(r, 'Mention the pilot')
    await until('resent', () => app.notes(id).length >= 3, 2000)
    expect(state(r, id)).toBe('received')
    app.report(id, 1, 'delivered')
    await until('delivered', () => state(r, id) === 'delivered')
    const count = app.notes(id).length
    await sleep(600)
    expect(app.notes(id).length).toBe(count)
  })

  it('delivers notes sent during a drop exactly once after reconnect, and never a note withdrawn meanwhile', async () => {
    const r = await ready()
    const a = await fakeApp(r.svc.port, TALK)
    await until('ready', () => a.got.some(m => m.type === 'relay_ready'))
    const before = await note(r, 'before the drop')
    await until('delivered', () => state(r, before) === 'delivered')
    a.drop()
    await until('app gone', () => r.svc.health().apps === 0)
    const n1 = await note(r, 'during the drop 1')
    const n2 = await note(r, 'during the drop 2')
    const gone = await note(r, 'withdrawn during the drop')
    expect([state(r, n1), state(r, n2), state(r, gone)]).toEqual(['pending', 'pending', 'pending'])
    r.svc.relay.noteChanged(r.svc.store.setNoteState(gone, 'withdrawn', 'telegram')!)

    const b = await fakeApp(r.svc.port, TALK)
    await until('both delivered', () => state(r, n1) === 'delivered' && state(r, n2) === 'delivered')
    await sleep(700)
    expect(b.notes(n1)).toHaveLength(1)
    expect(b.notes(n2)).toHaveLength(1)
    expect(b.notes(gone)).toHaveLength(0)
    expect(b.got.filter(m => m.type === 'teammate_note_withdrawn').map(m => m.note_id)).toEqual([gone])
    // The note from before the drop is re-sent once (same revision: a no-op in the app) so a restarted app has it.
    expect(b.notes(before)).toHaveLength(1)
  })

  it('records shown, hidden, recall and spoken, and implies a lost ack', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, { ...TALK, autoAck: false })
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    const id = await note(r, 'Mention the pilot')
    app.report(id, 1, 'shown') // its delivered ack was lost
    await until('shown', () => state(r, id) === 'shown')
    app.report(id, 1, 'hidden')
    await until('hidden', () => state(r, id) === 'hidden')
    app.report(id, 1, 'shown')
    await until('recalled', () => state(r, id) === 'shown')
    app.report(id, 1, 'spoken')
    await until('spoken', () => state(r, id) === 'spoken')
    expect(r.svc.store.events(id).map(e => `${e.state}:${e.source}`)).toEqual(['received:telegram', 'delivered:app', 'shown:app', 'hidden:app', 'shown:app', 'spoken:adhvik'])
  })

  it('ignores reports for an older revision and for other sessions', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, TALK)
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    const id = await note(r, 'v1')
    await until('delivered', () => state(r, id) === 'delivered')
    r.svc.relay.noteChanged(r.svc.store.reviseNote(id, 'v2')!)
    await until('v2 delivered', () => app.notes(id).some(m => m.revision === 2) && state(r, id) === 'delivered')
    app.report(id, 1, 'shown')
    await sleep(200)
    expect(state(r, id)).toBe('delivered')
    app.send({ type: 'note_state', session_id: 's-other', note_id: id, revision: 2, state: 'shown' })
    await until('closed', () => app.closed() !== null)
    expect(app.closed()?.code).toBe(4003)
    expect(state(r, id)).toBe('delivered')
  })

  it('closes the live route at End: unshown notes expire and new messages are refused', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, TALK)
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    const shown = await note(r, 'shown one')
    const waiting = await note(r, 'still waiting')
    await until('delivered', () => state(r, shown) === 'delivered' && state(r, waiting) === 'delivered')
    app.report(shown, 1, 'shown')
    await until('shown', () => state(r, shown) === 'shown')
    app.send({ type: 'session_closed', session_id: 's-1' })
    await until('ended', () => r.svc.store.getSession('s-1')?.state === 'ended')
    expect([state(r, shown), state(r, waiting)]).toEqual(['shown', 'expired'])
    r.tg.text(ADHVIK, 'too late')
    await r.settle()
    expect(r.tg.sent.at(-1)?.text).toBe(copy.ended('Pitch · Speaking cues'))
    // An ended session can't be reopened.
    const again = await fakeApp(r.svc.port, TALK)
    await until('closed', () => again.closed() !== null)
    expect(again.closed()?.code).toBe(4010)
  })

  it('lets a new Start replace a session the app never closed', async () => {
    const r = await ready()
    const a = await fakeApp(r.svc.port, TALK)
    await until('ready', () => a.got.some(m => m.type === 'relay_ready'))
    const old = await note(r, 'old session')
    a.drop()
    const b = await fakeApp(r.svc.port, { talk_id: 'talk-1', session_id: 's-2' })
    await until('ready', () => b.got.some(m => m.type === 'relay_ready'))
    expect(r.svc.store.getSession('s-1')?.state).toBe('ended')
    expect(state(r, old)).toBe('expired')
    expect(b.notes(old)).toHaveLength(0)
  })

  it('refuses malformed messages', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, { ...TALK, hello: false })
    app.ws.send('{not json')
    await until('closed', () => app.closed() !== null)
    expect(app.got[0]).toMatchObject({ type: 'relay_error', reason: 'not JSON' })
    const early = await fakeApp(r.svc.port, { ...TALK, hello: false })
    early.send({ type: 'note_state', session_id: 's-1', note_id: 'x', revision: 1, state: 'shown' })
    await until('closed', () => early.closed() !== null)
    expect(early.closed()?.code).toBe(4002)
  })
})

describe('T14: "I’m taking over" (/next)', () => {
  it('reaches the glasses now, says so to the teammate, and isn’t a note', async () => {
    const r = await ready()
    // Before the talk: nothing to take over.
    r.tg.text(ADHVIK, '/next')
    await r.settle()
    expect(r.tg.sent.at(-1)!.text).toBe(copy.notStarted('Pitch · Speaking cues'))

    const app = await fakeApp(r.svc.port, TALK)
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    r.tg.text(ADHVIK, '/next')
    await r.settle()
    await until('handoff', () => app.got.some(m => m.type === 'teammate_handoff'))
    const h = app.got.find(m => m.type === 'teammate_handoff')!
    expect(h).toMatchObject({ v: 0, type: 'teammate_handoff', session_id: 's-1', name: 'Adhvik' })
    expect(Date.parse(h.sent_wall as string)).not.toBeNaN()
    expect(r.tg.sent.at(-1)!.text).toBe(copy.handoffSent('Abhi'))
    expect(r.svc.store.listNotes('s-1')).toHaveLength(0) // not a note

    // Again right away: not sent twice.
    r.tg.text(ADHVIK, '/next')
    await r.settle()
    expect(r.tg.sent.at(-1)!.text).toBe(copy.handoffAgain('Abhi'))
    expect(app.got.filter(m => m.type === 'teammate_handoff')).toHaveLength(1)
  })

  it('with the glasses disconnected, the teammate is told it didn’t arrive (never queued for later)', async () => {
    const r = await ready()
    const app = await fakeApp(r.svc.port, TALK)
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    app.close()
    await until('gone', () => r.svc.health().apps === 0)
    r.tg.text(ADHVIK, '/next')
    await r.settle()
    expect(r.tg.sent.at(-1)!.text).toBe(copy.handoffNotSent('Abhi'))
  })
})
