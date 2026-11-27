// T10: the phone's HTTP API (section 3 calls it; `npm run invite` is the dev
// stand-in). It invites, lists and removes teammates, hands the glasses app a
// per-talk relay token, and shows a session's notes. No Telegram code needed.
//
// Auth: `Authorization: Bearer <owner token>` (the speaker's phone). CORS only
// for the configured app origins. /health stays open and holds no secrets.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Api } from 'grammy'
import { createInvite, inviteLink, INVITE_TTL_MS, removeTeammate } from './pairing.ts'
import type { Store } from './store.ts'

export const APP_TOKEN_TTL_MS = 12 * 60 * 60 * 1000
const MAX_BODY = 16 * 1024

export interface ApiOptions {
  store: Store
  api: Pick<Api, 'sendMessage'>
  ownerToken: string
  botUsername: () => string
  corsOrigins: string[]
  log: (line: string) => void
}

class HttpFail extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Returns true if it handled the request. */
export function phoneApi(opts: ApiOptions) {
  const { store, log } = opts
  const routes: Array<[string, RegExp, (m: RegExpMatchArray, body: Record<string, unknown>) => Promise<[number, unknown]> | [number, unknown]]> = [
    // Section 3 creates talks; until then the demo talk is seeded at boot.
    [
      'PUT',
      /^\/talks\/([\w.:-]{1,64})$/,
      (m, b) => {
        const title = str(b.title, 'title', 120)
        const presenters = Array.isArray(b.presenters) ? b.presenters : []
        // Presenter IDs are unique across talks: never move (or silently skip) one that belongs to another talk.
        for (const p of presenters as Array<Record<string, unknown>>) {
          const other = store.getPresenter(str(p.presenter_id, 'presenter_id', 64))
          if (other && other.talk_id !== m[1]) throw new HttpFail(409, `${other.presenter_id} already presents in ${other.talk_id}; presenter IDs are unique across talks`)
        }
        const talk = store.tx(() => {
          const t = store.upsertTalk(m[1], title)
          for (const p of presenters as Array<Record<string, unknown>>) {
            store.upsertPresenter({ presenter_id: str(p.presenter_id, 'presenter_id', 64), talk_id: t.talk_id, name: str(p.name, 'name', 40), wears_glasses: p.wears_glasses === true })
          }
          return t
        })
        return [200, { ...talk, presenters: store.listPresenters(talk.talk_id) }]
      },
    ],
    ['GET', /^\/talks\/([\w.:-]{1,64})$/, m => [200, { ...talkOr404(m[1]), presenters: store.listPresenters(m[1]) }]],
    [
      'POST',
      /^\/talks\/([\w.:-]{1,64})\/invites$/,
      (m, b) => {
        talkOr404(m[1])
        const recipient = str(b.recipient, 'recipient', 64)
        const minutes = b.minutes === undefined ? INVITE_TTL_MS / 60_000 : Number(b.minutes)
        if (!(minutes > 0 && minutes <= 60)) throw new HttpFail(400, 'minutes must be between 0 and 60')
        let invite
        try {
          invite = createInvite(store, { talk_id: m[1], recipient_presenter_id: recipient, display_name: b.name === undefined ? null : str(b.name, 'name', 40), ttlMs: minutes * 60_000 })
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : 'bad invite')
        }
        log(`[api] invite for ${m[1]} → ${recipient}`)
        return [201, { url: inviteLink(opts.botUsername(), invite.token), token: invite.token, expires_at: new Date(invite.expires_at).toISOString() }]
      },
    ],
    [
      'GET',
      /^\/talks\/([\w.:-]{1,64})\/teammates$/,
      m => {
        talkOr404(m[1])
        return [
          200,
          store.listPairings(m[1]).map(p => ({
            user: p.telegram_user_id,
            name: p.display_name,
            recipient_presenter_id: p.recipient_presenter_id,
            status: p.revoked_at === null ? 'active' : p.revoked_reason === 'blocked' ? 'blocked' : 'removed',
            paired_at: new Date(p.paired_at).toISOString(),
          })),
        ]
      },
    ],
    [
      'DELETE',
      /^\/talks\/([\w.:-]{1,64})\/teammates\/(\d{1,16})$/,
      async m => {
        talkOr404(m[1])
        const pairing = store.activePairing(Number(m[2]))
        if (!pairing || pairing.talk_id !== m[1]) throw new HttpFail(404, 'no active teammate with that id in this talk')
        await removeTeammate(opts.api, store, pairing.telegram_user_id)
        log(`[api] teammate ${m[2]} removed from ${m[1]}`)
        return [204, null]
      },
    ],
    [
      'POST',
      /^\/talks\/([\w.:-]{1,64})\/app-token$/,
      m => {
        talkOr404(m[1])
        const token = randomBytes(24).toString('base64url')
        const expires = store.issueAppToken(token, m[1], APP_TOKEN_TTL_MS)
        return [201, { app_token: token, expires_at: new Date(expires).toISOString() }]
      },
    ],
    [
      'GET',
      /^\/sessions\/([\w.:-]{1,64})\/notes$/,
      m => {
        const session = store.getSession(m[1])
        if (!session) throw new HttpFail(404, 'unknown session')
        return [
          200,
          {
            session: { ...session, started_at: iso(session.started_at), ended_at: session.ended_at === null ? null : iso(session.ended_at) },
            notes: store.listNotes(m[1]).map(n => ({
              note_id: n.note_id,
              sender: n.sender_name,
              recipient_presenter_id: n.recipient_presenter_id,
              revision: n.revision,
              text: n.text,
              state: n.state,
              created_at: iso(n.created_at),
              revisions: store.revisions(n.note_id).map(r => ({ revision: r.revision, text: r.text, at: iso(r.at) })),
              log: store.events(n.note_id).map(e => ({ revision: e.revision, state: e.state, source: e.source, at: iso(e.at) })),
            })),
          },
        ]
      },
    ],
    [
      'DELETE',
      /^\/sessions\/([\w.:-]{1,64})$/,
      m => {
        const r = store.deleteSession(m[1])
        if (r === 'unknown') throw new HttpFail(404, 'unknown session')
        if (r === 'live') throw new HttpFail(409, 'end the session first')
        log(`[api] session ${m[1]} deleted`)
        return [204, null]
      },
    ],
  ]

  function talkOr404(talkId: string) {
    const t = store.getTalk(talkId)
    if (!t) throw new HttpFail(404, 'unknown talk')
    return { ...t, created_at: iso(t.created_at) }
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = (req.url ?? '').split('?')[0]
    const matching = routes.filter(([, re]) => re.test(path))
    if (!matching.length) return false
    const origin = req.headers.origin
    if (origin && opts.corsOrigins.includes(origin)) {
      res.setHeader('access-control-allow-origin', origin)
      res.setHeader('vary', 'origin')
      res.setHeader('access-control-allow-headers', 'authorization, content-type')
      res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS')
    }
    if (req.method === 'OPTIONS') return void res.writeHead(origin && opts.corsOrigins.includes(origin) ? 204 : 403).end(), true
    const send = (status: number, body: unknown) => {
      if (status === 204) return void res.writeHead(204).end()
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    }
    try {
      if (origin && !opts.corsOrigins.includes(origin)) throw new HttpFail(403, 'origin not allowed')
      if (!bearerOk(req.headers.authorization, opts.ownerToken)) throw new HttpFail(401, 'missing or bad owner token')
      const route = matching.find(([method]) => method === req.method)
      if (!route) throw new HttpFail(405, 'method not allowed')
      const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {}
      const [status, out] = await route[2](path.match(route[1])!, body)
      send(status, out)
    } catch (err) {
      const status = err instanceof HttpFail ? err.status : 500
      if (status === 500) log(`[api] ${req.method} ${path} failed: ${err instanceof Error ? err.message : String(err)}`)
      send(status, { error: err instanceof HttpFail ? err.message : 'internal error' })
    }
    return true
  }
}

function bearerOk(header: string | undefined, token: string) {
  const given = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7) : '')
  const want = Buffer.from(token)
  return given.length === want.length && timingSafeEqual(given, want)
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new HttpFail(413, 'body too large')
    chunks.push(c as Buffer)
  }
  if (!size) return {}
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error()
    return v as Record<string, unknown>
  } catch {
    throw new HttpFail(400, 'body must be a JSON object')
  }
}

function str(v: unknown, name: string, max: number): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpFail(400, `${name} must be a string of 1–${max} characters`)
  return v.trim()
}

const iso = (ms: number) => new Date(ms).toISOString()
