// Lens states used for screenshots, readability checks and tests.
import { EMPTY_VIEW, type LensView } from './view'

export const LENS_FIXTURES: Record<string, LensView> = {
  // PRD p.1/p.11 example: one fact, one attributed teammate line.
  'prd-example': {
    ...EMPTY_VIEW,
    label: 'DECK · SLIDE 4',
    cue: 'First customer · 48 hours',
    mate: { sender: 'Adhvik', text: 'Mention the pilot' },
    focus: 'cue',
  },
  // PRD p.11 readability test: longest label + currency amount + teammate note + timing.
  'worst-case': {
    ...EMPTY_VIEW,
    label: 'SPEAKER NOTES · SLIDE 12',
    cue: 'Recurring revenue · $30/month',
    mate: { sender: 'Adhvik', text: 'Mention the Riverside Clinic pilot before you get to pricing' },
    status: '20 s left · move to ask',
    focus: 'cue',
  },
  'focus-on-mate': {
    ...EMPTY_VIEW,
    label: 'DECK · SLIDE 4',
    cue: 'Recurring revenue · $30/month',
    mate: { sender: 'Adhvik', text: 'Mention the pilot' },
    focus: 'mate',
  },
  'cue-only': { ...EMPTY_VIEW, label: 'ANSWER · SLIDE 4', cue: 'First customer · $30/month', focus: 'cue' },
  // Pause with no AI cue: the teammate note still shows (PRD p.16).
  'note-only': { ...EMPTY_VIEW, mate: { sender: 'Adhvik', text: 'Mention the pilot' }, focus: 'mate' },
  'mic-disconnected': { ...EMPTY_VIEW, status: 'Mic disconnected' },
  'simulated-cue': { ...EMPTY_VIEW, label: 'DECK · SLIDE 4', cue: 'First customer · 48 hours', status: 'Listening', focus: 'cue', sim: true },
  'no-figure': { ...EMPTY_VIEW, label: 'ANSWER', cue: 'Margin · no figure in materials', focus: 'cue' },
  'too-long': {
    ...EMPTY_VIEW,
    label: 'SCRIPT · PARAGRAPH 6 · REVISED BY THE SPEAKER ON TUESDAY',
    cue: 'Paying customers this month · 13, up from 4 in the previous quarter after the pilot',
    mate: { sender: 'Alexandria-Catherine', text: 'Please remember to thank the organisers and the two judges from the morning panel' },
    status: '20 s left · move to the ask and the two introductions',
    focus: 'cue',
  },
}
