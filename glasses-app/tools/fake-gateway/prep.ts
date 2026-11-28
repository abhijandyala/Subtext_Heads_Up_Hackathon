// Section 3 (P1): a stand-in for Adhvik's prep and review, so the phone screens
// work before his service is connected. EVERYTHING it returns is marked
// `simulated: true`, and the phone labels it so.
//
// Rules (deliberately simple and predictable; Adhvik's real extraction replaces them):
// - one section per readable unit (slide, page or paragraph), titled by its first sentence
// - points = sentences with a number, or of at least five words; details = the number phrases
// - a conflict = the same subject ("paying customers this month") with different
//   numbers in two different places (slide 3 says 13, the script says 30)
// - corrections: a point excluded disappears; a conflict decided is no longer listed
//   is still listed (the sources still disagree), and its value replaces the
//   losing numbers in the outline; a point fixed by the speaker shows their words
// - every received correction is reported in `applied_corrections`
import type {
  ConflictsReport,
  CorrectionConfirmed,
  PrepResult,
  SessionReview,
  SourceRef,
  SourceRemove,
  SourceUpsert,
  TalkUpsert,
  TranscriptUpdate,
  CaptureGap,
  CaptureStatus,
} from '../../src/contract/events'

interface TalkState {
  talk: TalkUpsert | null
  sources: Map<string, SourceUpsert>
  corrections: CorrectionConfirmed[]
}

const sentences = (text: string) =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.trim())
    .filter(Boolean)
// A number, not a digit inside a word ("G2", "MP3").
const NUMBER = /(?<![A-Za-z])(?:\$\s?)?\d[\d,.]*(?:\s?%)?(?![A-Za-z])/g
const STOP = new Set(['in', 'at', 'of', 'for', 'per', 'a', 'an', 'the', 'and', 'with', 'by', 'to', 'within'])
const short = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`)
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

/** "13 paying customers this month" → { value: '13', subject: 'paying customers this month' } */
export function numberFacts(sentence: string): Array<{ value: string; subject: string }> {
  const out: Array<{ value: string; subject: string }> = []
  for (const m of sentence.matchAll(NUMBER)) {
    const after = sentence.slice(m.index! + m[0].length).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
    const words: string[] = []
    for (const w of after) {
      if (STOP.has(w) && words.length > 0) break
      if (!STOP.has(w)) words.push(w)
      if (words.length === 4) break
    }
    if (words.length >= 2) out.push({ value: m[0].replace(/\s/g, ''), subject: words.join(' ') })
  }
  return out
}

export class FakePrep {
  private talks = new Map<string, TalkState>()
  private n = 0

  private state(talkId: string): TalkState {
    let t = this.talks.get(talkId)
    if (!t) this.talks.set(talkId, (t = { talk: null, sources: new Map(), corrections: [] }))
    return t
  }

  /** Feed one message from Abhi's service; returns what Adhvik's side would send back. */
  receive(m: TalkUpsert | SourceUpsert | SourceRemove | CorrectionConfirmed): [] | [PrepResult, ConflictsReport] {
    const t = this.state(m.talk_id)
    if (m.type === 'talk_upsert') t.talk = m
    else if (m.type === 'source_upsert') {
      const old = t.sources.get(m.source_id)
      if (old && old.revision >= m.revision) return [] // a replay
      t.sources.set(m.source_id, m)
    } else if (m.type === 'source_remove') {
      if (!t.sources.delete(m.source_id)) return []
    } else if (m.type === 'correction_confirmed') {
      if (t.corrections.some(c => c.correction_id === m.correction_id)) return []
      t.corrections.push(m)
    }
    if (!t.sources.size) return []
    return this.build(m.talk_id, t)
  }

  private id() {
    return `fake-prep-${Date.now().toString(36)}-${++this.n}`
  }

  private build(talkId: string, t: TalkState): [PrepResult, ConflictsReport] {
    const sources = [...t.sources.values()]
    const basis = sources.map(s => ({ source_id: s.source_id, revision: s.revision }))
    const latest = new Map<string, CorrectionConfirmed>()
    for (const c of t.corrections) latest.set(c.conflict_id ? `conflict:${c.conflict_id}` : `point:${c.point_id}`, c)
    const excludedPoints = new Set([...latest.values()].filter(c => c.point_id && c.resolution === 'exclude').map(c => c.point_id!))
    const fixedPoints = new Map([...latest.values()].filter(c => c.point_id && c.resolution === 'custom_value' && c.value).map(c => [c.point_id!, c.value!]))

    // All number facts, to find conflicts.
    const facts: Array<{ value: string; subject: string; ref: SourceRef; where: string }> = []
    for (const s of sources)
      for (const u of s.units)
        if (u.readable)
          for (const sentence of sentences(u.text))
            for (const f of numberFacts(sentence)) facts.push({ ...f, where: `${s.source_id}/${u.ref}`, ref: { source_id: s.source_id, revision: s.revision, ref: u.ref, excerpt: short(sentence, 120) } })
    const bySubject = new Map<string, typeof facts>()
    for (const f of facts) bySubject.set(f.subject, [...(bySubject.get(f.subject) ?? []), f])
    const conflicts: ConflictsReport['conflicts'] = []
    const decided = new Map<string, string | null>() // number to replace → its replacement (null = drop)
    for (const [subject, list] of bySubject) {
      const values = [...new Set(list.map(f => f.value))]
      if (values.length < 2 || new Set(list.map(f => f.where)).size < 2) continue
      const conflict_id = `k-${slug(subject)}`
      const options = values.map(v => ({ value: v, source: list.find(f => f.value === v)!.ref }))
      conflicts.push({ conflict_id, subject: subject[0].toUpperCase() + subject.slice(1), options })
      const decision = latest.get(`conflict:${conflict_id}`)
      if (!decision) continue
      const chosen = decision.resolution === 'use_option' ? options[decision.option_index ?? 0]?.value : decision.resolution === 'custom_value' ? decision.value : null
      for (const v of values) if (v !== chosen) decided.set(`${v} ${subject}`, chosen ?? null)
    }

    const sections: PrepResult['sections'] = []
    const unreadable: SourceRef[] = []
    for (const s of sources)
      for (const u of s.units) {
        if (!u.readable) {
          unreadable.push({ source_id: s.source_id, revision: s.revision, ref: u.ref })
          continue
        }
        const ss = sentences(u.text)
        if (!ss.length) continue
        const points: PrepResult['sections'][number]['points'] = []
        ss.forEach((sentence, i) => {
          if (!/\d/.test(sentence) && sentence.split(/\s+/).length < 5) return
          const point_id = `pt-${slug(s.source_id)}-${slug(u.ref)}-${i + 1}`
          if (excludedPoints.has(point_id)) return
          let text = fixedPoints.get(point_id) ?? sentence
          if (!fixedPoints.has(point_id)) for (const f of numberFacts(sentence)) {
            const key = `${f.value} ${f.subject}`
            if (!decided.has(key)) continue
            const to = decided.get(key)
            text = to === null ? text.replace(f.value, '[excluded]') : text.replace(f.value, `${to}`)
          }
          const details = [...text.matchAll(NUMBER)].map(m => {
            const rest = text.slice(m.index! + m[0].length).trim().split(/\s+/).slice(0, 3).join(' ')
            return `${m[0].trim()} ${rest}`.trim()
          })
          points.push({ point_id, summary: short(text, 48), details, sources: [{ source_id: s.source_id, revision: s.revision, ref: u.ref, excerpt: short(sentence, 120) }] })
        })
        const owner = t.talk?.team.find(p => p.sections?.some(x => ss[0].toLowerCase().includes(x.toLowerCase())))
        sections.push({
          section_id: `sec-${slug(s.source_id)}-${slug(u.ref)}`,
          title: short(ss[0].replace(/[.!?]$/, ''), 40),
          ...(owner ? { presenter_id: owner.presenter_id } : {}),
          est_duration_s: Math.max(5, Math.round(u.text.split(/\s+/).length / 2.5)),
          points,
        })
      }
    const applied = t.corrections.map(c => c.correction_id)
    return [
      { v: 0, type: 'prep_result', msg_id: this.id(), talk_id: talkId, basis, sections, unreadable, applied_corrections: applied, simulated: true },
      { v: 0, type: 'conflicts', msg_id: this.id(), talk_id: talkId, basis, conflicts, simulated: true },
    ]
  }
}

/**
 * A canned review for a session that ended (simulated): the transcript the fake
 * gateway sent, the gaps the app reported, and a few items tied to them.
 */
export function fakeReview(sessionId: string, transcript: TranscriptUpdate[], gaps: CaptureGap[], durationMs: number, statuses: CaptureStatus[] = []): SessionReview {
  // A broken capture with no audio at all never produces a capture_gap (there's no
  // later frame to measure from), but the audio is still missing: report the span
  // from 'broken' to 'resumed' (or to the end) as a gap too, unless a capture_gap covers it.
  const spans = [...gaps.map(g => ({ from_ms: g.from_ms, to_ms: g.to_ms, reason: g.reason as string }))]
  let brokenAt: { at: number; reason: string } | null = null
  for (const st of [...statuses].sort((a, b) => a.at_ms - b.at_ms)) {
    if (st.state === 'broken' && !brokenAt) brokenAt = { at: st.at_ms, reason: st.reason ?? 'mic' }
    else if (st.state === 'resumed' && brokenAt) (spans.push({ from_ms: brokenAt.at, to_ms: st.at_ms, reason: brokenAt.reason }), (brokenAt = null))
  }
  if (brokenAt) spans.push({ from_ms: brokenAt.at, to_ms: Math.max(brokenAt.at, durationMs), reason: brokenAt.reason })
  // Overlapping reports of the same outage become one span (the first report names it).
  const merged: typeof spans = []
  for (const g of spans.sort((a, b) => a.from_ms - b.from_ms)) {
    const last = merged.at(-1)
    if (last && g.from_ms <= last.to_ms) last.to_ms = Math.max(last.to_ms, g.to_ms)
    else merged.push({ ...g })
  }
  // Newest text per utterance, finals only.
  const byId = new Map<string, TranscriptUpdate>()
  for (const t of transcript) byId.set(t.utterance_id, t)
  const finals = [...byId.values()].filter(t => t.final).sort((a, b) => a.start_ms - b.start_ms)
  const lines = finals.map(t => ({
    utterance_id: t.utterance_id,
    start_ms: t.start_ms,
    end_ms: t.end_ms,
    speaker: t.speaker,
    text: t.text,
  }))
  const first = lines[0]
  const last = lines.at(-1)
  const question = lines.find(l => /\?\s*$/.test(l.text))
  return {
    v: 0,
    type: 'session_review',
    msg_id: `fake-review-${sessionId}-${Date.now().toString(36)}`,
    session_id: sessionId,
    transcript: lines,
    gaps: merged,
    review: {
      strengths: first ? [{ text: `You opened with “${short(first.text, 60)}”.`, at_ms: first.start_ms, utterance_ids: [first.utterance_id], sources: [] }] : [],
      pacing: [{ section_id: 'all', title: 'Whole talk', actual_s: Math.round(durationMs / 1000) }],
      answered_questions: question ? [{ text: `Question at ${clock(question.start_ms)} was answered.`, at_ms: question.start_ms, utterance_ids: [question.utterance_id], sources: [] }] : [],
      open_questions: [],
      missed_points: last ? [{ text: 'Simulated: a planned point you didn’t reach would be listed here.', at_ms: last.end_ms, utterance_ids: [], sources: [] }] : [],
    },
    simulated: true,
  }
}

const clock = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
