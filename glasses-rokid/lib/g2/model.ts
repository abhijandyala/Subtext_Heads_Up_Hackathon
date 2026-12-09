// GENERATED from glasses-app/src/session/model.ts by glasses-rokid/tools/g2-copy.mjs. Don't edit: change the
// original, then run `npm run sync-g2`. lib/g2-sync.test.ts checks the copy still matches.
// G11–G12: the session/cue state machine. Every input (Adhvik's messages,
// teammate notes, wearer gestures, capture/link health) goes through here and
// changes SessionState; the lens view is deriveView(state). No SDK, no DOM,
// no timers: time is passed in, so every rule is unit-testable.
//
// The PRD display rules this implements (numbers match the G12 card and
// docs/contract.md §6):
//  1. Cues prepared during speech wait; they show at pause_start.
//  2. A shown cue stays through speech; only cue_clear or the wearer removes it.
//  3. Stale guard: an older turn, an older source revision, a removed source or
//     a pause that is over can never put a cue on the lens.
//  4. A cue hidden by the wearer stays hidden for the rest of that pause, even
//     if a cue_update arrives.
//  5. A later pause may show the idea again, but an identical cue (same label
//     and text) waits out a cooldown after it was last visible.
//  6. Teammate notes wait for a pause, show without an AI cue, fill only the
//     teammate line, dedupe by note_id, newest revision wins.
//  7. Timing and handoff cues use the status line, never the main line.
//  8. note_spoken clears the teammate line.
import type { AdhvikToAbhi, CueShow, CueUpdate, TeammateNote } from './events.ts'
import type { LensView } from '../view.ts'
import { deriveView, visibleMainCue, visibleNote, visibleStatusCue } from './derive.ts'
import { initialState, isVisibleCue } from './state.ts'
import type { CueRecord, LinkState, NoteRecord, SessionState } from './state.ts'

export const REPEAT_COOLDOWN_MS = 30_000
/** A pause_start this far behind our audio clock is over by now (G17): after
 *  an outage, Adhvik's backlog must not open a pause and show its cues. */
export const LATE_PAUSE_MS = 2500
const MAX_CLOSED_PAUSES = 50
const MAX_RECORDS = 300
const MAX_HIDDEN = 20

/** What happened, for logs, the dev panel and ui_feedback. */
export interface Change {
  type: 'phase' | 'held' | 'shown' | 'updated' | 'hidden' | 'dismissed' | 'recalled' | 'cleared' | 'stale' | 'requeued' | 'ignored' | 'pause'
  target: 'session' | 'pause' | 'cue' | 'note'
  id?: string
  detail?: string
}

export interface SessionModelOptions {
  wearerPresenterId?: string | null
  cooldownMs?: number
}

const cueKey = (label: string, text: string) => `${label}\u0000${text}`.toLowerCase().replace(/\s+/g, ' ').trim()

export class SessionModel {
  state: SessionState
  cooldownMs: number

  constructor(opts: SessionModelOptions = {}) {
    this.state = initialState(opts.wearerPresenterId ?? null)
    this.cooldownMs = opts.cooldownMs ?? REPEAT_COOLDOWN_MS
  }

  view(): LensView {
    return deriveView(this.state)
  }

  /** Deep copy of the state, e.g. to persist it (G16) or assert on it. */
  snapshot(): SessionState {
    return structuredClone(this.state)
  }

  // ---- lifecycle -------------------------------------------------------------

  /** Start pressed: a fresh session that waits for speech. */
  start(sessionId: string): Change[] {
    const keep = this.state
    this.state = {
      ...initialState(keep.wearer_presenter_id),
      sources: keep.sources,
      link: keep.link,
      capture: 'ok',
      phase: 'armed',
      session_id: sessionId,
    }
    return [{ type: 'phase', target: 'session', id: sessionId, detail: 'armed' }]
  }

  /** End pressed. A second End changes nothing. */
  end(atMs: number): Change[] {
    const s = this.state
    if (s.phase !== 'armed' && s.phase !== 'live') return []
    if (s.open_pause) this.closePause(atMs)
    s.phase = 'ended'
    return [{ type: 'phase', target: 'session', id: s.session_id ?? undefined, detail: 'ended' }]
  }

  /** After an app restart mid-session (G16): continue from a persisted
   *  snapshot. Messages may have been missed while the app was down (a
   *  cue_clear, a pause_end), so no cue is trusted: everything that was
   *  waiting, shown or hidden becomes stale and the lens starts clean. Teammate
   *  notes stay (they're ours); the open pause is over. */
  restore(snapshot: SessionState, nowMs: number): Change[] {
    const out: Change[] = []
    const keep = this.state
    this.state = { ...structuredClone(snapshot), link: keep.link, capture: 'ok' }
    const s = this.state
    if (s.open_pause) this.closePause(s.open_pause.start_ms)
    for (const c of s.cues) if (this.isLive(c)) this.makeStale(c, 'app restarted; may have missed updates', nowMs, out)
    s.hidden = s.hidden.filter(h => h.kind === 'note')
    s.last_dismiss = null
    for (const n of s.notes) if (n.delivery === 'shown') n.delivery = 'queued'
    out.push({ type: 'phase', target: 'session', id: s.session_id ?? undefined, detail: `restored (${s.phase})` })
    return out
  }

  setCapture(capture: SessionState['capture']) {
    this.state.capture = capture
  }

  setLink(link: LinkState) {
    this.state.link = link
  }

  setWearer(presenterId: string | null) {
    this.state.wearer_presenter_id = presenterId
  }

  /** Latest source revisions from prep. Cues citing an older revision or a
   *  removed source become stale at once, even if they are on the lens. */
  setSources(sources: Record<string, { revision: number; removed?: boolean }>, nowMs: number): Change[] {
    for (const [id, v] of Object.entries(sources)) this.state.sources[id] = { revision: v.revision, removed: !!v.removed }
    const out: Change[] = []
    for (const c of this.state.cues) {
      if (c.state === 'cleared' || c.state === 'stale') continue
      const why = this.sourceProblem(c)
      if (why) this.makeStale(c, why, nowMs, out)
    }
    this.promoteIfPaused(nowMs, out)
    return out
  }

  // ---- inbound ---------------------------------------------------------------

  /** `audioMs` = the app's current position on the audio timeline (ms since
   *  Start); when given, pauses that are already over are not opened. */
  receive(m: AdhvikToAbhi, nowMs: number, audioMs: number | undefined): Change[] {
    const s = this.state
    const out: Change[] = []
    if ('session_id' in m && m.session_id !== s.session_id) return [{ type: 'ignored', target: 'session', detail: `${m.type} for another session` }]
    if (s.phase !== 'armed' && s.phase !== 'live') return [{ type: 'ignored', target: 'session', detail: `${m.type} while ${s.phase}` }]
    if ('simulated' in m && m.simulated) s.sim = true

    switch (m.type) {
      case 'transcript_update':
        this.goLive(out)
        this.advanceTurn(m.turn_id, nowMs, out)
        return out
      case 'pause_start': {
        // Adhvik only reports a pause after meaningful speech, so it also means live.
        this.goLive(out)
        if (s.open_pause) this.closePause(m.at_ms)
        this.advanceTurn(m.turn_id, nowMs, out)
        if (audioMs !== undefined && audioMs - m.at_ms > LATE_PAUSE_MS) {
          // The pause happened, but long ago (backlog after an outage). Apply
          // what it implies (older turns are done) without showing anything.
          s.pauses.push({ pause_id: m.pause_id, turn_id: m.turn_id, start_ms: m.at_ms, end_ms: m.at_ms, shown: [], dismissed: [] })
          if (s.pauses.length > MAX_CLOSED_PAUSES) s.pauses.shift()
          out.push({ type: 'ignored', target: 'pause', id: m.pause_id, detail: `late by ${Math.round(audioMs - m.at_ms)} ms, not opened` })
          for (const c of s.cues) {
            if (!this.isLive(c)) continue
            if (c.line === 'main' && c.turn_id < s.turn) this.makeStale(c, `older turn ${c.turn_id} < ${s.turn}`, nowMs, out)
            else if (c.state === 'pending' && c.pause_id === m.pause_id) this.makeStale(c, `its pause ${m.pause_id} is over`, nowMs, out)
          }
          return out
        }
        s.open_pause = { pause_id: m.pause_id, turn_id: m.turn_id, start_ms: m.at_ms, end_ms: null, shown: [], dismissed: [] }
        out.push({ type: 'pause', target: 'pause', id: m.pause_id, detail: `start (turn ${m.turn_id})` })
        // Rule 3: anything from an older turn can't be needed now, including
        // what is on the lens. (Timing/handoff cues are about the whole talk.)
        for (const c of s.cues) if (c.line === 'main' && c.turn_id < s.turn && this.isLive(c)) this.makeStale(c, `older turn ${c.turn_id} < ${s.turn}`, nowMs, out)
        this.promote(nowMs, out)
        return out
      }
      case 'pause_end': {
        if (s.open_pause?.pause_id !== m.pause_id) return [{ type: 'ignored', target: 'pause', id: m.pause_id, detail: 'not the open pause' }]
        this.closePause(m.at_ms)
        out.push({ type: 'pause', target: 'pause', id: m.pause_id, detail: 'end' })
        // A cue for one specific pause has missed its moment.
        for (const c of s.cues) if (c.state === 'pending' && c.pause_id === m.pause_id) this.makeStale(c, 'its pause ended', nowMs, out)
        return out
      }
      case 'cue_show':
      case 'cue_update':
        this.upsertCue(m, nowMs, out)
        return out
      case 'cue_clear': {
        const c = s.cues.find(x => x.cue_id === m.cue_id)
        if (!c || c.state === 'cleared' || c.state === 'stale') return [{ type: 'ignored', target: 'cue', id: m.cue_id, detail: 'clear for unknown or finished cue' }]
        this.finishCue(c, 'cleared', m.reason, nowMs, out)
        this.promoteIfPaused(nowMs, out)
        return out
      }
      case 'note_spoken': {
        const n = s.notes.find(x => x.note_id === m.note_id)
        if (!n || n.delivery === 'spoken' || n.delivery === 'withdrawn') return [{ type: 'ignored', target: 'note', id: m.note_id, detail: 'spoken for unknown or finished note' }]
        this.finishNote(n, 'spoken', nowMs, out)
        this.promoteIfPaused(nowMs, out)
        return out
      }
      case 'service_status':
        s.service = m.state
        return out
      default:
        // prep_result, conflicts, session_review: phone screens, not the lens.
        return out
    }
  }

  /** A teammate note from Telegram (or the fake gateway). */
  receiveNote(n: TeammateNote, nowMs: number): Change[] {
    const s = this.state
    const out: Change[] = []
    if (n.session_id !== s.session_id) return [{ type: 'ignored', target: 'note', id: n.note_id, detail: 'note for another session' }]
    if (s.phase !== 'armed' && s.phase !== 'live') return [{ type: 'ignored', target: 'note', id: n.note_id, detail: `note while ${s.phase}` }]
    if (s.wearer_presenter_id && n.recipient_presenter_id !== s.wearer_presenter_id)
      return [{ type: 'ignored', target: 'note', id: n.note_id, detail: `for ${n.recipient_presenter_id}` }]

    const existing = s.notes.find(x => x.note_id === n.note_id)
    if (!existing) {
      s.notes.push({
        note_id: n.note_id,
        revision: n.revision,
        sender: n.sender.name,
        sender_presenter_id: n.sender.presenter_id ?? null,
        text: n.text,
        delivery: 'queued',
        seq: this.tick(),
        shown_seq: null,
        dismissed_in_pause: null,
      })
      out.push({ type: 'held', target: 'note', id: n.note_id })
      this.promoteIfPaused(nowMs, out)
      this.prune()
      return out
    }
    // Rule 6: newest revision wins; replays and older edits are ignored.
    if (n.revision <= existing.revision) return [{ type: 'ignored', target: 'note', id: n.note_id, detail: `revision ${n.revision} ≤ ${existing.revision}` }]
    if (existing.delivery === 'spoken' || existing.delivery === 'withdrawn') return [{ type: 'ignored', target: 'note', id: n.note_id, detail: `edit after ${existing.delivery}` }]
    existing.revision = n.revision
    existing.text = n.text
    if (existing.delivery === 'dismissed') this.reconsiderHidden(existing, out, 'note')
    else out.push({ type: 'updated', target: 'note', id: n.note_id, detail: existing.delivery })
    this.promoteIfPaused(nowMs, out)
    return out
  }

  withdrawNote(noteId: string, nowMs: number): Change[] {
    const n = this.state.notes.find(x => x.note_id === noteId)
    if (!n || n.delivery === 'spoken' || n.delivery === 'withdrawn') return []
    const out: Change[] = []
    this.finishNote(n, 'withdrawn', nowMs, out)
    this.promoteIfPaused(nowMs, out)
    return out
  }

  // ---- wearer ----------------------------------------------------------------

  /** Single tap: hide the focused line (the AI cue first, then the teammate
   *  line). UI only: it never means the cue was spoken. */
  dismiss(nowMs: number): Change[] {
    const s = this.state
    if (s.phase !== 'live' && s.phase !== 'armed') return []
    const pauseId = s.open_pause?.pause_id ?? null
    const cue = visibleMainCue(s)
    if (cue) {
      const key = cueKey(cue.label, cue.text)
      s.last_dismiss = { kind: 'cue', id: cue.cue_id, at_ms: nowMs, prev_state: cue.state as 'shown' | 'recalled', prev_last_visible: s.last_visible[key] ?? null }
      this.hideCue(cue, pauseId, nowMs)
      return [{ type: 'dismissed', target: 'cue', id: cue.cue_id, detail: pauseId ?? 'during speech' }]
    }
    const note = visibleNote(s)
    if (note) {
      s.last_dismiss = { kind: 'note', id: note.note_id, at_ms: nowMs, prev_state: 'shown', prev_last_visible: null }
      this.hideNote(note, pauseId, nowMs)
      return [{ type: 'dismissed', target: 'note', id: note.note_id, detail: pauseId ?? 'during speech' }]
    }
    return [{ type: 'ignored', target: 'session', detail: 'tap with nothing to hide' }]
  }

  /** Undo the latest tap if it happened within `withinMs`: hardware that sends
   *  a click before a double tap must not make a double tap hide something
   *  first (G14 "one intent"). Puts the item back exactly as it was. */
  undoLastDismiss(nowMs: number, withinMs: number): Change[] {
    const s = this.state
    const d = s.last_dismiss
    s.last_dismiss = null
    if (!d || nowMs - d.at_ms > withinMs) return []
    const unhide = () => {
      s.hidden = s.hidden.filter(h => !(h.kind === d.kind && h.id === d.id))
      if (s.open_pause) s.open_pause.dismissed = s.open_pause.dismissed.filter(x => x !== d.id)
    }
    if (d.kind === 'cue') {
      const c = s.cues.find(x => x.cue_id === d.id)
      if (!c || c.state !== 'dismissed') return []
      const current = c.line === 'main' ? visibleMainCue(s) : visibleStatusCue(s)
      if (current) return [] // something else took the line meanwhile; leave it
      unhide()
      c.state = d.prev_state
      c.dismissed_in_pause = null
      const key = cueKey(c.label, c.text)
      if (d.prev_last_visible === null) delete s.last_visible[key]
      else s.last_visible[key] = d.prev_last_visible
      return [{ type: 'recalled', target: 'cue', id: c.cue_id, detail: 'tap undone (part of a double tap)' }]
    }
    const n = s.notes.find(x => x.note_id === d.id)
    if (!n || n.delivery !== 'dismissed' || visibleNote(s)) return []
    unhide()
    n.delivery = 'shown'
    n.dismissed_in_pause = null
    return [{ type: 'recalled', target: 'note', id: n.note_id, detail: 'tap undone (part of a double tap)' }]
  }

  /** Double tap: bring back the most recently hidden item that is still
   *  relevant (not cleared or spoken, sources current, not an older turn).
   *  Whatever it replaces on that line is hidden, so a second double tap
   *  swaps back. Shows the newest text if it was updated while hidden. */
  recall(nowMs: number): Change[] {
    const s = this.state
    if (s.phase !== 'live' && s.phase !== 'armed') return []
    const pauseId = s.open_pause?.pause_id ?? null
    while (s.hidden.length) {
      const entry = s.hidden.pop()!
      if (entry.kind === 'cue') {
        const c = s.cues.find(x => x.cue_id === entry.id)
        if (!c || c.state !== 'dismissed') continue
        if (this.sourceProblem(c) || (c.line === 'main' && c.turn_id < s.turn)) continue
        const current = c.line === 'main' ? visibleMainCue(s) : visibleStatusCue(s)
        if (current) this.hideCue(current, pauseId, nowMs)
        c.state = 'recalled'
        c.shown_seq = this.tick()
        c.dismissed_in_pause = null
        s.open_pause?.shown.push(c.cue_id)
        return [{ type: 'recalled', target: 'cue', id: c.cue_id, detail: current ? `swapped with ${current.cue_id}` : undefined }]
      }
      const n = s.notes.find(x => x.note_id === entry.id)
      if (!n || n.delivery !== 'dismissed') continue
      const current = visibleNote(s)
      if (current) this.hideNote(current, pauseId, nowMs)
      n.delivery = 'shown'
      n.shown_seq = this.tick()
      n.dismissed_in_pause = null
      s.open_pause?.shown.push(n.note_id)
      return [{ type: 'recalled', target: 'note', id: n.note_id, detail: current ? `swapped with ${current.note_id}` : undefined }]
    }
    return [{ type: 'ignored', target: 'session', detail: 'nothing to recall' }]
  }

  // ---- cue rules -------------------------------------------------------------

  upsertCue(m: CueShow | CueUpdate, nowMs: number, out: Change[]) {
    const s = this.state
    const existing = s.cues.find(x => x.cue_id === m.cue_id)
    const forSomeoneElse = !!s.wearer_presenter_id && m.recipient_presenter_id !== s.wearer_presenter_id

    if (!existing) {
      if (forSomeoneElse) return void out.push({ type: 'ignored', target: 'cue', id: m.cue_id, detail: `for ${m.recipient_presenter_id}` })
      const line = m.kind === 'timing' || m.kind === 'handoff' ? 'status' : 'main'
      const c: CueRecord = {
        cue_id: m.cue_id,
        kind: m.kind,
        origin: m.kind === 'timing' ? 'timing' : m.kind === 'handoff' ? 'handoff' : 'ai',
        line,
        label: m.label,
        text: m.text,
        sources: m.sources,
        source_ref: m.sources[0]?.ref ?? null,
        source_revision: m.sources[0]?.revision ?? null,
        turn_id: m.turn_id,
        pause_id: m.pause_id ?? null,
        priority: m.priority,
        recipient_presenter_id: m.recipient_presenter_id,
        simulated: !!m.simulated,
        state: 'pending',
        reason: null,
        seq: this.tick(),
        shown_seq: null,
        dismissed_in_pause: null,
      }
      s.cues.push(c)
      const why = this.staleReason(c)
      if (why) {
        c.state = 'stale'
        c.reason = why
        out.push({ type: 'stale', target: 'cue', id: c.cue_id, detail: why })
      } else {
        out.push({ type: 'held', target: 'cue', id: c.cue_id, detail: s.open_pause ? 'pause open' : 'waiting for a pause' })
        this.promoteIfPaused(nowMs, out)
      }
      this.prune()
      return
    }

    if (existing.state === 'cleared' || existing.state === 'stale')
      return void out.push({ type: 'ignored', target: 'cue', id: m.cue_id, detail: `${m.type} after ${existing.state}` })
    if (forSomeoneElse) {
      this.finishCue(existing, 'cleared', `now for ${m.recipient_presenter_id}`, nowMs, out)
      return this.promoteIfPaused(nowMs, out)
    }

    Object.assign(existing, {
      label: m.label,
      text: m.text,
      sources: m.sources,
      source_ref: m.sources[0]?.ref ?? null,
      source_revision: m.sources[0]?.revision ?? null,
      turn_id: m.turn_id,
      pause_id: m.pause_id ?? existing.pause_id,
      priority: m.priority,
    })
    const why = this.staleReason(existing)
    if (why) {
      this.makeStale(existing, why, nowMs, out)
      return this.promoteIfPaused(nowMs, out)
    }
    if (existing.state === 'dismissed') this.reconsiderHidden(existing, out, 'cue')
    else out.push({ type: 'updated', target: 'cue', id: existing.cue_id, detail: existing.state })
    this.promoteIfPaused(nowMs, out)
  }

  /** An update for something the wearer hid. Rule 4: in the same pause it
   *  stays hidden (with the new text, for recall). Rule 5: later, it is a new
   *  chance to show the idea, so it waits for the next pause like any cue. */
  reconsiderHidden(item: CueRecord | NoteRecord, out: Change[], target: 'cue' | 'note') {
    const id = 'cue_id' in item ? item.cue_id : item.note_id
    const open = this.state.open_pause
    if (item.dismissed_in_pause !== null && open?.pause_id === item.dismissed_in_pause) {
      out.push({ type: 'updated', target, id, detail: 'stays hidden this pause' })
      return
    }
    if ('cue_id' in item) item.state = 'pending'
    else item.delivery = 'queued'
    item.dismissed_in_pause = null
    out.push({ type: 'requeued', target, id, detail: 'updated after the pause it was hidden in' })
  }

  /** Why a cue can't be shown, or null. */
  staleReason(c: CueRecord): string | null {
    const s = this.state
    if (c.line === 'main' && c.turn_id < s.turn) return `older turn ${c.turn_id} < ${s.turn}`
    if (c.pause_id && s.pauses.some(p => p.pause_id === c.pause_id)) return `its pause ${c.pause_id} is over`
    return this.sourceProblem(c)
  }

  sourceProblem(c: CueRecord): string | null {
    for (const src of c.sources) {
      const known = this.state.sources[src.source_id]
      if (!known) continue
      if (known.removed) return `source ${src.source_id} removed`
      if (src.revision < known.revision) return `source ${src.source_id} revision ${src.revision} < ${known.revision}`
    }
    return null
  }

  eligible(c: CueRecord, nowMs: number): boolean {
    const s = this.state
    if (c.state !== 'pending') return false
    if (this.staleReason(c)) return false
    if (c.pause_id && c.pause_id !== s.open_pause?.pause_id) return false
    // Rule 5: the same label + text was on the lens recently, or is now.
    const key = cueKey(c.label, c.text)
    if (s.cues.some(x => x !== c && isVisibleCue(x) && cueKey(x.label, x.text) === key)) return false
    const last = s.last_visible[key]
    return last === undefined || nowMs - last >= this.cooldownMs
  }

  promoteIfPaused(nowMs: number, out: Change[]) {
    if (this.state.open_pause) this.promote(nowMs, out)
  }

  /** Fill each line during a pause. Only called while a pause is open (rule 1). */
  promote(nowMs: number, out: Change[]) {
    const s = this.state
    const pending = s.cues.filter(c => this.eligible(c, nowMs))

    // Main line: highest priority, then newest. A shown cue stays unless the
    // newcomer is from a newer turn or has strictly higher priority (rule 2:
    // speech never removes it; contract §6.6: higher priority wins). The
    // displaced cue waits again for a later pause.
    const best = pending.filter(c => c.line === 'main').sort((a, b) => b.priority - a.priority || b.seq - a.seq)[0]
    const current = visibleMainCue(s)
    if (best && (!current || best.turn_id > current.turn_id || best.priority > current.priority)) {
      if (current) {
        this.leaveLens(current, nowMs)
        current.state = 'pending'
        out.push({ type: 'requeued', target: 'cue', id: current.cue_id, detail: `displaced by ${best.cue_id}` })
      }
      this.showCue(best, out)
    }

    // Status line: the newest timing/handoff cue replaces older ones.
    const statuses = pending.filter(c => c.line === 'status').sort((a, b) => b.seq - a.seq)
    const shownStatus = visibleStatusCue(s)
    if (statuses.length && (!shownStatus || statuses[0].seq > shownStatus.seq)) {
      if (shownStatus) this.finishCue(shownStatus, 'cleared', `replaced by ${statuses[0].cue_id}`, nowMs, out)
      for (const older of statuses.slice(1)) this.finishCue(older, 'cleared', `replaced by ${statuses[0].cue_id}`, nowMs, out)
      this.showCue(statuses[0], out)
    }

    // Teammate line: the newest waiting note shows. A note nobody has seen yet
    // also beats one already read in an earlier pause, so a steady stream of
    // notes can't starve an older one until it expires (T12). A note shown in
    // this pause stays unless a newer one arrives. Never touches the main line
    // (rule 6).
    const waiting = s.notes.filter(n => n.delivery === 'queued').sort((a, b) => b.seq - a.seq)
    const unseen = waiting.find(n => n.shown_seq === null)
    const shownNote = visibleNote(s)
    const readEarlier = !!shownNote && !s.open_pause?.shown.includes(shownNote.note_id)
    const queued = !shownNote ? (unseen ?? waiting[0]) : unseen && (unseen.seq > shownNote.seq || readEarlier) ? unseen : undefined
    if (queued) {
      if (shownNote) {
        shownNote.delivery = 'queued'
        out.push({ type: 'requeued', target: 'note', id: shownNote.note_id, detail: `${queued.seq > shownNote.seq ? 'newer' : 'unseen'} note ${queued.note_id}` })
      }
      queued.delivery = 'shown'
      queued.shown_seq = this.tick()
      s.open_pause?.shown.push(queued.note_id)
      out.push({ type: 'shown', target: 'note', id: queued.note_id })
    }
  }

  showCue(c: CueRecord, out: Change[]) {
    c.state = 'shown'
    c.shown_seq = this.tick()
    this.state.open_pause?.shown.push(c.cue_id)
    out.push({ type: 'shown', target: 'cue', id: c.cue_id, detail: c.line })
  }

  hideCue(c: CueRecord, pauseId: string | null, nowMs: number) {
    this.leaveLens(c, nowMs)
    c.state = 'dismissed'
    c.dismissed_in_pause = pauseId
    this.pushHidden('cue', c.cue_id)
    this.state.open_pause?.dismissed.push(c.cue_id)
  }

  hideNote(n: NoteRecord, pauseId: string | null, _nowMs: number) {
    n.delivery = 'dismissed'
    n.dismissed_in_pause = pauseId
    this.pushHidden('note', n.note_id)
    this.state.open_pause?.dismissed.push(n.note_id)
  }

  pushHidden(kind: 'cue' | 'note', id: string) {
    const h = this.state.hidden.filter(x => !(x.kind === kind && x.id === id))
    h.push({ kind, id })
    this.state.hidden = h.slice(-MAX_HIDDEN)
  }

  /** Remember when a cue's text was last on the lens (rule 5 cooldown). */
  leaveLens(c: CueRecord, nowMs: number) {
    if (isVisibleCue(c)) this.state.last_visible[cueKey(c.label, c.text)] = nowMs
  }

  finishCue(c: CueRecord, state: 'cleared' | 'stale', reason: string, nowMs: number, out: Change[]) {
    this.leaveLens(c, nowMs)
    c.state = state
    c.reason = reason
    out.push({ type: state, target: 'cue', id: c.cue_id, detail: reason })
  }

  makeStale(c: CueRecord, reason: string, nowMs: number, out: Change[]) {
    this.finishCue(c, 'stale', reason, nowMs, out)
  }

  finishNote(n: NoteRecord, delivery: 'spoken' | 'withdrawn', _nowMs: number, out: Change[]) {
    n.delivery = delivery
    out.push({ type: 'cleared', target: 'note', id: n.note_id, detail: delivery })
  }

  isLive(c: CueRecord) {
    return c.state === 'pending' || c.state === 'shown' || c.state === 'recalled' || c.state === 'dismissed'
  }

  // ---- bookkeeping -----------------------------------------------------------

  goLive(out: Change[]) {
    if (this.state.phase !== 'armed') return
    this.state.phase = 'live'
    out.push({ type: 'phase', target: 'session', id: this.state.session_id ?? undefined, detail: 'live' })
  }

  /** A newer turn retires waiting cues from older turns (rule 3). Cues on the
   *  lens stay until the next pause, since speech alone never removes them. */
  advanceTurn(turn: number, nowMs: number, out: Change[]) {
    const s = this.state
    if (turn <= s.turn) return
    s.turn = turn
    for (const c of s.cues) if (c.line === 'main' && c.state === 'pending' && c.turn_id < turn) this.makeStale(c, `older turn ${c.turn_id} < ${turn}`, nowMs, out)
  }

  closePause(atMs: number) {
    const s = this.state
    if (!s.open_pause) return
    s.open_pause.end_ms = atMs
    s.pauses.push(s.open_pause)
    if (s.pauses.length > MAX_CLOSED_PAUSES) s.pauses.shift()
    s.open_pause = null
  }

  tick(): number {
    this.state.counter += 1
    return this.state.counter
  }

  /** Keep memory bounded in a long talk: drop the oldest finished records. */
  prune() {
    const s = this.state
    if (s.cues.length > MAX_RECORDS) {
      const drop = s.cues.length - MAX_RECORDS
      let removed = 0
      s.cues = s.cues.filter(c => (removed < drop && (c.state === 'cleared' || c.state === 'stale') ? (removed++, false) : true))
    }
    if (s.notes.length > MAX_RECORDS) {
      const drop = s.notes.length - MAX_RECORDS
      let removed = 0
      s.notes = s.notes.filter(n => (removed < drop && (n.delivery === 'spoken' || n.delivery === 'withdrawn') ? (removed++, false) : true))
    }
  }
}
