// T10: the phone's API — auth, CORS, invites → pairing → teammates → removal,
// app tokens and a session's notes.
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy.ts'
import { DEMO_TALK } from '../src/service.ts'
import { fakeApp, running, until, type Running } from './helpers.ts'

const FRIEND = { id: 777, first_name: 'Priya' }
const call = (r: Running, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${r.svc.port}${path}`, {
    method,
    headers: { authorization: `Bearer ${r.svc.ownerToken}`, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

describe('phone API', () => {
  it('needs the owner token, and allows only the app’s origins', async () => {
    const r = await running()
    expect((await fetch(`http://127.0.0.1:${r.svc.port}/talks/talk-demo`)).status).toBe(401)
    expect((await call(r, 'GET', '/talks/talk-demo', undefined, { authorization: 'Bearer nope' })).status).toBe(401)
    const pre = await fetch(`http://127.0.0.1:${r.svc.port}/talks/talk-demo/invites`, { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    expect((await call(r, 'GET', '/talks/talk-demo', undefined, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await call(r, 'GET', '/health')).status).toBe(200) // health stays open
  })

  it('seeds the demo talk until section 3 creates talks, and can create one', async () => {
    const r = await running()
    const demo = (await (await call(r, 'GET', '/talks/talk-demo')).json()) as { title: string; presenters: Array<{ presenter_id: string; wears_glasses: boolean }> }
    expect(demo.title).toBe(DEMO_TALK.title)
    expect(demo.presenters.map(p => [p.presenter_id, p.wears_glasses])).toEqual([
      ['p-abhi', true],
      ['p-adhvik', false],
    ])
    const put = await call(r, 'PUT', '/talks/talk-x', { title: 'Demo day', presenters: [{ presenter_id: 'p-kim', name: 'Kim', wears_glasses: true }] })
    expect(put.status).toBe(200)
    expect((await call(r, 'PUT', '/talks/talk-y', { title: '' })).status).toBe(400)
    expect((await call(r, 'GET', '/talks/nope')).status).toBe(404)
  })

  it('invite → Join in Telegram → listed → removed (and told) → listed as removed', async () => {
    const r = await running()
    const res = await call(r, 'POST', '/talks/talk-demo/invites', { recipient: 'p-abhi', name: 'Priya' })
    expect(res.status).toBe(201)
    const inv = (await res.json()) as { url: string; token: string; expires_at: string }
    expect(inv.url).toBe(`https://t.me/speaking_cues_test_bot?start=${inv.token}`)
    expect(Date.parse(inv.expires_at) - Date.now()).toBeGreaterThan(14 * 60_000)

    r.tg.text(FRIEND, `/start ${inv.token}`)
    await r.settle()
    const card = r.tg.sent.at(-1)!
    expect(card.text).toContain('Speaking cues · pitch')
    expect(card.text).toContain('The presenter sees your name and your notes')
    r.tg.press(FRIEND, card.message_id, `join:${inv.token}`)
    await r.settle()

    const list = (await (await call(r, 'GET', '/talks/talk-demo/teammates')).json()) as Array<Record<string, unknown>>
    expect(list).toEqual([expect.objectContaining({ user: FRIEND.id, name: 'Priya', recipient_presenter_id: 'p-abhi', status: 'active' })])

    expect((await call(r, 'DELETE', `/talks/talk-demo/teammates/${FRIEND.id}`)).status).toBe(204)
    expect(r.tg.sent.at(-1)).toMatchObject({ chat_id: FRIEND.id, text: copy.unpaired('Speaking cues · pitch') })
    expect((await call(r, 'DELETE', `/talks/talk-demo/teammates/${FRIEND.id}`)).status).toBe(404)
    const after = (await (await call(r, 'GET', '/talks/talk-demo/teammates')).json()) as Array<Record<string, unknown>>
    expect(after[0].status).toBe('removed')
  })

  it('refuses a presenter ID that belongs to another talk, and leaves that talk untouched', async () => {
    const r = await running()
    const res = await call(r, 'PUT', '/talks/talk-x', { title: 'Other', presenters: [{ presenter_id: 'p-adhvik', name: 'Adhvik', wears_glasses: true }] })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/p-adhvik already presents in talk-demo/)
    const demo = (await (await call(r, 'GET', '/talks/talk-demo')).json()) as { presenters: Array<{ presenter_id: string; wears_glasses: boolean }> }
    expect(demo.presenters.map(p => [p.presenter_id, p.wears_glasses])).toEqual([
      ['p-abhi', true],
      ['p-adhvik', false],
    ])
    expect((await call(r, 'GET', '/talks/talk-x')).status).toBe(404) // nothing half-made
    // The store never moves a presenter between talks either.
    r.svc.store.upsertPresenter({ presenter_id: 'p-abhi', talk_id: 'talk-other', name: 'X', wears_glasses: false })
    expect(r.svc.store.getPresenter('p-abhi')).toMatchObject({ talk_id: 'talk-demo', name: 'Abhi', wears_glasses: true })
  })

  it('rejects a bad invite request', async () => {
    const r = await running()
    expect((await call(r, 'POST', '/talks/talk-demo/invites', { recipient: 'p-nobody' })).status).toBe(400)
    expect((await call(r, 'POST', '/talks/talk-demo/invites', { recipient: 'p-abhi', minutes: 600 })).status).toBe(400)
    expect((await call(r, 'POST', '/talks/nope/invites', { recipient: 'p-abhi' })).status).toBe(404)
    const raw = await fetch(`http://127.0.0.1:${r.svc.port}/talks/talk-demo/invites`, { method: 'POST', headers: { authorization: `Bearer ${r.svc.ownerToken}` }, body: '[1,2]' })
    expect(raw.status).toBe(400)
  })

  it('hands the glasses app a per-talk token and shows a session’s notes with revisions and the log', async () => {
    const r = await running({ appToken: undefined })
    const inv = (await (await call(r, 'POST', '/talks/talk-demo/invites', { recipient: 'p-abhi' })).json()) as { token: string }
    r.tg.text(FRIEND, `/start ${inv.token}`)
    await r.settle()
    r.tg.press(FRIEND, r.tg.sent.at(-1)!.message_id, `join:${inv.token}`)
    await r.settle()

    const tok = (await (await call(r, 'POST', '/talks/talk-demo/app-token')).json()) as { app_token: string; expires_at: string }
    const app = await fakeApp(r.svc.port, { talk_id: 'talk-demo', session_id: 's-9', app_token: tok.app_token })
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    const u = r.tg.text(FRIEND, 'Mention the pilt')
    await r.settle()
    r.tg.edit(FRIEND, u.message.message_id, 'Mention the pilot')
    await r.settle()
    const id = `tg-${FRIEND.id}-${u.message.message_id}`
    await until('r2 delivered', () => r.svc.store.getNote(id)?.revision === 2 && r.svc.store.getNote(id)?.state === 'delivered')
    app.report(id, 2, 'shown')
    await until('shown', () => r.svc.store.getNote(id)?.state === 'shown')

    const body = (await (await call(r, 'GET', '/sessions/s-9/notes')).json()) as { session: { state: string }; notes: Array<Record<string, unknown>> }
    expect(body.session.state).toBe('live')
    expect(body.notes).toHaveLength(1)
    expect(body.notes[0]).toMatchObject({ note_id: id, sender: 'Priya', revision: 2, text: 'Mention the pilot', state: 'shown' })
    expect((body.notes[0].revisions as Array<{ text: string }>).map(x => x.text)).toEqual(['Mention the pilt', 'Mention the pilot'])
    expect((body.notes[0].log as Array<{ state: string }>).map(x => x.state)).toEqual(['received', 'delivered', 'received', 'delivered', 'shown'])
    expect((await call(r, 'GET', '/sessions/nope/notes')).status).toBe(404)
  })

  it('deletes a talk and everything kept for it, but not while it runs', async () => {
    const r = await running({ appToken: undefined })
    const T = 'talk-del'
    expect((await call(r, 'PUT', `/talks/${T}`, { title: 'To delete', presenters: [{ presenter_id: 'p-del', name: 'Del', wears_glasses: true }] })).status).toBe(200)
    expect((await call(r, 'POST', `/talks/${T}/sources`, { name: 'Notes', format: 'text', units: [{ ref: 'para 1', kind: 'paragraph', text: 'Thirty customers.', readable: true }] })).status).toBe(201)
    const inv = (await (await call(r, 'POST', `/talks/${T}/invites`, { recipient: 'p-del' })).json()) as { token: string }
    r.tg.text(FRIEND, `/start ${inv.token}`)
    await r.settle()
    r.tg.press(FRIEND, r.tg.sent.at(-1)!.message_id, `join:${inv.token}`)
    await r.settle()
    const tok = (await (await call(r, 'POST', `/talks/${T}/app-token`)).json()) as { app_token: string }
    const app = await fakeApp(r.svc.port, { talk_id: T, session_id: 's-del', app_token: tok.app_token })
    await until('ready', () => app.got.some(m => m.type === 'relay_ready'))
    r.tg.text(FRIEND, 'Slow down')
    await r.settle()
    await until('note', () => r.svc.store.listNotes('s-del').length === 1)

    expect((await call(r, 'DELETE', `/talks/${T}`)).status).toBe(409) // running
    app.send({ type: 'session_closed', session_id: 's-del' })
    await until('ended', () => r.svc.store.getSession('s-del')?.state === 'ended')
    expect((await call(r, 'DELETE', `/talks/${T}`)).status).toBe(204)
    expect((await call(r, 'GET', `/talks/${T}`)).status).toBe(404)
    expect((await call(r, 'GET', '/sessions/s-del/notes')).status).toBe(404)
    expect(((await (await call(r, 'GET', '/talks')).json()) as Array<{ talk_id: string }>).map(t => t.talk_id)).toEqual(['talk-demo'])
    expect((await call(r, 'DELETE', `/talks/${T}`)).status).toBe(404)
    // The teammate can join another talk afterwards: their pairing went with it.
    expect(r.svc.store.listNotes('s-del')).toEqual([])
  })
})
