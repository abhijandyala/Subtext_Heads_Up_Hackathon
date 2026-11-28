// P12: "Save to Notion" (PRD p.27, the AI Assistants & Work track), only when the speaker presses it.
// The integration token stays on this service (NOTION_TOKEN); pages go under one page the speaker
// shared with the integration (NOTION_PARENT_PAGE_ID). Notion API 2026-03-11: POST /v1/pages with
// up to 100 blocks, then PATCH /v1/blocks/{id}/children for the rest; 2000 characters per text.

export const NOTION_VERSION = '2026-03-11'
export interface NotionConfig {
  token: string
  parentPageId: string
  /** Tests point this at a fake. */
  apiRoot?: string
}
type Block = Record<string, unknown>

export class NotionError extends Error {}

/** A page ID from what people paste: a Notion link (with or without ?pvs=…), a dashed UUID or the bare ID. */
export function notionPageId(input: string): string {
  const s = input.trim().split(/[?#]/)[0].replace(/-/g, '')
  return /([0-9a-f]{32})$/i.exec(s)?.[1] ?? input.trim()
}

/** Rich text, split into Notion's 2000-character pieces (at most 100 per block). */
const rich = (s: string) => {
  const out: Array<Record<string, unknown>> = []
  for (let i = 0; i < s.length && out.length < 100; i += 2000) out.push({ type: 'text', text: { content: s.slice(i, i + 2000) } })
  return out.length ? out : [{ type: 'text', text: { content: '' } }]
}
const block = (type: string, s: string): Block => ({ object: 'block', type, [type]: { rich_text: rich(s) } })
export const h2 = (s: string) => block('heading_2', s)
export const p = (s: string) => block('paragraph', s)
export const li = (s: string) => block('bulleted_list_item', s)

/** Create a page under the configured parent; returns its URL. Long pages are appended in batches. */
export async function createPage(cfg: NotionConfig, title: string, blocks: Block[]): Promise<{ id: string; url: string }> {
  const root = (cfg.apiRoot ?? 'https://api.notion.com').replace(/\/$/, '')
  const call = async (method: string, path: string, body: unknown) => {
    const res = await fetch(`${root}${path}`, {
      method,
      headers: { authorization: `Bearer ${cfg.token}`, 'notion-version': NOTION_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    if (!res) throw new NotionError('Notion didn’t answer. Check this laptop’s connection.')
    const json = (await res.json().catch(() => ({}))) as Record<string, any>
    if (res.status === 401) throw new NotionError('Notion refused the token. Check NOTION_TOKEN in notes-service/.env.')
    if (res.status === 404 || res.status === 403) throw new NotionError('Notion can’t see the parent page. Share it with the integration (••• → Connections), and check NOTION_PARENT_PAGE_ID.')
    if (!res.ok) throw new NotionError(`Notion said ${res.status}${json.message ? `: ${String(json.message).slice(0, 160)}` : ''}`)
    return json
  }
  const page = await call('POST', '/v1/pages', {
    parent: { type: 'page_id', page_id: cfg.parentPageId },
    properties: { title: { title: rich(title.slice(0, 2000)) } },
    children: blocks.slice(0, 100),
  })
  for (let i = 100; i < blocks.length; i += 100) await call('PATCH', `/v1/blocks/${page.id}/children`, { children: blocks.slice(i, i + 100) })
  return { id: String(page.id), url: String(page.url ?? '') }
}

const clock = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`
const WHO: Record<string, string> = { wearer: 'You', other: 'Someone else', uncertain: 'Not sure who' }
interface ReviewItem { text: string; at_ms?: number }

/** The session review as a page: what went well, questions, what was missed, pacing, notes, the transcript. */
export function debriefBlocks(review: Record<string, any>, notes: Array<{ sender_name: string; text: string; state: string }>): Block[] {
  const r = (review.review ?? {}) as Record<string, ReviewItem[] | Array<Record<string, any>>>
  const items = (title: string, list: ReviewItem[] | undefined, empty: string) => [h2(title), ...(list?.length ? list.map(i => li(`${i.at_ms !== undefined ? `${clock(i.at_ms)} · ` : ''}${i.text}`)) : [p(empty)])]
  const pacing = (r.pacing ?? []) as Array<{ title: string; planned_s?: number; actual_s: number }>
  const gaps = (review.gaps ?? []) as Array<{ from_ms: number; to_ms: number; reason: string }>
  const lines = (review.transcript ?? []) as Array<{ start_ms: number; speaker: string; text: string }>
  return [
    ...items('What went well', r.strengths as ReviewItem[], 'Nothing listed.'),
    ...items('Questions answered', r.answered_questions as ReviewItem[], 'None.'),
    ...items('Questions still open', r.open_questions as ReviewItem[], 'None.'),
    ...items('Points you didn’t reach', r.missed_points as ReviewItem[], 'None: everything was covered.'),
    h2('Pacing'),
    ...(pacing.length ? pacing.map(x => li(`${x.title}: ${clock(x.actual_s * 1000)}${x.planned_s ? ` of ${clock(x.planned_s * 1000)} planned` : ''}`)) : [p('No pacing.')]),
    h2('Teammates’ notes'),
    ...(notes.length ? notes.map(n => li(`${n.sender_name}: ${n.text} (${n.state})`)) : [p('No notes from teammates.')]),
    h2('Transcript'),
    ...(gaps.length ? [p(`Audio missing: ${gaps.map(g => `${clock(g.from_ms)}–${clock(g.to_ms)}`).join(', ')}. Not filled in from your material.`)] : []),
    ...lines.map(l => p(`${clock(l.start_ms)} · ${WHO[l.speaker] ?? l.speaker} · ${l.text}`)),
  ]
}

/** The talk's decided facts (conflicts and fixed points) as a page. */
export function factsBlocks(facts: Array<{ what: string; decision: string; where: string }>): Block[] {
  return [h2('Decided facts'), ...(facts.length ? facts.map(f => li(`${f.what}: ${f.decision} (${f.where})`)) : [p('Nothing decided yet.')]), p('Saved from Speaking Cues. These decisions take priority over every source for this talk.')]
}
