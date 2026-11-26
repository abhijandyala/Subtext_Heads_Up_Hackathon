// G19 readability test: the frames shown to people for ~1 s each, and what
// they must be able to repeat. Rendered through the real lens path in the
// simulator (npm run lens:shots -- g19 glance) and used by /readability/.
import { EMPTY_VIEW, type LensView } from './view'

export interface GlanceFrame {
  id: string
  /** Why this frame is in the test. */
  why: string
  view: LensView
  /** What the reader should say back, for the operator. */
  answer: string
  /** Every token must appear in what the reader repeats (case-insensitive). */
  mustSay: string[]
  /** Teammate name the reader must repeat, or null if there is no teammate line. */
  teammate: string | null
}

export const GLANCE_FRAMES: GlanceFrame[] = [
  {
    id: 'prd-example',
    why: 'The PRD example: one fact plus an attributed teammate line.',
    view: { ...EMPTY_VIEW, label: 'DECK · SLIDE 4', cue: 'First customer · 48 hours', mate: { sender: 'Adhvik', text: 'Mention the pilot' }, status: 'Listening', focus: 'cue' },
    answer: 'First customer in 48 hours; Adhvik: mention the pilot',
    mustSay: ['48', 'hour'],
    teammate: 'Adhvik',
  },
  {
    id: 'worst-case',
    why: 'PRD p.11 worst case: longest label, a currency amount, a long teammate note and a timing line.',
    view: {
      ...EMPTY_VIEW,
      label: 'SPEAKER NOTES · SLIDE 12',
      cue: 'Recurring revenue · $30/month',
      mate: { sender: 'Adhvik', text: 'Mention the Riverside Clinic pilot before you get to pricing' },
      status: '20 s left · move to ask',
      focus: 'cue',
    },
    answer: 'Recurring revenue, $30 a month; Adhvik',
    mustSay: ['30', 'month'],
    teammate: 'Adhvik',
  },
  {
    id: 'negation',
    why: 'A negation must survive a glance ("did not").',
    view: { ...EMPTY_VIEW, label: 'DECK · SLIDE 7', cue: 'Pilot did not renew · 2 clinics', mate: { sender: 'Priya', text: 'Skip pricing, go to the ask' }, status: 'Listening', focus: 'cue' },
    answer: 'The pilot did NOT renew, 2 clinics; Priya',
    mustSay: ['not', 'renew'],
    teammate: 'Priya',
  },
  {
    id: 'qualifier',
    why: 'A limit word in front of a number ("up to").',
    view: { ...EMPTY_VIEW, label: 'ANSWER · SLIDE 5', cue: 'Up to 30 paying customers', status: 'Listening', focus: 'cue' },
    answer: 'Up to 30 paying customers',
    mustSay: ['up to', '30'],
    teammate: null,
  },
  {
    id: 'timing',
    why: 'The main line next to a timing warning: the reader should report the fact, not the timer.',
    view: { ...EMPTY_VIEW, label: 'NEXT · SLIDE 6', cue: 'The ask · two introductions', status: '20 s left · move to ask', focus: 'cue' },
    answer: 'The ask: two introductions',
    mustSay: ['two', 'introduction'],
    teammate: null,
  },
  {
    id: 'note-only',
    why: 'A pause with no AI cue: only the teammate line (PRD p.16).',
    view: { ...EMPTY_VIEW, mate: { sender: 'Sam', text: "Slow down, you're rushing" }, status: 'Listening', focus: 'mate' },
    answer: "Sam: slow down, you're rushing",
    mustSay: ['slow'],
    teammate: 'Sam',
  },
  {
    id: 'too-long',
    why: 'Over-long inputs after fitting: the shortened line must still carry the number.',
    view: {
      ...EMPTY_VIEW,
      label: 'SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY',
      cue: 'Paying customers this month · 13, up from 4 in the previous quarter after the pilot',
      mate: { sender: 'Alexandria-Catherine', text: 'Please remember to thank the organisers and the two judges from the morning panel' },
      status: '20 s left · move to the ask and the two introductions',
      focus: 'cue',
    },
    answer: '13 paying customers this month; Alexandria',
    mustSay: ['13'],
    teammate: 'Alexandria',
  },
  {
    id: 'no-figure',
    why: 'An honest "no figure" answer must not read as a number.',
    view: { ...EMPTY_VIEW, label: 'ANSWER', cue: 'Margin · no figure in materials', status: 'Listening', focus: 'cue' },
    answer: 'No margin figure in the materials',
    mustSay: ['no', 'figure'],
    teammate: null,
  },
]

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()

/** Auto-score one answer. The operator can override it on the page. */
export function scoreGlance(frame: GlanceFrame, said: string, saidTeammate: string): { fact: boolean; teammate: boolean | null } {
  const s = norm(said)
  const fact = frame.mustSay.every(t => s.includes(norm(t)))
  const teammate = frame.teammate === null ? null : norm(saidTeammate || said).includes(norm(frame.teammate).split(/[-\s]/)[0])
  return { fact, teammate }
}
