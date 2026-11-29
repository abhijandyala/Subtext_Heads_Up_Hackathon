// The debrief after End. Every observation is tied to an utterance and/or a
// source; nothing is a score (PRD p.19). Audio gaps stay gaps.
import type { ReviewItem, SessionReview } from '../contract'
import { CONTRACT_VERSION } from '../contract'
import { msgId } from '../ids'
import { oneLine } from '../text/normalize'
import { usableDetails, type Prepared } from '../prep/model'
import type { LiveSession } from '../live/session'

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function buildReview(s: LiveSession, p: Prepared): SessionReview {
  const finals = s.order.map(id => s.utts.get(id)!).filter(u => u.final)
  const strengths: ReviewItem[] = []
  const answered: ReviewItem[] = []
  const open: ReviewItem[] = []
  const missed: ReviewItem[] = []

  // Recoveries: a cue on the lens, then its substance said.
  for (const cue of s.cueHistory) {
    if (cue.slot !== 'main' || !cue.shown_ms || cue.cleared?.reason !== 'spoken' || !cue.cleared.utterance_id) continue
    const u = s.utts.get(cue.cleared.utterance_id)
    if (!u) continue
    const secs = Math.max(0, Math.round((u.start_ms - cue.shown_ms) / 1000))
    strengths.push({ text: `Picked up “${cue.text.replace(/^(Deck|Notes|Doc|Corrected) says · /, '')}” ${secs === 0 ? 'right after' : `${secs} s after`} the cue.`, at_ms: u.start_ms, utterance_ids: [u.id], sources: cue.sources })
  }
  // Exact figures given (numbers only: a detail like "a few words" isn't a figure). One line per moment.
  const told = new Set(strengths.flatMap(x => x.utterance_ids))
  for (const sec of p.sections)
    for (const pt of sec.points)
      for (const d of usableDetails(pt)) {
        const hit = s.detailHits.get(d.detail_id)
        if (!hit || !d.quantity || told.has(hit.utterance_id)) continue
        told.add(hit.utterance_id)
        strengths.push({ text: `Said the exact figure: ${d.text} (${pt.label}).`, at_ms: hit.at_ms, utterance_ids: [hit.utterance_id], sources: [d.source] })
      }
  // Returning after an interruption.
  for (const q of s.questionList) {
    if (!q.answered) continue
    const resumed = finals.find(u => u.start_ms > q.answered!.at_ms && !u.answer_window && !u.question)
    if (resumed && resumed.start_ms - q.answered.at_ms < 15_000) {
      strengths.push({
        text: `Back to your talk ${Math.round((resumed.start_ms - q.answered.at_ms) / 1000)} s after answering “${q.text}”`,
        at_ms: resumed.start_ms,
        utterance_ids: [q.answered.utterance_id, resumed.id],
        sources: [],
      })
    }
  }

  for (const q of s.questionList) {
    const sources = q.point_ids.flatMap(id => p.sections.flatMap(sec => sec.points).find(pt => pt.point_id === id)?.sources.slice(0, 1) ?? [])
    if (q.answered) {
      answered.push({ text: `“${q.text}” · answered at ${mmss(q.answered.at_ms)}`, at_ms: q.asked_ms, utterance_ids: [q.utterance_id, q.answered.utterance_id], sources })
    } else {
      const why = q.deferred ? 'deferred and not answered later' : 'not answered'
      open.push({ text: `“${q.text}” · ${why}`, at_ms: q.asked_ms, utterance_ids: [q.utterance_id, ...(q.deferred ? [q.deferred.utterance_id] : [])], sources })
    }
  }

  for (const c of s.contradictions) {
    const hit = p.sections.flatMap(sec => sec.points).flatMap(pt => pt.details).find(d => d.detail_id === c.detail_id)
    if (!hit) continue
    missed.push({ text: `You said "${c.said}" at ${mmss(c.at_ms)}; ${hit.source.ref} says ${hit.text}.`, at_ms: c.at_ms, utterance_ids: [c.utterance_id], sources: [hit.source] })
  }
  for (const sec of p.sections)
    for (const pt of sec.points) {
      if (!s.pointHits.has(pt.point_id)) {
        missed.push({ text: `${oneLine(sec.title)} · ${oneLine(pt.label)}`, utterance_ids: [], sources: pt.sources.slice(0, 1) })
        continue
      }
      for (const d of usableDetails(pt)) {
        if (d.quantity && !s.detailHits.has(d.detail_id))
          missed.push({ text: `${pt.label} · ${d.text} wasn’t said`, utterance_ids: [s.pointHits.get(pt.point_id)!.utterance_id], sources: [d.source] })
      }
    }

  const pacing = p.sections.map(sec => {
    const t = s.sectionTimes.get(sec.section_id)
    return {
      section_id: sec.section_id,
      title: oneLine(sec.title),
      ...(p.time_limit_s ? { planned_s: sec.est_duration_s } : {}),
      actual_s: t ? Math.round((t.last_ms - t.first_ms) / 100) / 10 : 0,
    }
  })

  return {
    v: CONTRACT_VERSION,
    type: 'session_review',
    msg_id: msgId(),
    session_id: s.session_id,
    transcript: finals.map(u => ({ utterance_id: u.id, start_ms: Math.round(u.start_ms), end_ms: Math.round(u.end_ms), speaker: u.speaker, text: u.text })),
    // A socket that closed and came back with no audio missing leaves a zero-length mark: not a gap.
    // (If no audio came after it, the loss is real and it stays.)
    gaps: s.gaps.filter(g => g.to_ms - g.from_ms >= 50 || s.audioMs <= g.to_ms + 100).map(g => ({ ...g })),
    review: {
      strengths: strengths.sort((a, b) => (a.at_ms ?? 0) - (b.at_ms ?? 0)).slice(0, 8),
      pacing,
      answered_questions: answered,
      open_questions: open,
      missed_points: missed,
    },
  }
}
