// The talk's setup on the home screen: each step, done or not, from what the service already knows.
import type { PrepView, Talk } from './api'

export interface SetupStep { label: string; detail: string; href: string; cta: string; state: 'done' | 'todo' | 'waiting' | 'optional' }

/** The setup, in order, from what the service already knows about the talk. */
export function setupSteps(t: Talk, p: PrepView | null, onGlasses: boolean): SetupStep[] {
  const path = `#/talk/${encodeURIComponent(t.talk_id)}`
  const sources = t.sources ?? 0
  const points = p?.prep?.sections.reduce((n, s) => n + s.points.length, 0) ?? 0
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  const wearer = t.presenters.find(x => x.presenter_id === t.wearer_presenter_id)
  return [
    {
      label: 'Add your slides and script',
      detail: sources ? `${plural(sources, 'source')} added` : 'Upload a deck, Word file or text, or paste your script',
      href: `${path}/material`,
      cta: 'Add your material ›',
      state: sources ? 'done' : 'todo',
    },
    {
      label: 'Check what AI knows',
      detail: points ? `${plural(points, 'point')}, each linked to its slide or paragraph` : !sources ? 'After your material' : p?.pending ? 'Reading your material…' : p?.assistant === 'off' ? 'No assistant on this laptop' : 'Waiting for the assistant',
      href: `${path}/outline`,
      cta: 'Check what AI knows ›',
      state: points ? 'done' : sources ? 'waiting' : 'todo',
    },
    {
      label: 'Settle facts that disagree',
      detail: !p?.prep || !points ? 'After the outline' : p.unresolved ? `${plural(p.unresolved, 'conflict')} to settle` : p.conflicts.length ? 'All settled' : 'Nothing disagrees',
      href: `${path}/conflicts`,
      cta: 'Settle the conflicts ›',
      state: !p?.prep || !points ? 'todo' : p.unresolved ? 'todo' : 'done',
    },
    {
      label: 'Team and timing',
      detail: [wearer ? `${wearer.name} wears the glasses` : 'Who wears the glasses?', t.time_limit_s ? `${Math.round(t.time_limit_s / 60)} min` : 'no time limit', plural(t.presenters.length, 'presenter')].join(' · '),
      href: `${path}/team`,
      cta: 'Set up the team ›',
      state: wearer ? 'optional' : 'todo',
    },
    {
      label: 'Start the talk',
      detail: onGlasses ? 'Uses what’s ready. Anything unsettled is left out.' : 'The glasses run another talk: switch them to this one first',
      href: onGlasses ? `${path}/before-start` : `${path}/outline`,
      cta: onGlasses ? 'Ready: start the talk ›' : 'Open it to start ›',
      state: 'todo',
    },
  ]
}
