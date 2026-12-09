// A pitch's setup on the home screen: each step, done or not, from what the service already knows.
// Rokid Step 5: the main path is upload deck → what it learned → Start. Facts that disagree show up only
// when there are some, as an optional step (cues leave them out until settled; Start says so). Team,
// timing and teammate notes are off the main path, on the pitch's "More" links.
import type { PrepView, Talk } from './api'

export interface SetupStep { label: string; detail: string; href: string; cta: string; state: 'done' | 'todo' | 'waiting' | 'optional' }

/** The setup, in order, from what the service already knows about the pitch. */
export function setupSteps(t: Talk, p: PrepView | null, onGlasses: boolean): SetupStep[] {
  const path = `#/talk/${encodeURIComponent(t.talk_id)}`
  const sources = t.sources ?? 0
  const points = p?.prep?.sections.reduce((n, s) => n + s.points.length, 0) ?? 0
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  const unresolved = points ? (p?.unresolved ?? 0) : 0
  return [
    {
      label: 'Upload your pitch deck',
      detail: sources ? `${plural(sources, 'file')} added` : 'A PDF from Slides, Keynote or Canva, or a PowerPoint',
      href: `${path}/material`,
      cta: 'Upload your pitch deck ›',
      state: sources ? 'done' : 'todo',
    },
    {
      label: 'Check what it learned',
      detail: points ? `${plural(points, 'point')} and their numbers, each linked to its slide` : !sources ? 'After your deck' : p?.pending ? 'Reading your deck…' : p?.assistant === 'off' ? 'No assistant on this laptop' : 'Waiting for the assistant',
      href: `${path}/outline`,
      cta: 'See what it learned ›',
      state: points ? 'done' : sources ? 'waiting' : 'todo',
    },
    ...(unresolved
      ? [
          {
            label: 'Facts that disagree',
            detail: `${plural(unresolved, 'fact')} your files disagree on, left out of cues until you pick`,
            href: `${path}/conflicts`,
            cta: 'Pick the right ones ›',
            state: 'optional' as const,
          },
        ]
      : []),
    {
      label: 'Start your pitch',
      detail: onGlasses ? 'Pause about a second and a cue appears.' : 'The glasses run another pitch: switch them to this one first',
      href: `${path}/start`,
      cta: onGlasses ? 'Ready: start your pitch ›' : 'Open it to start ›',
      state: 'todo',
    },
  ]
}
