// Fit one line of lens text into a width without changing what it says.
//
// The lens clips overflow silently (G7), so every line must fit. PRD p.11/p.14:
// never cut a number, unit or negation; "It did not take 48 hours" must keep
// "not"; "up to 30" must keep its bound; qualifiers (paid, projected,
// recurring) carry meaning. Steps, least lossy first:
//   1. abbreviate units and common words   ("per month" → "/month")
//   2. drop filler words                   ("the", "very", "just")
//   3. drop unprotected words, longest segment first, from the end
//   4. cues: drop whole unprotected segments (e.g. the topic) — keeps the value
//   5. notes: excerpt at a word boundary + "...", unless that would cut off a
//      protected token, in which case step 3 is applied instead
//   6. last resort: protected tokens only, then a hard cut (flagged)
// Width comes from measureText (advances + the measured pair table, G9),
// exact to within the line ends; SAFETY_PX covers those.
import { measureText, sanitize } from './text'

export type FitKind = 'label' | 'cue' | 'note' | 'status'

export interface FitOptions {
  /** Text that must stay intact at the start (e.g. "Adhvik · "). */
  keepPrefix?: string
}

export interface FitResult {
  text: string
  width: number
  /** True when the sanitized input already fit. */
  fitted: boolean
  /** What was done to make it fit, in order (for logs and tests). */
  steps: string[]
  /** Characters sanitize() had to remove. */
  dropped: string[]
  /** True if even protected tokens had to be cut (should never happen in practice). */
  lostProtected: boolean
}

/** Covers the kerning at the two line ends that the pair table can't see (±2 px). */
export const SAFETY_PX = 3
const SEP = ' · '
const ELLIPSIS = '...'

const NEGATIONS = new Set([
  'not', 'no', 'never', 'none', 'nothing', 'nobody', 'nowhere', 'neither', 'nor', 'without', 'zero',
  'cannot', 'cant', "can't", "won't", "don't", "didn't", "doesn't", "isn't", "aren't", "wasn't", "weren't",
  "hasn't", "haven't", "hadn't", "shouldn't", "couldn't", "wouldn't", "mustn't", 'unpaid', 'non',
])
/** Words that bound or qualify a number: dropping them changes the claim. */
const QUALIFIERS = new Set([
  'up', 'to', 'over', 'under', 'about', 'around', 'approx', 'approximately', 'nearly', 'almost', 'least',
  'most', 'only', 'max', 'min', 'maximum', 'minimum', 'more', 'less', 'fewer', 'than', 'per', 'each',
  'paid', 'paying', 'projected', 'forecast', 'estimated', 'expected', 'target', 'planned', 'recurring',
  'monthly', 'yearly', 'annual', 'annually', 'weekly', 'daily', 'gross', 'net', 'first', 'last', 'left',
])
/** Change what a figure means (paid vs free, projected vs actual). */
const STRONG_QUALIFIERS = new Set(['paid', 'paying', 'unpaid', 'projected', 'forecast', 'estimated', 'expected', 'target', 'recurring', 'gross', 'net'])
const FILLERS = new Set(['the', 'a', 'an', 'very', 'really', 'just', 'actually', 'basically', 'quite', 'so', 'that', 'some'])

/** Ordered: each is tried only while the text is still too long. */
const ABBREVIATIONS: Array<[RegExp, string]> = [
  [/ per month\b/gi, '/month'],
  [/ per year\b/gi, '/year'],
  [/ per week\b/gi, '/week'],
  [/ per day\b/gi, '/day'],
  [/ per hour\b/gi, '/hr'],
  [/ ?\bpercent\b/gi, '%'],
  [/(\d) thousand\b/gi, '$1k'],
  [/(\d) million\b/gi, '$1M'],
  [/(\d) billion\b/gi, '$1B'],
  [/\bminutes?\b/gi, 'min'],
  [/\bseconds?\b/gi, 'sec'],
  [/\bapproximately\b/gi, '~'],
  [/\bcustomers\b/gi, 'cust.'],
  [/\bcustomer\b/gi, 'cust.'],
  [/\brevenue\b/gi, 'rev.'],
  [/\band\b/gi, '&'],
  [/\bSPEAKER NOTES\b/g, 'NOTES'],
  [/\bPARAGRAPH\b/g, 'PARA'],
  [/\bhours\b/gi, 'hrs'],
  // No "month → mo": it would rewrite values like "$30/month". Abbreviations
  // may shorten words, never change a figure or its unit.
]

interface Word {
  text: string
  protected: boolean
}
type Segment = Word[]

const bare = (w: string) => w.toLowerCase().replace(/^[^a-z0-9$£¥%~]+|[^a-z0-9%']+$/g, '')
const hasDigit = (w: string) => /\d/.test(w)
const hasCurrency = (w: string) => /[$£¥¢]|EUR|USD|GBP|INR/.test(w)

function parse(text: string): Segment[] {
  return text.split(SEP).map(seg => {
    const raw = seg.split(' ').filter(Boolean)
    const words: Word[] = raw.map(t => ({ text: t, protected: false }))
    raw.forEach((t, i) => {
      const b = bare(t)
      if (hasDigit(t) || hasCurrency(t) || NEGATIONS.has(b) || b.endsWith("n't") || t.includes('%') || t === '~') {
        words[i].protected = true
        // The word after a number is its unit or noun ("48 hours", "13 customers").
        if (hasDigit(t) && words[i + 1]) words[i + 1].protected = true
        // Bounds/qualifiers right before a number ("up to 30", "paid 13").
        for (let k = i - 1; k >= Math.max(0, i - 2) && QUALIFIERS.has(bare(raw[k])); k--) words[k].protected = true
      }
    })
    // Qualifiers of a figure ("paid", "projected", "recurring") matter only
    // when the segment states a figure; in a topic they're just description.
    if (raw.some(t => hasDigit(t) || hasCurrency(t))) {
      raw.forEach((t, i) => {
        if (STRONG_QUALIFIERS.has(bare(t))) words[i].protected = true
      })
    }
    return words
  })
}

const render = (segs: Segment[]) =>
  segs
    .map(s => s.map(w => w.text).join(' '))
    .filter(Boolean)
    .join(SEP)

export function fitLine(input: string, maxPx: number, kind: FitKind, opts: FitOptions = {}): FitResult {
  const { text: clean, dropped } = sanitize(input)
  const limit = maxPx - SAFETY_PX
  const steps: string[] = []
  const done = (text: string, lostProtected = false): FitResult => ({
    text,
    width: measureText(text),
    fitted: steps.length === 0,
    steps,
    dropped,
    lostProtected,
  })
  if (measureText(clean) <= limit) return done(clean)

  // A kept prefix ("Adhvik · ") is not shortened, unless it alone would take
  // more than 40% of the line (a very long sender name): then it is cut.
  let prefix = opts.keepPrefix ? sanitize(opts.keepPrefix).text.trimEnd() + ' ' : ''
  let body = prefix && clean.startsWith(prefix.trimEnd()) ? clean.slice(prefix.trimEnd().length).trimStart() : clean
  if (prefix && measureText(prefix) > limit * 0.4) {
    const sep = prefix.trimEnd().endsWith('·') ? ' · ' : ' '
    let name = prefix.trimEnd().replace(/ ·$/, '')
    while (name.length > 1 && measureText(name + '.' + sep) > limit * 0.4) name = name.slice(0, -1)
    prefix = name + '.' + sep
    steps.push('shorten-prefix')
  }
  const room = limit - measureText(prefix)
  const fits = (t: string) => measureText(t) <= room

  // 1. abbreviations
  for (const [re, rep] of ABBREVIATIONS) {
    if (fits(body)) break
    const next = body.replace(re, rep)
    if (next !== body) {
      body = next
      steps.push(`abbreviate:${rep}`)
    }
  }
  if (fits(body)) return done(prefix + body)

  let segs = parse(body)

  // 2. filler words (never the only word of a segment)
  for (const seg of segs) {
    for (let i = seg.length - 1; i >= 0 && !fits(render(segs)); i--) {
      if (seg.length > 1 && !seg[i].protected && FILLERS.has(bare(seg[i].text))) {
        seg.splice(i, 1)
        steps.push('drop-filler')
      }
    }
  }
  if (fits(render(segs))) return done(prefix + render(segs))

  // 5 (notes): a plain excerpt reads best, if it keeps every protected token.
  if (kind === 'note') {
    const excerpt = excerptAtWord(render(segs), room)
    if (excerpt) {
      const kept = excerpt.slice(0, -ELLIPSIS.length)
      const lost = segs.flat().filter(w => w.protected && !kept.includes(w.text))
      if (lost.length === 0) {
        steps.push('excerpt')
        return done(prefix + excerpt)
      }
      steps.push('excerpt-would-cut-protected')
    }
  }

  // 3. drop unprotected words from the end of the segment with the most of them
  const unprotectedCount = (s: Segment) => s.filter(w => !w.protected).length
  const ellipsize = kind === 'note'
  for (;;) {
    if (!ellipsize && steps.includes('drop-word')) trimDangling(segs)
    const candidate = ellipsize ? render(segs) + ELLIPSIS : render(segs)
    if (fits(candidate)) return done(prefix + candidate)
    const seg = [...segs].filter(s => s.length > 1 && unprotectedCount(s) > 0).sort((a, b) => unprotectedCount(b) - unprotectedCount(a))[0]
    if (!seg) break
    const i = seg.map(w => w.protected).lastIndexOf(false)
    seg.splice(i, 1)
    steps.push('drop-word')
  }

  // 4. drop whole segments that hold nothing protected (cues/labels/status)
  while (segs.length > 1 && !fits(render(segs))) {
    const i = segs.findIndex(s => s.every(w => !w.protected))
    if (i < 0) break
    segs.splice(i, 1)
    steps.push('drop-segment')
  }
  if (fits(render(segs))) return done(prefix + render(segs))

  // 6. last resort: protected tokens only, then a hard cut
  const onlyProtected = segs.map(s => s.filter(w => w.protected)).filter(s => s.length)
  if (onlyProtected.length && fits(render(onlyProtected))) {
    steps.push('protected-only')
    return done(prefix + render(onlyProtected))
  }
  // Too many protected tokens for the width: keep whole tokens, in order, as
  // many as fit, so no figure is ever split ("48 ho..."). Flagged as lossy.
  steps.push('protected-partial')
  const tokens = onlyProtected.flat().map(w => w.text)
  const kept: string[] = []
  for (const t of tokens) {
    if (!fits([...kept, t].join(' ') + ELLIPSIS)) break
    kept.push(t)
  }
  if (kept.length) return done(prefix + kept.join(' ') + ELLIPSIS, true)
  steps.push('hard-cut')
  let cut = render(segs)
  while (cut.length > 1 && !fits(cut + ELLIPSIS)) cut = cut.slice(0, -1)
  return done(prefix + cut.trimEnd() + ELLIPSIS, true)
}

const DANGLING = new Set([
  'after', 'before', 'in', 'of', 'to', 'for', 'with', 'from', 'and', '&', 'or', 'but', 'the', 'a', 'an', 'at',
  'on', 'by', 'than', 'is', 'are', 'was', 'this', 'that', 'these', 'those', 'our', 'its', 'their', 'your', 'my',
])
const isDangling = (w: Word) => !w.protected && (DANGLING.has(bare(w.text)) || DANGLING.has(w.text))

/** After words were cut from the end, don't leave "…quarter after". Only
 *  unprotected words go ("up to 30" keeps its "to"). */
function trimDangling(segs: Segment[]) {
  for (const seg of segs) {
    while (seg.length > 1 && isDangling(seg[seg.length - 1])) seg.pop()
    const last = seg[seg.length - 1]
    if (last && !last.protected) last.text = last.text.replace(/[,;:]+$/, '')
  }
}

/** Longest word-boundary prefix of `text` that fits with "..." appended. */
function excerptAtWord(text: string, room: number): string | null {
  const words = text.split(' ')
  for (let n = words.length - 1; n >= 1; n--) {
    const candidate = words.slice(0, n).join(' ').replace(/[ ·,;:]+$/, '') + ELLIPSIS
    if (measureText(candidate) <= room) return candidate
  }
  return null
}
