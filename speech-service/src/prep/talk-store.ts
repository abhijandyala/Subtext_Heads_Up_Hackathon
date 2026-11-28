// Holds one talk's prep state and rebuilds the outline when anything changes.
// The heuristic result is published at once; a model (OpenAI or Claude) result replaces it when
// it arrives, if that source revision is still current.
import type { ConflictsReport, CorrectionConfirmed, PrepResult, SourceRemove, SourceUpsert, TalkUpsert } from '../contract'
import { CONTRACT_VERSION } from '../contract'
import { msgId } from '../ids'
import { assemble } from './assemble'
import { extractSourceHeuristic } from './extract-heuristic'
import { usableDetails, type Prepared, type RawPoint } from './model'

export type PrepMessage = TalkUpsert | SourceUpsert | SourceRemove | CorrectionConfirmed
export type Extractor = (source: SourceUpsert) => Promise<RawPoint[] | null>

export class TalkStore {
  talk?: TalkUpsert
  prepared: Prepared
  private sources = new Map<string, SourceUpsert>()
  private corrections: CorrectionConfirmed[] = []
  private raw = new Map<string, RawPoint[]>()
  private rawRevision = new Map<string, number>()
  private version = 0
  private listeners = new Set<(p: Prepared) => void>()
  private pending = new Set<Promise<void>>()

  constructor(
    readonly talk_id: string,
    private opts: { extractor?: Extractor; log?: (l: string) => void } = {},
  ) {
    this.prepared = this.rebuild(false)
  }

  onChange(cb: (p: Prepared) => void) {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }

  /** Resolves once any background model extraction has settled. */
  async settled() {
    while (this.pending.size) await Promise.all([...this.pending])
  }

  apply(msg: PrepMessage) {
    switch (msg.type) {
      case 'talk_upsert':
        this.talk = msg
        break
      case 'source_upsert': {
        const cur = this.sources.get(msg.source_id)
        if (cur && cur.revision > msg.revision) return // stale revision: ignore
        if (cur && cur.revision === msg.revision && JSON.stringify(cur.units) === JSON.stringify(msg.units)) return
        this.sources.set(msg.source_id, msg)
        this.raw.set(msg.source_id, extractSourceHeuristic(msg))
        this.rawRevision.set(msg.source_id, msg.revision)
        this.startModelExtraction(msg)
        break
      }
      case 'source_remove':
        this.sources.delete(msg.source_id)
        this.raw.delete(msg.source_id)
        this.rawRevision.delete(msg.source_id)
        break
      case 'correction_confirmed':
        if (this.corrections.some(c => c.correction_id === msg.correction_id)) return
        this.corrections.push(msg)
        break
    }
    this.rebuild()
  }

  private startModelExtraction(source: SourceUpsert) {
    if (!this.opts.extractor) return
    const job = this.opts.extractor(source).then(points => {
      if (!points) return
      if (this.sources.get(source.source_id)?.revision !== source.revision) return // superseded meanwhile
      this.raw.set(source.source_id, points)
      this.rebuild()
    })
    const tracked = job.catch(err => this.opts.log?.(`[prep] extractor error: ${String(err)}`)).finally(() => this.pending.delete(tracked))
    this.pending.add(tracked)
  }

  private rebuild(emit = true): Prepared {
    this.version += 1
    this.prepared = assemble({
      talk_id: this.talk_id,
      talk: this.talk,
      sources: [...this.sources.values()],
      raw: this.raw,
      corrections: this.corrections,
      version: this.version,
    })
    if (emit) for (const cb of this.listeners) cb(this.prepared)
    return this.prepared
  }
}

export function toPrepResult(p: Prepared): PrepResult {
  return {
    v: CONTRACT_VERSION,
    type: 'prep_result',
    msg_id: msgId(),
    talk_id: p.talk_id,
    basis: p.basis,
    sections: p.sections.map(s => ({
      section_id: s.section_id,
      title: s.title,
      presenter_id: s.presenter_id,
      est_duration_s: s.est_duration_s,
      points: s.points.map(pt => ({
        point_id: pt.point_id,
        summary: `${pt.label} · ${pt.summary}`,
        details: usableDetails(pt).map(d => d.text),
        sources: pt.sources,
      })),
    })),
    unreadable: p.unreadable,
  }
}

export function toConflicts(p: Prepared): ConflictsReport {
  return {
    v: CONTRACT_VERSION,
    type: 'conflicts',
    msg_id: msgId(),
    talk_id: p.talk_id,
    basis: p.basis,
    // Resolved conflicts drop out; the phone and bot show only open ones.
    conflicts: p.conflicts.filter(c => !c.resolution).map(c => ({ conflict_id: c.conflict_id, subject: c.subject, options: c.options.map(o => ({ value: o.value, source: o.source })) })),
  }
}
