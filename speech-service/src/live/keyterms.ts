// "Training" the recognizer for one talk: Deepgram Nova-3 keyterm prompting. The words this talk is
// likely to use that a general model gets wrong (its name, the presenters, product and place names)
// are sent with each live connection, so "Speaking Cues" isn't heard as "speakingQs".
// Only names and rare terms: boosting everyday words would make it hear them where they weren't said.
import type { Prepared } from '../prep/model'

const MAX_TERMS = 50
/** Capitalised words that are just sentence furniture, not names. */
const COMMON = new Set(
  'I A An The We Our Us You Your It Its This That These Those Today Now Then Here There And But Or So If When What Why How Who Where Which Most Some Every Each No Not Yes Thanks Thank Hi Hello Right Notes Slide Page Step Q A Ok OK'.split(' '),
)

/** Sequences of capitalised or digit-bearing words that aren't just the first word of a sentence. */
export function properNouns(text: string): string[] {
  const out: string[] = []
  for (const sentence of text.split(/[.!?:\n•·]+/)) {
    const words = sentence.trim().split(/\s+/).filter(Boolean)
    let run: string[] = []
    const flush = () => {
      const t = run.join(' ').replace(/[,"“”'’()]/g, '').trim()
      if (t && !(run.length === 1 && COMMON.has(t))) out.push(t)
      run = []
    }
    words.forEach((raw, i) => {
      const w = raw.replace(/^[("“'‘]+|[)"”'’,;]+$/g, '')
      const name = /^[A-Z][A-Za-z0-9’'&-]*$/.test(w) || /^[A-Za-z]*\d+[A-Za-z]*$/.test(w) && /[A-Za-z]/.test(w)
      // The first word of a sentence counts only if it's unusual (has a digit or inner capital: "G2", "iPhone").
      const ordinaryFirst = i === 0 && !/\d|[a-z][A-Z]/.test(w)
      if (name && !ordinaryFirst && !COMMON.has(w)) {
        run.push(w)
        if (/[,;)"”]$/.test(raw)) flush() // "Priya Shah; Telegram": two names
      } else flush()
    })
    flush()
  }
  return out
}

/** The keyterms for one talk, most specific first, at most 50 (Deepgram's prompt is limited). */
export function talkKeyterms(p: Prepared, title?: string | null): string[] {
  const out = new Map<string, string>()
  const add = (t: string | undefined) => {
    const v = (t ?? '').replace(/\s+/g, ' ').trim()
    if (v.length < 2 || v.length > 48 || v.split(' ').length > 6) return
    const k = v.toLowerCase()
    if (!out.has(k)) out.set(k, v)
  }
  // The talk's name and its parts ("Speaking cues · pitch" → "Speaking cues"), title-cased the way it is said.
  for (const part of (title ?? '').split(/\s[·|–—-]\s|:/)) if (part.trim().split(/\s+/).length <= 4) add(part.trim().replace(/\b\w/g, c => c.toUpperCase()))
  for (const m of p.team) add(m.name)
  // The deck's opening title usually names the product ("Speaking cues for Even G2"): the title, and its name part.
  const opening = p.sections[0]?.title.trim() ?? ''
  if (opening) {
    const name = opening.split(/\s+(?:for|by|from|at|with|in|on)\s+|\s*[:–—·|-]\s+/i)[0]
    if (name && name.split(/\s+/).length <= 3) add(name.replace(/\b\w/g, c => c.toUpperCase()))
    if (opening.split(/\s+/).length <= 6) add(opening)
  }
  const text = p.sections.flatMap(s => [s.title, ...s.points.flatMap(pt => [pt.label, pt.summary, ...pt.details.map(d => d.excerpt ?? '')])]).join('\n')
  const counts = new Map<string, number>()
  for (const n of properNouns(text)) counts.set(n, (counts.get(n) ?? 0) + 1)
  for (const [n] of [...counts].sort((a, b) => b[1] - a[1])) add(n)
  return [...out.values()].slice(0, MAX_TERMS)
}
