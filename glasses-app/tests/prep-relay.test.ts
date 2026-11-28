// Section 3 P1 end to end, without the simulator: the REAL notes-service relays
// the speaker's prep to the fake gateway's /prep (the simulated stand-in for
// Adhvik), and the phone API shows what came back. Every message the service
// sends is checked against the contract by the fake gateway's validator.
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startGateway } from '../tools/fake-gateway/server'

const SERVICE = new URL('../../notes-service/', import.meta.url).pathname
const haveService = existsSync(join(SERVICE, 'node_modules/grammy'))
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(what: string, check: () => Promise<boolean> | boolean, ms = 5000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await wait(30)
  }
  throw new Error(`timed out: ${what}`)
}
const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c()
})

const DECK = [
  { ref: 'slide 1', kind: 'slide', text: 'Speaking cues for Even G2', readable: true },
  { ref: 'slide 3', kind: 'slide', text: 'Traction. 13 paying customers this month.', readable: true },
  { ref: 'slide 4', kind: 'slide', text: 'First customer within 48 hours at $30 per month.', readable: true },
  { ref: 'slide 5', kind: 'slide', text: '', readable: false },
]
const SCRIPT = [
  { ref: 'para 1', kind: 'paragraph', text: 'We help speakers keep their place when a question changes the order.', readable: true },
  { ref: 'para 6', kind: 'paragraph', text: 'Today we have 30 paying customers this month.', readable: true },
]

async function world() {
  const gwLog: string[] = []
  const gw = await startGateway({ port: 0, log: l => gwLog.push(l) })
  cleanups.push(() => gw.close())
  const { startService } = await import('../../notes-service/src/service.ts')
  const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
  const tg = await new FakeTelegram('123456:fake-test-token').start()
  const dir = mkdtempSync(join(tmpdir(), 'prep-'))
  const svc = await startService(
    { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dir, 'n.db'), port: 0, pollTimeoutS: 1, prepUrl: `ws://127.0.0.1:${gw.port}/prep`, seedDemo: false },
    { log: () => {} },
  )
  cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }), () => svc.stop())
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${svc.port}${path}`, {
      method,
      headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return (res.status === 204 ? null : await res.json()) as any
  }
  await until('prep link', () => svc.prep.state === 'connected')
  await call('PUT', '/talks/talk-1', { title: 'Pitch', presenters: [{ presenter_id: 'p1', name: 'Abhi', wears_glasses: true }] })
  return { gw, gwLog, svc, call }
}

describe.skipIf(!haveService)('P1 prep relay: real notes-service ↔ fake gateway /prep (simulated)', () => {
  it('material in → outline, unreadable slide and the 13 vs 30 conflict out, all labelled simulated', async () => {
    const { gwLog, call } = await world()
    await call('POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Pitch deck.pdf', format: 'pdf', units: DECK })
    await call('POST', '/talks/talk-1/sources', { source_id: 'script', name: 'Script', format: 'text', units: SCRIPT })
    await until('conflict', async () => (await call('GET', '/talks/talk-1/prep')).conflicts.length === 1)
    const view = await call('GET', '/talks/talk-1/prep')
    expect(view).toMatchObject({ assistant: 'connected', pending: false, simulated: true, unresolved: 1 })
    expect(view.conflicts[0]).toMatchObject({
      conflict_id: 'k-paying-customers-this-month',
      subject: 'Paying customers this month',
      options: [
        { value: '13', source: { source_id: 'deck', ref: 'slide 3' } },
        { value: '30', source: { source_id: 'script', ref: 'para 6' } },
      ],
    })
    expect(view.prep.unreadable).toEqual([{ source_id: 'deck', revision: 1, ref: 'slide 5' }])
    const slide4 = view.prep.sections.find((s: { section_id: string }) => s.section_id === 'sec-deck-slide-4')
    expect(slide4.points[0]).toMatchObject({ details: ['48 hours at $30', '$30 per month.'], sources: [{ source_id: 'deck', ref: 'slide 4' }] })
    // Every message the service sent passed the contract validator.
    expect(gwLog.filter(l => l.includes('INVALID'))).toEqual([])
    expect(gwLog.some(l => l.includes('prep ← talk_upsert'))).toBe(true)
  })

  it('a decision on the phone reaches the assistant and shows "in use"; the outline follows it', async () => {
    const { call } = await world()
    await call('POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: DECK })
    await call('POST', '/talks/talk-1/sources', { source_id: 'script', name: 'Script', format: 'text', units: SCRIPT })
    await until('conflict', async () => (await call('GET', '/talks/talk-1/prep')).conflicts.length === 1)
    const c = await call('POST', '/talks/talk-1/corrections', { conflict_id: 'k-paying-customers-this-month', resolution: 'use_option', option_index: 1, version: 0 })
    expect(c.status).toBe('sent')
    await until('in use', async () => (await call('GET', '/talks/talk-1/prep')).corrections[0]?.status === 'in_use')
    const view = await call('GET', '/talks/talk-1/prep')
    expect(view.unresolved).toBe(0)
    const slide3 = view.prep.sections.find((s: { section_id: string }) => s.section_id === 'sec-deck-slide-3')
    expect(slide3.points[0].summary).toContain('30 paying customers')

    // Excluding a point removes it from the next outline.
    const pid = slide3.points[0].point_id
    await call('POST', '/talks/talk-1/corrections', { point_id: pid, resolution: 'exclude', version: 0 })
    await until('excluded', async () => !(await call('GET', '/talks/talk-1/prep')).prep.sections.some((s: { points: Array<{ point_id: string }> }) => s.points.some(p => p.point_id === pid)))
  })

  it('replacing the script with one that agrees removes the conflict; removing the deck removes its sections', async () => {
    const { call } = await world()
    await call('POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: DECK })
    await call('POST', '/talks/talk-1/sources', { source_id: 'script', name: 'Script', format: 'text', units: SCRIPT })
    await until('conflict', async () => (await call('GET', '/talks/talk-1/prep')).conflicts.length === 1)
    await call('POST', '/talks/talk-1/sources', { source_id: 'script', format: 'text', units: [{ ...SCRIPT[1], text: 'Today we have 13 paying customers this month.' }] })
    await until('no conflict, new basis', async () => {
      const v = await call('GET', '/talks/talk-1/prep')
      return !v.pending && v.conflicts.length === 0
    })
    await call('DELETE', '/talks/talk-1/sources/deck')
    await until('deck gone', async () => {
      const v = await call('GET', '/talks/talk-1/prep')
      return !v.pending && v.prep.sections.every((s: { section_id: string }) => !s.section_id.startsWith('sec-deck'))
    })
  })

  it('two services on one gateway with the same talk id never see each other’s material', async () => {
    const a = await world()
    const { startService } = await import('../../notes-service/src/service.ts')
    const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
    const tg = await new FakeTelegram('123456:fake-test-token').start()
    const dir = mkdtempSync(join(tmpdir(), 'prep-b-'))
    const b = await startService(
      { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dir, 'n.db'), port: 0, pollTimeoutS: 1, prepUrl: `ws://127.0.0.1:${a.gw.port}/prep`, seedDemo: false },
      { log: () => {} },
    )
    cleanups.push(() => tg.stop(), () => rmSync(dir, { recursive: true, force: true }), () => b.stop())
    const callB = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`http://127.0.0.1:${b.port}${path}`, { method, headers: { authorization: `Bearer ${b.ownerToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
      return (res.status === 204 ? null : await res.json()) as any
    }
    await until('b linked', () => b.prep.state === 'connected')
    await callB('PUT', '/talks/talk-1', { title: 'Pitch', presenters: [{ presenter_id: 'p1', name: 'Abhi', wears_glasses: true }] })
    await a.call('POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: DECK })
    await callB('POST', '/talks/talk-1/sources', { source_id: 'script', name: 'Script', format: 'text', units: SCRIPT })
    await until('both have results', async () => !(await a.call('GET', '/talks/talk-1/prep')).pending && !(await callB('GET', '/talks/talk-1/prep')).pending)
    expect((await a.call('GET', '/talks/talk-1/prep')).conflicts).toEqual([]) // only the deck: nothing disagrees
    expect((await callB('GET', '/talks/talk-1/prep')).prep.sections.every((s: { section_id: string }) => s.section_id.startsWith('sec-script'))).toBe(true)
  })
})
