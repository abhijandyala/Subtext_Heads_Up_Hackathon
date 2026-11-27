// The "invisible outline": the service's working memory for one talk.
import type { SourceRef } from '../contract'
import type { Quantity } from '../text/normalize'

/** One claim straight out of a source unit, before merging across sources. */
export interface RawPoint {
  source_id: string
  revision: number
  unit_ref: string
  unit_kind: 'slide' | 'page' | 'paragraph' | 'speaker_notes'
  /** Heading of the unit, if it had one ("Problem", "The ask"). */
  section_title?: string
  /** Short lens label, ≤ 4 words ("First customer"). */
  label: string
  summary: string
  excerpt: string
  details: RawDetail[]
  keywords: string[]
  priority: number
}

export interface RawDetail {
  /** Short lens text that keeps numbers, units and qualifiers ("48 hours", "$30/month"). */
  text: string
  quantity?: Quantity
  /** Normalized measure, used to find conflicts ("paying customers this month"). */
  subject?: string
  qualifier?: 'actual' | 'projected' | 'target' | 'other'
  excerpt: string
}

export type DetailStatus = 'approved' | 'conflicted' | 'excluded' | 'corrected'

export interface Detail extends RawDetail {
  detail_id: string
  source: SourceRef
  status: DetailStatus
}

export interface Point {
  point_id: string
  section_id: string
  label: string
  summary: string
  details: Detail[]
  keywords: string[]
  sources: SourceRef[]
  priority: number
  /** Global order across the talk. */
  order: number
}

export interface Section {
  section_id: string
  title: string
  presenter_id?: string
  est_duration_s: number
  order: number
  points: Point[]
  keywords: string[]
}

export interface Conflict {
  conflict_id: string
  subject: string
  options: Array<{ value: string; source: SourceRef; detail_ids: string[] }>
  /** Set once the speaker resolved it. */
  resolution?: { correction_id: string; kind: 'use_option' | 'custom_value' | 'exclude'; value?: string; author: string; confirmed_wall: string }
}

export interface Prepared {
  talk_id: string
  /** Bumped on every rebuild; live sessions compare it to notice corrections. */
  version: number
  basis: Array<{ source_id: string; revision: number }>
  sections: Section[]
  unreadable: SourceRef[]
  conflicts: Conflict[]
  time_limit_s?: number
  wearer_presenter_id?: string
  team: Array<{ presenter_id: string; name: string }>
  /** source_id → upload format, for lens labels ("DECK · SLIDE 4"). */
  source_formats: Record<string, string>
}

export const usableDetails = (p: Point) => p.details.filter(d => d.status === 'approved' || d.status === 'corrected')

export function allPoints(prepared: Prepared): Point[] {
  return prepared.sections.flatMap(s => s.points)
}
