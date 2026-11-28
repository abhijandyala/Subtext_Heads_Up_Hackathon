import { describe, expect, it } from 'vitest'
import type { PrepView, Talk } from './api'
import { setupSteps } from './setup-steps'

const talk = (o: Partial<Talk> = {}): Talk => ({
  talk_id: 'talk-demo', title: 'Pitch', created_at: '', time_limit_s: null, wearer_presenter_id: 'p-a',
  presenters: [{ presenter_id: 'p-a', name: 'Abhi', wears_glasses: true }], sources: 0, ...o,
})
const prep = (o: Partial<PrepView> = {}): PrepView => ({ assistant: 'connected', pending: false, simulated: false, prep: null, conflicts: [], unresolved: 0, corrections: [], ...o })
const next = (s: ReturnType<typeof setupSteps>) => s.find(x => x.state !== 'done' && x.state !== 'optional')

describe('home-screen setup steps', () => {
  it('a fresh talk starts at adding material', () => {
    const s = setupSteps(talk(), prep(), true)
    expect(s.map(x => x.label)).toEqual(['Add your slides and script', 'Check what AI knows', 'Settle facts that disagree', 'Team and timing', 'Start the talk'])
    expect(next(s)?.href).toBe('#/talk/talk-demo/material')
    // An empty outline (no material yet) settles nothing.
    expect(setupSteps(talk(), prep({ prep: { sections: [], unreadable: [] } }), true)[2]).toMatchObject({ state: 'todo', detail: 'After the outline' })
  })
  it('with material read and a conflict open, the next step is the conflict', () => {
    const p = prep({ prep: { sections: [{ section_id: 's', title: 'S', points: [{ point_id: 'p', summary: 'x', details: [], sources: [] }] }], unreadable: [] }, unresolved: 1 })
    const s = setupSteps(talk({ sources: 2 }), p, true)
    expect(s[0].state).toBe('done')
    expect(s[1].detail).toMatch(/^1 point,/)
    expect(next(s)?.cta).toBe('Settle the conflicts ›')
  })
  it('everything settled: the button starts the talk; another talk can’t start on these glasses', () => {
    const p = prep({ prep: { sections: [], unreadable: [] } })
    expect(next(setupSteps(talk({ sources: 1 }), { ...p, prep: { sections: [{ section_id: 's', title: 'S', points: [{ point_id: 'p', summary: 'x', details: [], sources: [] }] }], unreadable: [] } }, true))?.href).toBe('#/talk/talk-demo/before-start')
    expect(setupSteps(talk(), p, false)[4].href).not.toMatch(/before-start/)
  })
})

describe('a new talk from the phone', async () => {
  const { newTalkBody, newId } = await import('./new-talk')
  it('needs a name and the wearer; makes a talk with that one presenter wearing the glasses', () => {
    expect(newTalkBody('', 'Abhi', '')).toBe('Give the talk a name.')
    expect(newTalkBody('Pitch', ' ', '')).toMatch(/your name/)
    expect(newTalkBody('Pitch', 'Abhi', '0')).toMatch(/minutes/)
    const made = newTalkBody(' Seed pitch ', 'Abhi', '5')
    if (typeof made === 'string') throw new Error(made)
    expect(made.talkId).toMatch(/^talk-[0-9a-f]{10}$/)
    expect(made.body).toEqual({ title: 'Seed pitch', presenters: [{ presenter_id: made.wearer, name: 'Abhi', wears_glasses: true }], wearer_presenter_id: made.wearer, time_limit_s: 300 })
    expect(newId('p')).not.toBe(newId('p'))
  })
})
