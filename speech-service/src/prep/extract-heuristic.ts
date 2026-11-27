// Deterministic extraction. Always available (no network), and the fallback
// whenever the Claude extractor is off, slow or returns unsupported claims.
import type { SourceUpsert } from '../contract'
import { extractQuantities, formatQuantity, impliedKeywords, keywords, STOP, titleCase } from '../text/normalize'
import type { RawDetail, RawPoint } from './model'

const PREP = new Set('within at in for by of to with from after before per on into over under across via'.split(' '))
const QUALIFIERS: Array<[RegExp, RawDetail['qualifier']]> = [
  [/\b(projected|projection|forecast|expected|expect|next year|by 20\d\d|will)\b/i, 'projected'],
  [/\b(target|goal|aim|plan to|aiming)\b/i, 'target'],
]

export function splitHeading(text: string): { title?: string; body: string } {
  const m = /^\s*([A-Z][^:\n.]{1,48}):\s*([\s\S]+)$/.exec(text)
  if (m && m[1].split(/\s+/).length <= 6) return { title: m[1].trim(), body: m[2].trim() }
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length > 1 && lines[0].length <= 48 && !/[.!?]$/.test(lines[0])) return { title: lines[0], body: lines.slice(1).join('\n') }
  return { body: text.trim() }
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+|;\s*|\s+[•·▪-]\s+|^\s*[•·▪-]\s+/m)
    .map(s => s.replace(/^[\s•·▪-]+/, '').trim())
    .filter(s => s.length > 1)
}

const BREAK = new Set([...PREP, 'during', 'when', 'while', 'because', 'and', 'that', 'which', 'so', 'but', 'if'])
const LABEL_TRIM = new Set(['the', 'a', 'an', 'our', 'we', 'my', 'their', 'its', 'is', 'are', 'was', 'were', 'have', 'has', 'now', 'also', 'this', 'these', 'it', 'there'])
const NUMBER_WORD = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|hundred|thousand|million)$/

/** Up to 4 words, preferring the words before the first value ("First customer"). */
export function makeLabel(sentence: string, fallback?: string): string {
  const words = sentence.replace(/[.!?:]+$/, '').split(/\s+/).map(w => w.replace(/[,;:.]$/, ''))
  const bare = (w: string) => w.toLowerCase().replace(/[^a-z$0-9']/g, '')
  const isValue = (w: string) => /^[$\d]/.test(bare(w)) || NUMBER_WORD.test(bare(w))
  const run = (from: number) => {
    const out: string[] = []
    for (let i = from; i < words.length; i++) {
      const lw = bare(words[i])
      if (isValue(words[i]) || (BREAK.has(lw) && out.length > 0)) break
      out.push(words[i])
    }
    while (out.length && LABEL_TRIM.has(bare(out[0]))) out.shift()
    const four = out.slice(0, 4)
    while (four.length && (LABEL_TRIM.has(bare(four[four.length - 1])) || STOP.has(bare(four[four.length - 1])))) four.pop()
    return four
  }
  let label = run(0)
  if (label.length === 0) {
    // "We now have 30 paying customers" → the words after the value
    const v = words.findIndex(isValue)
    if (v >= 0) label = run(v + 1).slice(0, 3)
  }
  const text = label.join(' ') || fallback || words.slice(0, 3).join(' ')
  return titleCase(text)
}

export function qualifierOf(sentence: string): RawDetail['qualifier'] {
  for (const [re, q] of QUALIFIERS) if (re.test(sentence)) return q
  return 'actual'
}

export function extractSourceHeuristic(source: SourceUpsert): RawPoint[] {
  const out: RawPoint[] = []
  for (const unit of source.units) {
    if (!unit.readable || !unit.text.trim()) continue
    const { title, body } = splitHeading(unit.text)
    const sentences = splitSentences(body)
    for (const sentence of sentences.length ? sentences : [body]) {
      const quantities = extractQuantities(sentence).filter(q => !q.negated)
      const kw = keywords(sentence)
      const titleKw = title ? keywords(title) : []
      if (kw.length === 0 && quantities.length === 0) continue
      const label = makeLabel(sentence, title)
      const subject = [...titleKw, ...kw].slice(0, 4).join(' ')
      const details: RawDetail[] = quantities.map(q => ({
        text: formatQuantity(q),
        quantity: q,
        subject,
        qualifier: qualifierOf(sentence),
        excerpt: sentence,
      }))
      out.push({
        source_id: source.source_id,
        revision: source.revision,
        unit_ref: unit.ref,
        unit_kind: unit.kind,
        section_title: title,
        label,
        summary: sentence.replace(/\s+/g, ' ').slice(0, 160),
        excerpt: sentence,
        details,
        keywords: [...new Set([...titleKw, ...kw, ...quantities.flatMap(impliedKeywords)])],
        priority: quantities.length > 0 ? 3 : 2,
      })
    }
  }
  return out
}
