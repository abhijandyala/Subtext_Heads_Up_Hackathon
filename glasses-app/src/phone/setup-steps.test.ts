import { describe, expect, it } from 'vitest'
import type { PrepView, Talk } from './api'
import { setupSteps } from './setup-steps'

const talk = (o: Partial<Talk> = {}): Talk => ({
  talk_id: 'talk-demo', title: 'Pitch', created_at: '', time_limit_s: null, wearer_presenter_id: 'p-a',
  presenters: [{ presenter_id: 'p-a', name: 'Abhi', wears_glasses: true }], sources: 0, ...o,
})
const prep = (o: Partial<PrepView> = {}): PrepView => ({ assistant: 'connected', pending: false, simulated: false, prep: null, conflicts: [], unresolved: 0, corrections: [], ...o })
const next = (s: ReturnType<typeof setupSteps>) => s.find(x => x.state !== 'done' && x.state !== 'optional')

describe('home-screen setup steps (Rokid Step 5: upload deck → what it learned → Start)', () => {
  const point = { section_id: 's', title: 'S', points: [{ point_id: 'p', summary: 'x', details: [], sources: [] }] }
  it('a fresh pitch starts at uploading the deck; team and conflicts are off the main path', () => {
    const s = setupSteps(talk(), prep(), true)
    expect(s.map(x => x.label)).toEqual(['Upload your pitch deck', 'Check what it learned', 'Start your pitch'])
    expect(next(s)?.href).toBe('#/talk/talk-demo/material')
    expect(next(s)?.cta).toBe('Upload your pitch deck ›')
  })
  it('while the deck is being read, the step waits; once points are in, the next step is Start', () => {
    expect(setupSteps(talk({ sources: 1 }), prep({ pending: true }), true)[1]).toMatchObject({ state: 'waiting', detail: 'Reading your deck…' })
    const s = setupSteps(talk({ sources: 1 }), prep({ prep: { sections: [point], unreadable: [] } }), true)
    expect(s[1].detail).toMatch(/^1 point and their numbers/)
    expect(next(s)?.href).toBe('#/talk/talk-demo/start')
  })
  it('facts that disagree show as an optional step that doesn’t block Start', () => {
    const s = setupSteps(talk({ sources: 2 }), prep({ prep: { sections: [point], unreadable: [] }, unresolved: 2 }), true)
    expect(s.map(x => x.label)).toEqual(['Upload your pitch deck', 'Check what it learned', 'Facts that disagree', 'Start your pitch'])
    expect(s[2]).toMatchObject({ state: 'optional', href: '#/talk/talk-demo/conflicts' })
    expect(next(s)?.cta).toBe('Ready: start your pitch ›')
  })
  it('another pitch on the glasses: open it to start', () => {
    expect(setupSteps(talk(), prep(), false).at(-1)?.cta).toBe('Open it to start ›')
  })
})

describe('a new pitch from the phone', async () => {
  const { newTalkBody, newId } = await import('./new-talk')
  it('needs the wearer’s name and a pitch name (the deck’s file name will do); one presenter wears the glasses', () => {
    expect(newTalkBody('', 'Abhi', '')).toBe('Give the pitch a name.')
    expect(newTalkBody('Pitch', ' ', '')).toMatch(/your first name/)
    const named = newTalkBody('', 'Abhi', '3', 'Campus Crate deck')
    if (typeof named === 'string') throw new Error(named)
    expect(named.body).toMatchObject({ title: 'Campus Crate deck', time_limit_s: 180 })
    const typed = newTalkBody('Typed name', 'Abhi', '', 'file')
    if (typeof typed === 'string') throw new Error(typed)
    expect(typed.body.title).toBe('Typed name')
    expect(newTalkBody('Pitch', 'Abhi', '0')).toMatch(/minutes/)
    const made = newTalkBody(' Seed pitch ', 'Abhi', '5')
    if (typeof made === 'string') throw new Error(made)
    expect(made.talkId).toMatch(/^talk-[0-9a-f]{10}$/)
    expect(made.body).toEqual({ title: 'Seed pitch', presenters: [{ presenter_id: made.wearer, name: 'Abhi', wears_glasses: true }], wearer_presenter_id: made.wearer, time_limit_s: 300 })
    expect(newId('p')).not.toBe(newId('p'))
  })
})

describe('after the deck is saved', async () => {
  const { learnedHash } = await import('./new-talk')
  it('goes straight to what it learned, saying what was read', () => {
    expect(learnedHash('talk-1 a', '9 slides: 9 with text')).toBe('#/talk/talk-1%20a/outline?flash=Deck%20read%20(9%20slides%3A%209%20with%20text).')
  })
})

