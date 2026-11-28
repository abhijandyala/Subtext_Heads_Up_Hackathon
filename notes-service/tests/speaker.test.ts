// Section 4: prep conflicts in the speaker's Telegram (Q0–Q4), on the fake Telegram.
// The phone and the bot share one versioned record; a stale press is refused.
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import { running, until, type Running } from './helpers.ts'

type Msg = Record<string, unknown> & { type: string; msg_id: string }
const servers: WebSocketServer[] = []
afterEach(async () => {
  for (const s of servers.splice(0)) await new Promise(r => (s.clients.forEach(c => c.terminate()), s.close(r)))
})

/** The assistant's prep endpoint: records what it gets and can reply. */
async function fakePrep() {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  servers.push(wss)
  await new Promise(r => wss.once('listening', r))
  const got: Msg[] = []
  let sock: WebSocket | null = null
  wss.on('connection', ws => {
    sock = ws
    ws.on('message', d => got.push(JSON.parse(d.toString()) as Msg))
  })
  let n = 0
  return {
    url: `ws://127.0.0.1:${(wss.address() as { port: number }).port}/prep`,
    got,
    connected: () => sock?.readyState === 1,
    send: (body: Record<string, unknown>) => sock!.send(JSON.stringify({ v: 0, msg_id: `asst-${++n}`, ...body })),
  }
}

const SPEAKER = { id: 701, first_name: 'Abhi' }
const MATE = { id: 702, first_name: 'Adhvik' }
const STRANGER = { id: 703, first_name: 'Eve' }
const CONFLICT = 'cf-paying'
const OPTIONS = [
  { value: '13', source: { source_id: 'deck', revision: 1, ref: 'slide 3', excerpt: '13 paying customers this month' } },
  { value: '30', source: { source_id: 'script', revision: 1, ref: 'para 6', excerpt: 'Today we have 30 paying customers this month.' } },
]

async function call(r: Running, method: string, path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${r.svc.port}${path}`, {
    method,
    headers: { authorization: `Bearer ${r.svc.ownerToken}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, json: res.status === 204 ? null : ((await res.json()) as Record<string, any>) }
}

async function setup() {
  const prep = await fakePrep()
  const r = await running({ prepUrl: prep.url, seedDemo: false })
  await until('prep link', () => prep.connected() && r.svc.prep.state === 'connected')
  await call(r, 'PUT', '/talks/talk-1', {
    title: 'Pitch',
    presenters: [
      { presenter_id: 'p1', name: 'Abhi', wears_glasses: true },
      { presenter_id: 'p2', name: 'Adhvik' },
    ],
    wearer_presenter_id: 'p1',
  })
  await call(r, 'POST', '/talks/talk-1/sources', { source_id: 'deck', name: 'Deck', format: 'pdf', units: [{ ref: 'slide 3', kind: 'slide', text: '13 paying customers this month', readable: true }] })
  await call(r, 'POST', '/talks/talk-1/sources', { source_id: 'script', name: 'Script', format: 'text', units: [{ ref: 'para 6', kind: 'paragraph', text: 'Today we have 30 paying customers this month.', readable: true }] })
  const basis = [
    { source_id: 'deck', revision: 1 },
    { source_id: 'script', revision: 1 },
  ]
  const conflicts = (list = [{ conflict_id: CONFLICT, subject: 'Paying customers this month', options: OPTIONS }]) => prep.send({ type: 'conflicts', talk_id: 'talk-1', basis, conflicts: list })
  const result = (applied: string[] = []) => prep.send({ type: 'prep_result', talk_id: 'talk-1', basis, sections: [], unreadable: [], applied_corrections: applied })

  const settle = async () => {
    await r.settle()
    await r.svc.speaker.idle()
  }
  /** Link SPEAKER through the phone's speaker link. */
  const link = async (who = SPEAKER) => {
    const inv = await call(r, 'POST', '/talks/talk-1/speaker-invite')
    const token = new URL(inv.json!.url).searchParams.get('start')!
    r.tg.text(who, `/start ${token}`)
    await settle()
    const card = [...r.tg.sent].reverse().find(m => m.chat_id === who.id && r.tg.buttons(who.id, m.message_id).some(b => b.startsWith('sl:')))!
    r.tg.press(who, card.message_id, `sl:${token}`)
    await settle()
    return { token, card }
  }
  const cards = (who = SPEAKER) => r.tg.sent.filter(m => m.chat_id === who.id && m.text.startsWith('⚖️'))
  const card = (who = SPEAKER) => cards(who).at(-1)!
  const now = (who = SPEAKER) => ({ text: r.tg.textOf(who.id, card(who).message_id) ?? '', buttons: r.tg.buttons(who.id, card(who).message_id) })
  const press = async (startsWith: string, who = SPEAKER) => {
    const data = now(who).buttons.find(b => b.split(':')[3].startsWith(startsWith))
    if (!data) throw new Error(`no ${startsWith} button on the card: ${now(who).buttons.join(', ')}`)
    r.tg.press(who, card(who).message_id, data)
    await settle()
    await new Promise(res => setTimeout(res, 200)) // the coalesced card edit
    return data
  }
  const answers = () => r.tg.callsTo('answerCallbackQuery').map(c => c.payload.text as string | undefined)
  const decisions = () => r.svc.store.corrections('talk-1')
  return { r, prep, conflicts, result, settle, link, cards, card, now, press, answers, decisions }
}

describe('Q0 link the speaker’s Telegram', () => {
  it('a single-use link from the phone links the speaker; the phone shows it and can unlink', async () => {
    const t = await setup()
    expect((await call(t.r, 'GET', '/talks/talk-1/speaker')).json).toEqual({ linked: false })
    const inv = await call(t.r, 'POST', '/talks/talk-1/speaker-invite')
    expect(inv.status).toBe(201)
    expect(inv.json!.url).toMatch(/^https:\/\/t\.me\/\w+\?start=spk_[A-Za-z0-9_-]{22}$/)
    const token = new URL(inv.json!.url).searchParams.get('start')!
    t.r.tg.text(SPEAKER, `/start ${token}`)
    await t.settle()
    const linkCard = t.r.tg.sent.at(-1)!
    expect(linkCard.text).toContain('speaker of “Pitch”')
    expect(t.r.tg.buttons(SPEAKER.id, linkCard.message_id)).toEqual([`sl:${token}`, `sn:${token}`])
    t.r.tg.press(SPEAKER, linkCard.message_id, `sl:${token}`)
    await t.settle()
    expect(t.r.tg.textOf(SPEAKER.id, linkCard.message_id)).toMatch(/^Linked\. You’re the speaker of “Pitch”/)
    expect((await call(t.r, 'GET', '/talks/talk-1/speaker')).json).toMatchObject({ linked: true, name: 'Abhi', presenter_id: 'p1' })

    // The same link again does nothing.
    t.r.tg.text(STRANGER, `/start ${token}`)
    await t.settle()
    expect(t.r.tg.sent.at(-1)!.text).toMatch(/already been used/)

    expect((await call(t.r, 'DELETE', '/talks/talk-1/speaker')).status).toBe(204)
    expect((await call(t.r, 'GET', '/talks/talk-1/speaker')).json).toEqual({ linked: false })
    await until('told', () => t.r.tg.sent.some(m => m.chat_id === SPEAKER.id && m.text.includes('The phone unlinked you')))
  })

  it('/stop unlinks from Telegram; a newer link replaces an older unused one', async () => {
    const t = await setup()
    const first = await call(t.r, 'POST', '/talks/talk-1/speaker-invite')
    await t.link()
    t.r.tg.text(SPEAKER, `/start ${new URL(first.json!.url).searchParams.get('start')}`)
    await t.settle()
    expect(t.r.tg.sent.at(-1)!.text).toMatch(/replaced by a newer one/)
    t.r.tg.text(SPEAKER, '/stop')
    await t.settle()
    expect(t.r.tg.sent.at(-1)!.text).toMatch(/^Unlinked/)
    expect((await call(t.r, 'GET', '/talks/talk-1/speaker')).json).toEqual({ linked: false })
  })
})

describe('Q1 conflict cards arrive', () => {
  it('one card per unresolved conflict with both excerpts, sent once; it closes when the sources agree', async () => {
    const t = await setup()
    await t.link()
    t.conflicts()
    await until('card', () => t.cards().length === 1)
    await t.settle()
    const c = t.now()
    expect(c.text).toContain('Paying customers this month')
    expect(c.text).toContain('13 · Deck · slide 3: “13 paying customers this month”')
    expect(c.text).toContain('30 · Script · para 6: “Today we have 30 paying customers this month.”')
    expect(c.buttons.map(b => b.split(':')[3])).toEqual(['o0', 'o1', 'v', 'x'])
    expect(c.buttons.every(b => Buffer.byteLength(b) <= 64)).toBe(true)

    // The same result again, or a reconnect's replay: still one card.
    t.conflicts()
    await t.settle()
    await new Promise(res => setTimeout(res, 300))
    expect(t.cards()).toHaveLength(1)

    // /conflicts lists it and sends a fresh card; the old one says it moved.
    const old = t.card()
    t.r.tg.text(SPEAKER, '/conflicts')
    await t.settle()
    await until('fresh card', () => t.cards().length === 2)
    expect(t.r.tg.sent.some(m => m.text === '“Pitch”: 1 fact to decide. Cards below.')).toBe(true)
    await until('old moved', () => (t.r.tg.textOf(SPEAKER.id, old.message_id) ?? '').startsWith('Moved'))

    // The material changes and the sources agree: the card says so, with no buttons.
    t.conflicts([])
    await until('closed', () => (t.r.tg.textOf(SPEAKER.id, t.card().message_id) ?? '').includes('Your sources agree now'))
    expect(t.now().buttons).toEqual([])
  })

  it('no card before a speaker is linked; linking sends the open ones', async () => {
    const t = await setup()
    t.conflicts()
    await new Promise(res => setTimeout(res, 300))
    expect(t.cards()).toHaveLength(0)
    await t.link()
    await until('card', () => t.cards().length === 1)
  })
})

describe('Q2 decide in Telegram, with a read-back', () => {
  it('each of the four decisions is saved from Telegram, by the speaker, and the phone shows it', async () => {
    const t = await setup()
    await t.link()
    t.conflicts()
    await until('card', () => t.cards().length === 1)
    await t.settle()

    // Use 30 → read-back → Confirm.
    await t.press('o1')
    expect(t.now().text).toContain('Use 30 for “paying customers this month” in this talk? (from Script · para 6)')
    expect(t.now().buttons.map(b => b.split(':')[3])).toEqual(['k', 'b'])
    expect(t.decisions()).toHaveLength(0) // nothing saved until Confirm
    await t.press('k')
    expect(t.answers()).toContain('Saved.')
    expect(t.decisions()).toMatchObject([{ resolution: 'use_option', option_index: 1, via: 'telegram', author_presenter_id: 'p1', version: 1 }])
    const view = (await call(t.r, 'GET', '/talks/talk-1/prep')).json!
    expect(view.conflicts[0].decision).toMatchObject({ via: 'telegram', resolution: 'use_option', option_index: 1 })
    await until('card shows decision', () => t.now().text.includes('✅ Using 30 (Script · para 6), decided in Telegram.'))
    expect(t.prep.got.filter(m => m.type === 'correction_confirmed').at(-1)).toMatchObject({ conflict_id: CONFLICT, resolution: 'use_option', option_index: 1, author: { presenter_id: 'p1', via: 'telegram' } })

    // Change → Use 13 → Back: nothing saved.
    await t.press('c')
    await t.press('o0')
    await t.press('b')
    expect(t.decisions()).toHaveLength(1)

    expect(t.now().buttons.map(b => b.split(':')[3])).toEqual(['c']) // Back returns to the decision

    // Other value: a force-reply prompt; the reply is read back, then Confirm.
    await t.press('c')
    await t.press('v')
    const prompt = t.r.tg.sent.at(-1)!
    expect(prompt.text).toBe('What’s right for “paying customers this month”? Reply to this message with the value.')
    expect(prompt.payload.reply_markup).toMatchObject({ force_reply: true })
    t.r.tg.text(SPEAKER, '31', { replyTo: prompt.message_id })
    await t.settle()
    await until('read-back', () => t.now().text.includes('Use 31 for “paying customers this month” in this talk? (your value)'))
    await t.press('k')
    expect(t.decisions().at(-1)).toMatchObject({ resolution: 'custom_value', value: '31', version: 2, via: 'telegram' })

    // Don't use → read-back → Confirm.
    await t.press('c')
    await t.press('x')
    expect(t.now().text).toContain('Don’t use “paying customers this month” at all in this talk?')
    await t.press('k')
    expect(t.decisions().at(-1)).toMatchObject({ resolution: 'exclude', version: 3 })
    await until('card', () => t.now().text.includes('✅ Not used in this talk, decided in Telegram.') && !t.now().text.includes('Using not used'))
  })
})

describe('Q3 one record: sync, stale refusal, "takes effect"', () => {
  it('PRD p.8: the phone decides while the card is open → the Telegram tap is refused → the card shows the phone’s decision', async () => {
    const t = await setup()
    await t.link()
    t.conflicts()
    await until('card', () => t.cards().length === 1)
    await t.settle()
    await t.press('o0') // the speaker is about to confirm 13 in Telegram…
    const stale = t.now().buttons.find(b => b.endsWith(':k'))!

    // …but decides 30 on the phone first.
    const phone = await call(t.r, 'POST', '/talks/talk-1/corrections', { conflict_id: CONFLICT, resolution: 'use_option', option_index: 1, version: 0 })
    expect(phone.status).toBe(201)
    await until('card follows the phone', () => t.now().text.includes('✅ Using 30 (Script · para 6), decided on your phone.'))

    // The old Confirm (from the read-back the card showed) is refused; nothing is overwritten.
    t.r.tg.press(SPEAKER, t.card().message_id, stale)
    await t.settle()
    expect(t.answers().at(-1)).toBe('This changed on your phone a moment ago.')
    expect(t.decisions()).toHaveLength(1)
    expect(t.decisions()[0]).toMatchObject({ via: 'phone', option_index: 1 })
    await until('notice', () => t.now().text.includes('⚠️ This changed on your phone a moment ago. The latest is shown.'))
    expect(t.now().buttons.map(b => b.split(':')[3])).toEqual(['c'])

    // And the other direction: a phone screen that saw version 0 is refused after a Telegram decision.
    await t.press('c')
    await t.press('o0')
    await t.press('k')
    const late = await call(t.r, 'POST', '/talks/talk-1/corrections', { conflict_id: CONFLICT, resolution: 'exclude', version: 1 })
    expect(late.status).toBe(409)
    expect(late.json!.latest).toMatchObject({ via: 'telegram', option_index: 0 })
  })

  it('the card shows the status as it moves: Sent, then In use once the assistant uses it', async () => {
    const t = await setup()
    await t.link()
    t.conflicts()
    await until('card', () => t.cards().length === 1)
    await t.settle()
    await t.press('o1')
    await t.press('k')
    await until('sent', () => t.now().text.includes('Sent · waiting for the assistant to use it'))
    const id = t.decisions()[0].correction_id
    t.result([id])
    await until('in use', () => t.now().text.includes('In use · live prompts use it'))
  })

  it('a double-pressed Confirm saves once', async () => {
    const t = await setup()
    await t.link()
    t.conflicts()
    await until('card', () => t.cards().length === 1)
    await t.settle()
    await t.press('o1')
    const confirm = t.now().buttons.find(b => b.endsWith(':k'))!
    t.r.tg.press(SPEAKER, t.card().message_id, confirm)
    t.r.tg.press(SPEAKER, t.card().message_id, confirm)
    await t.settle()
    expect(t.decisions()).toHaveLength(1)
    expect(t.answers().slice(-2)).toEqual(['Saved.', 'Saved.'])
  })
})

describe('Q4 who may change facts', () => {
  it('a teammate, an unlinked account and a speaker after /stop are all refused; nothing is saved', async () => {
    const t = await setup()
    // Adhvik is a paired teammate of this talk.
    const inv = await call(t.r, 'POST', '/talks/talk-1/invites', { recipient: 'p1' })
    t.r.tg.text(MATE, `/start ${inv.json!.token}`)
    await t.settle()
    t.r.tg.press(MATE, t.r.tg.sent.at(-1)!.message_id, `join:${inv.json!.token}`)
    await t.settle()
    expect(t.r.svc.store.activePairing(MATE.id)?.talk_id).toBe('talk-1')

    await t.link()
    t.conflicts()
    await until('card', () => t.cards().length === 1)
    await t.settle()
    const h = t.now().buttons[0].split(':')[1]
    for (const who of [MATE, STRANGER]) {
      for (const data of [`cf:${h}:0:o1`, `cf:${h}:0:k`, `cf:${h}:0:x`]) t.r.tg.forge(who, data)
      await t.settle()
    }
    expect(t.answers().filter(a => a === 'Only the speaker can change facts.')).toHaveLength(6)
    expect(t.decisions()).toHaveLength(0)
    expect(t.r.logs.some(l => /user 702 pressed a conflict button for talk-1 but isn't its speaker: refused/.test(l))).toBe(true)

    // A teammate's message is a note, never a fact, even if it looks like one.
    t.r.tg.text(MATE, '31')
    await t.settle()
    expect(t.decisions()).toHaveLength(0)

    // After /stop, the speaker's own old card no longer works.
    t.r.tg.text(SPEAKER, '/stop')
    await t.settle()
    await until('card closed', () => t.now().text.includes('no longer the speaker'))
    t.r.tg.forge(SPEAKER, `cf:${h}:0:o1`)
    await t.settle()
    expect(t.answers().at(-1)).toBe('This card is out of date. Send /conflicts for the current ones.')
    expect(t.decisions()).toHaveLength(0)

    // Logs carry IDs and lengths, never values or excerpts.
    expect(t.r.logs.join('\n')).not.toMatch(/paying customers|Today we have/)
  })
})
