// T5 without the simulator: the app's NotesClient + SessionModel against the
// REAL notes-service (section 2) with a fake Telegram. A teammate's message
// reaches the model, waits for a pause, and what the lens does goes back to
// the service (shown / hidden / spoken). Needs `npm install` in notes-service.
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AdhvikToAbhi, TeammateHandoff, TeammateNote } from '../src/contract/events'
import { handoffCue } from '../src/session/handoff'
import { SessionModel, type Change } from '../src/session/model'
import { noteReport } from '../src/session/note-report'
import { NotesClient } from '../src/transport/notes-client'

const SERVICE = new URL('../../notes-service/', import.meta.url).pathname
const haveService = existsSync(join(SERVICE, 'node_modules/grammy'))
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(what: string, check: () => boolean, ms = 4000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return
    await wait(20)
  }
  throw new Error(`timed out: ${what}`)
}

const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c()
})

const ADHVIK = { id: 501, first_name: 'Adhvik' }

/** The notes-service with a fake Telegram, a talk, Abhi wearing the glasses and Adhvik paired. */
async function world() {
  const { startService } = await import('../../notes-service/src/service.ts')
  const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
  const { createInvite, joinWithInvite } = await import('../../notes-service/src/pairing.ts')
  const tg = await new FakeTelegram('123456:fake-test-token').start()
  const dir = mkdtempSync(join(tmpdir(), 'notes-app-'))
  const svc = await startService(
    { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dir, 'n.db'), port: 0, pollTimeoutS: 1, appToken: 'app-secret', resendMs: 300 },
    { log: () => {} },
  )
  cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }), () => svc.stop())
  svc.store.upsertTalk('talk-demo', 'Pitch · Speaking cues')
  svc.store.upsertPresenter({ presenter_id: 'p-abhi', talk_id: 'talk-demo', name: 'Abhi', wears_glasses: true })
  joinWithInvite(svc.store, createInvite(svc.store, { talk_id: 'talk-demo', recipient_presenter_id: 'p-abhi' }).token, { id: ADHVIK.id, chat_id: ADHVIK.id, first_name: 'Adhvik' })
  const state = (noteId: string) => svc.store.getNote(noteId)?.state
  return { tg, svc, state }
}

/** The app side as main.ts wires it: model + notes client + reports + the copy for Adhvik. */
function app(port: number, token = 'app-secret') {
  const model = new SessionModel({ wearerPresenterId: 'p-abhi' })
  const notes = new NotesClient(`ws://127.0.0.1:${port}/relay`, token, { log: () => {}, reconnect: { initialMs: 50, maxMs: 200 }, closeTimeoutMs: 2000 })
  const forwarded: TeammateNote[] = []
  const apply = (changes: Change[]) => {
    for (const c of changes) {
      const r = noteReport(c, model.state)
      if (r) notes.report(r.note_id, r.revision, r.state)
    }
  }
  notes.onNote(n => {
    const changes = model.receiveNote(n, performance.now())
    apply(changes)
    if (changes.some(c => c.type !== 'ignored')) forwarded.push(n)
  })
  notes.onWithdrawn(w => apply(model.withdrawNote(w.note_id, performance.now())))
  cleanups.push(() => notes.close())
  const adhvik = (m: { type: AdhvikToAbhi['type'] } & Record<string, unknown>) =>
    apply(model.receive({ v: 0, msg_id: `m-${Math.random()}`, session_id: model.state.session_id!, ...m } as AdhvikToAbhi, performance.now()))
  const mate = () => {
    const m = model.view().mate
    return m ? `${m.sender} · ${m.text}` : null
  }
  return { model, notes, forwarded, apply, adhvik, mate }
}

describe.skipIf(!haveService)('notes relay: app ↔ real notes-service (T5)', () => {
  it('a Telegram note waits for the pause, shows beside nothing else, and the service hears shown / hidden / recall / spoken', async () => {
    const w = await world()
    const a = app(w.svc.port)
    a.model.start('s-1')
    a.notes.open('talk-demo', 's-1')
    await until('relay open', () => a.notes.state === 'open')

    const u = w.tg.text(ADHVIK, 'Mention the pilot')
    const id = `tg-${ADHVIK.id}-${u.message.message_id}`
    await until('delivered', () => w.state(id) === 'delivered')
    expect(a.mate()).toBeNull() // held: the presenter is speaking
    expect(a.forwarded.map(n => [n.note_id, n.text])).toEqual([[id, 'Mention the pilot']]) // copy for Adhvik

    a.adhvik({ type: 'pause_start', pause_id: 'pz-1', at_ms: 1000, turn_id: 1 })
    expect(a.mate()).toBe('Adhvik · Mention the pilot')
    await until('shown', () => w.state(id) === 'shown')

    a.apply(a.model.dismiss(performance.now()))
    expect(a.mate()).toBeNull()
    await until('hidden', () => w.state(id) === 'hidden')

    a.apply(a.model.recall(performance.now()))
    expect(a.mate()).toBe('Adhvik · Mention the pilot')
    await until('recalled', () => w.state(id) === 'shown')

    a.adhvik({ type: 'note_spoken', note_id: id, evidence_utterance_id: 'u-1' })
    expect(a.mate()).toBeNull()
    await until('spoken', () => w.state(id) === 'spoken')
    expect(w.svc.store.events(id).map(e => e.state)).toEqual(['received', 'delivered', 'shown', 'hidden', 'shown', 'spoken'])
  })

  it('a correction while showing updates the line in place, and the service records it shown', async () => {
    const w = await world()
    const a = app(w.svc.port)
    a.model.start('s-1')
    a.notes.open('talk-demo', 's-1')
    await until('relay open', () => a.notes.state === 'open')
    a.adhvik({ type: 'pause_start', pause_id: 'pz-1', at_ms: 1000, turn_id: 1 })
    const u = w.tg.text(ADHVIK, 'Mention the pilt')
    const id = `tg-${ADHVIK.id}-${u.message.message_id}`
    await until('shown', () => w.state(id) === 'shown')
    w.tg.edit(ADHVIK, u.message.message_id, 'Mention the pilot')
    await until('corrected on the lens', () => a.mate() === 'Adhvik · Mention the pilot')
    await until('r2 shown', () => w.svc.store.getNote(id)?.revision === 2 && w.state(id) === 'shown')
  })

  it('a withdrawal clears the line, even while it is showing', async () => {
    const w = await world()
    const a = app(w.svc.port)
    a.model.start('s-1')
    a.notes.open('talk-demo', 's-1')
    await until('relay open', () => a.notes.state === 'open')
    a.adhvik({ type: 'pause_start', pause_id: 'pz-1', at_ms: 1000, turn_id: 1 })
    const u = w.tg.text(ADHVIK, 'Mention the pilot')
    const id = `tg-${ADHVIK.id}-${u.message.message_id}`
    await until('shown', () => w.state(id) === 'shown')
    expect(a.mate()).toBe('Adhvik · Mention the pilot')
    w.svc.relay.noteChanged(w.svc.store.setNoteState(id, 'withdrawn', 'telegram')!)
    await until('cleared', () => a.mate() === null)
  })

  it('survives a dropped relay: notes sent meanwhile arrive once, reports made meanwhile catch up', async () => {
    const w = await world()
    const a = app(w.svc.port)
    a.model.start('s-1')
    a.notes.open('talk-demo', 's-1')
    await until('relay open', () => a.notes.state === 'open')
    a.adhvik({ type: 'pause_start', pause_id: 'pz-1', at_ms: 1000, turn_id: 1 })
    const first = w.tg.text(ADHVIK, 'first')
    const id1 = `tg-${ADHVIK.id}-${first.message.message_id}`
    await until('shown', () => w.state(id1) === 'shown')

    w.svc.relay.disconnectAll()
    await until('closed', () => a.notes.state !== 'open')
    a.apply(a.model.dismiss(performance.now())) // reported while down
    const second = w.tg.text(ADHVIK, 'second')
    const id2 = `tg-${ADHVIK.id}-${second.message.message_id}`
    await until('pending', () => w.state(id2) === 'pending')

    await until('back', () => a.notes.state === 'open' && a.notes.reconnects === 1)
    await until('caught up', () => w.state(id1) === 'hidden' && w.state(id2) === 'shown')
    expect(a.mate()).toBe('Adhvik · second')
    expect(a.forwarded.filter(n => n.note_id === id2)).toHaveLength(1)
    expect(a.forwarded.filter(n => n.note_id === id1)).toHaveLength(1) // the resend of the first was a no-op
  })

  it('End closes the route: a note that never showed expires, later messages are refused', async () => {
    const w = await world()
    const a = app(w.svc.port)
    a.model.start('s-1')
    a.notes.open('talk-demo', 's-1')
    await until('relay open', () => a.notes.state === 'open')
    const u = w.tg.text(ADHVIK, 'never shown')
    const id = `tg-${ADHVIK.id}-${u.message.message_id}`
    await until('delivered', () => w.state(id) === 'delivered')
    a.model.end(5000)
    a.notes.close()
    await until('ended', () => w.svc.store.getSession('s-1')?.state === 'ended')
    expect(w.state(id)).toBe('expired')
    expect(a.notes.state).toBe('off')
  })

  it('T14: a teammate’s /next reaches the app, and the lens status line says who is taking over', async () => {
    const w = await world()
    const a = app(w.svc.port)
    const got: TeammateHandoff[] = []
    a.notes.onHandoff(hd => {
      got.push(hd)
      a.apply(a.model.receive(handoffCue(hd, a.model.state, got.length).show, performance.now()))
    })
    a.model.start('s-1')
    a.model.setLink('open') // the session socket, as main.ts reports it
    a.notes.open('talk-demo', 's-1')
    await until('relay open', () => a.notes.state === 'open')
    w.tg.text(ADHVIK, '/next')
    await until('handoff', () => got.length === 1)
    expect(got[0]).toMatchObject({ type: 'teammate_handoff', session_id: 's-1', name: 'Adhvik' })
    expect(a.model.view().status).toBe('Listening') // held: the lens changes only at a pause
    a.adhvik({ type: 'pause_start', pause_id: 'pz-1', at_ms: 1000, turn_id: 1 })
    expect(a.model.view().status).toBe('Adhvik is taking over')
    a.apply(a.model.receive(handoffCue(got[0], a.model.state, 1).clear, performance.now()))
    expect(a.model.view().status).not.toBe('Adhvik is taking over')
  })

  it('stops for good when the service refuses the token', async () => {
    const w = await world()
    const a = app(w.svc.port, 'wrong')
    a.model.start('s-1')
    a.notes.open('talk-demo', 's-1')
    await until('refused', () => a.notes.state === 'refused')
    expect(a.notes.error).toBe('bad app_token')
    await wait(400)
    expect(a.notes.state).toBe('refused')
    expect(w.svc.health().apps).toBe(0)
  })
})
