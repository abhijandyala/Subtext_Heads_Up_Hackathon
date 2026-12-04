// LensView → the lines the cue page draws, top to bottom: label, cue,
// teammate, status. Pure, so it can be tested without the Ink renderer.
//
// The rules follow the G2 renderer (glasses-app/src/lens/renderer.ts and
// layout.ts), mapped to Rokid's one-colour lens: G2 brightness 2/3/4 becomes
// opacity 40/60/100 % of #40ff5e (docs/rokid/aiui-notes.md, Q3 Colours;
// docs/rokid/step2-lens-spec.md, Part 2 Look). Every line is fitted to the
// 456 px lens line by lib/fit.ts, which keeps numbers, negations and qualifiers.
import { FONTS, LINE_WIDTH, fitLine } from './fit.ts'
import type { FitKind, LensFont } from './fit.ts'
import type { LensView } from './view.ts'

export type LineRole = 'label' | 'cue' | 'mate' | 'status'

/** Opacity steps of #40ff5e. Rokid keeps visible content at 40 % or more. */
export type Opacity = 100 | 60 | 40

export interface LensLine {
  role: LineRole
  /** The line as drawn, fitted to the lens, e.g. "Adhvik · Mention the pilot". */
  text: string
  /** The text before fitting. Equal to `text` when it already fit. */
  full: string
  opacity: Opacity
  /** CHECK cue: drawn with Rokid's highlight card (2 px outline, 8 % fill). */
  check: boolean
  /** Status that needs attention ("Time up …", "Mic disconnected"): bold. */
  bold: boolean
  /** Hidden by a tap. The page keeps the line out of view but recall can bring it back. */
  hidden: boolean
  /** Teammate line only: the sender (drawn at 60 %) and the note itself, as fitted. */
  sender?: string
  body?: string
}

/** Which content lines the wearer has hidden with a tap. */
export interface Hidden {
  cue: boolean
  mate: boolean
}

export const NOTHING_HIDDEN: Hidden = { cue: false, mate: false }

const SEP = ' · '
/** The CHECK highlight card takes 2 px of border and 8 px of padding on each
 *  side (pages/cue/index.ink, .check), so its text has less room. */
export const CHECK_INSET = 2 * (2 + 8)
const NO_FIGURE = /·\s*no figure in materials$/i
const ATTENTION = /^(Time up\b|Mic disconnected$)/

const present = (s: string | null): s is string => s !== null && s.trim() !== ''

/** The line a single tap would hide next: the view's focus if it is showing,
 *  otherwise the other content line, otherwise nothing (G2: the AI cue first,
 *  then the teammate line). */
export function focusOf(view: LensView, hidden: Hidden = NOTHING_HIDDEN): 'cue' | 'mate' | null {
  const cueShown = present(view.cue) && !hidden.cue
  const mateShown = view.mate !== null && !hidden.mate
  if (view.focus === 'mate' && mateShown) return 'mate'
  if (cueShown) return 'cue'
  if (mateShown) return 'mate'
  return null
}

/** The status text as drawn: "SIM · Listening", or "SIM" alone (G2 renderer.ts). */
export function statusText(view: LensView): string | null {
  const status = present(view.status) ? view.status : null
  if (!view.sim) return status
  return status ? `SIM${SEP}${status}` : 'SIM'
}

export function lensLines(view: LensView, hidden: Hidden = NOTHING_HIDDEN): LensLine[] {
  const lines: LensLine[] = []
  const hasCue = present(view.cue)
  const hasMate = view.mate !== null && (present(view.mate.sender) || present(view.mate.text))
  const cueShown = hasCue && !hidden.cue
  const mateShown = hasMate && !hidden.mate
  // G2: when the cue and the teammate line are both showing and focus is on
  // the teammate, the two swap brightness to show what the next tap hides.
  const mateFocused = cueShown && mateShown && focusOf(view, hidden) === 'mate'

  if (present(view.label)) {
    // The label belongs to the cue: it hides with it. A label with no cue stays.
    lines.push(line('label', view.label, 'label', FONTS.label, 60, { hidden: hasCue && hidden.cue }))
  }
  if (hasCue) {
    const check = present(view.label) && /^CHECK\b/.test(view.label)
    // An honest "no figure" answer must not read as a number (spec, Part 2).
    const dim = mateFocused || NO_FIGURE.test(view.cue!)
    lines.push(line('cue', view.cue!, 'cue', FONTS.cue, dim ? 60 : 100, { check, hidden: hidden.cue, width: check ? LINE_WIDTH - CHECK_INSET : undefined }))
  }
  if (hasMate) {
    const { sender, text } = view.mate!
    const mate = line('mate', `${sender}${SEP}${text}`, 'note', FONTS.mate, mateFocused ? 100 : 60, { hidden: hidden.mate, keepPrefix: `${sender}${SEP}` })
    // The sender may have been shortened ("Alexandria-Cath. · …"): split the fitted text.
    const at = mate.text.indexOf(SEP)
    lines.push({ ...mate, sender: at < 0 ? sender : mate.text.slice(0, at), body: at < 0 ? mate.text : mate.text.slice(at + SEP.length) })
  }
  const status = statusText(view)
  if (status !== null) {
    const bold = ATTENTION.test(view.status ?? '')
    lines.push(line('status', status, 'status', bold ? FONTS.statusBold : FONTS.status, bold ? 60 : 40, { bold, keepPrefix: view.sim && status !== 'SIM' ? `SIM${SEP}` : undefined }))
  }
  return lines
}

function line(
  role: LineRole,
  full: string,
  kind: FitKind,
  font: LensFont,
  opacity: Opacity,
  opts: { check?: boolean; bold?: boolean; hidden?: boolean; keepPrefix?: string; width?: number } = {},
): LensLine {
  const text = fitLine(full, kind, font, { keepPrefix: opts.keepPrefix, width: opts.width }).text
  return { role, text, full, opacity, check: opts.check ?? false, bold: opts.bold ?? false, hidden: opts.hidden ?? false }
}

/** One row as the cue page renders it with ink:for (pages/cue/index.ink). */
export interface PageRow {
  /** ink:key: one row per role, so the role is unique. */
  key: LineRole
  /** CSS classes: role, opacity step, and check / bold when set. */
  cls: string
  text: string
  /** Teammate row only: drawn as sender (60 %) + " · " + body. */
  mate: boolean
  sender: string
  body: string
}

/** The rows the page draws: hidden lines are left out, the order is kept. */
export function pageRows(lines: LensLine[]): PageRow[] {
  return lines
    .filter(l => !l.hidden)
    .map(l => ({
      key: l.role,
      cls: [l.role, `op-${l.opacity}`, l.check ? 'check' : '', l.bold ? 'bold' : ''].filter(Boolean).join(' '),
      text: l.text,
      mate: l.role === 'mate',
      sender: l.sender ?? '',
      body: l.body ?? '',
    }))
}
