// Lens text: make it renderable (sanitize) and know its width (measure).
//
// The firmware font silently skips characters it lacks, which can turn
// "€30" into "30" or "✓ done" into " done". So every string bound for the
// lens goes through sanitize() first.
//
// The allowlist is hardware-informed, not simulator-informed: the simulator
// font draws arrows and symbols that community hardware notes say the G2
// firmware lacks. Allowed: printable ASCII and Latin-1, minus the characters
// that render blank (` ¨ ¯ ´ µ ¸ measured in G7, matching the hardware notes).
import glyphData from './glyphs.json'

const ADVANCES: Record<string, number> = glyphData.advances
export const LINE_HEIGHT: number = glyphData.lineHeight // 27 px pitch
/** Ink of the first line starts this many px below the container top. */
export const INK_TOP: number = glyphData.inkTop ?? 6

const BLANK = new Set(['`', '¨', '¯', '´', 'µ', '¸'])

export function isLensSafe(ch: string): boolean {
  const code = ch.charCodeAt(0)
  if (ch.length !== 1 || BLANK.has(ch)) return false
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff && code !== 0xad)
}

/** Replacements that keep the meaning. Order matters only for multi-char keys. */
const REPLACE: Record<string, string> = {
  '…': '...', // …
  '–': '-', // –
  '—': '-', // —
  '−': '-', // minus sign
  '‘': "'",
  '’': "'",
  '‚': "'",
  '′': "'",
  '`': "'",
  '´': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '″': '"',
  '•': '·', // • → ·
  '∙': '·',
  '→': '->',
  '←': '<-',
  '↑': 'up',
  '↓': 'down',
  '⇒': '=>',
  '≤': '<=',
  '≥': '>=',
  '≠': '!=',
  '≈': '~',
  '∞': 'inf',
  '€': 'EUR ', // € (keep the currency, never drop it)
  '₹': 'INR ',
  '₩': 'KRW ',
  '™': 'TM',
  '✓': 'yes',
  '✔': 'yes',
  '✗': 'no',
  '✘': 'no',
  'µ': 'u', // µ renders blank
  // Letters with no Unicode decomposition (NFKD can't strip them to ASCII).
  'Ł': 'L', // Ł
  'ł': 'l', // ł
  'Đ': 'D', // Đ
  'đ': 'd', // đ
  'Ħ': 'H', // Ħ
  'ħ': 'h', // ħ
  'ı': 'i', // ı
  'Œ': 'OE', // Œ
  'œ': 'oe', // œ
  'Ŧ': 'T', // Ŧ
  'ŧ': 't', // ŧ
  'Ŋ': 'N', // Ŋ
  'ŋ': 'n', // ŋ
  'ſ': 's', // ſ
  'ĸ': 'k', // ĸ
  'ŉ': "'n", // ŉ
  ' ': ' ', // NBSP
  ' ': ' ',
  ' ': ' ',
  '\t': ' ',
  '\n': ' ',
  '\r': ' ',
}

export interface SanitizeResult {
  text: string
  /** Characters removed because they cannot be shown and have no replacement. */
  dropped: string[]
}

/** Map any string to lens-safe characters on a single line. Digits, currency
 *  symbols and letters are never dropped; unknown symbols are, and reported. */
export function sanitize(input: string): SanitizeResult {
  const dropped: string[] = []
  let out = ''
  for (const ch of input) {
    if (isLensSafe(ch)) {
      out += ch
      continue
    }
    const rep = REPLACE[ch]
    if (rep !== undefined) {
      out += rep
      continue
    }
    // Accented letters outside Latin-1 (ő, ł, ş…): strip the accent.
    const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    if (base && [...base].every(isLensSafe)) {
      out += base
      continue
    }
    if (ch === '­' || ch === '​' || ch === '️') continue // invisible: drop silently
    dropped.push(ch)
  }
  // "EUR " before a digit reads fine; tidy the spacing left by replacements.
  out = out.replace(/ {2,}/g, ' ').trim()
  return { text: out, dropped }
}

/** Fallback for any char missing from the table (should not happen after sanitize). */
const FALLBACK_ADVANCE = Math.max(...Object.values(ADVANCES))

/** Pair adjustments measured in G9 (`npm run lens:pairs-audit`), in px. */
const PAIRS: Record<string, number> = (glyphData as { pairs?: Record<string, number> }).pairs ?? {}
/** Pairs outside the measured charset may deviate by up to this much. */
const UNMEASURED_PAIR_PX = 1
const PAIR_CHARSET = new Set((glyphData as { pairsCharset?: string }).pairsCharset ?? '')

/** Width in px: advances plus measured pair adjustments. Exact to within the
 *  kerning at the two line ends (±2 px, G9). Pairs involving characters outside
 *  the measured set are assumed +1 px, so the estimate errs wide, never narrow. */
export function measureText(text: string): number {
  let w = 0
  let prev = ''
  for (const ch of text) {
    w += ADVANCES[ch] ?? FALLBACK_ADVANCE
    if (prev) {
      const pair = prev + ch
      if (pair in PAIRS) w += PAIRS[pair]
      else if (!PAIR_CHARSET.has(prev) || !PAIR_CHARSET.has(ch)) w += UNMEASURED_PAIR_PX
    }
    prev = ch
  }
  return w
}

export function advanceOf(ch: string): number {
  return ADVANCES[ch] ?? FALLBACK_ADVANCE
}
