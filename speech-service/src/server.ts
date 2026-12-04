// WebSocket + HTTP front door (contract §2).
// - WS (any path, e.g. /session): JSON text frames both ways, binary audio frames in.
// - Prep messages work on the same socket or via POST /v0/messages (handy for the Telegram bot backend).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import { aiEnabled, describeProvider } from './ai/provider'
import { configuredToken, isAuthorized, redactUrl, refusalReason, UNAUTHORIZED } from './auth'
import { describeLimits, RateWindow, resolveLimits, type Limits } from './limits'
import type { AbhiToAdhvik, AdhvikToAbhi } from './contract'
import { decodeAudioFrame, validateMessage } from './contract'
import { LiveSession } from './live/session'
import { modelSemanticMatcher } from './live/semantic'
import { talkKeyterms } from './live/keyterms'
import { DeepgramTranscriber, type ServiceState, type Transcriber } from './live/transcriber'
import { extractSourceModel } from './prep/extract-model'
import { interpretCorrection, transcribeClip } from './voice'
import { cachedExtractor, TalkStore, toConflicts, toPrepResult, type Extractor, type PrepMessage } from './prep/talk-store'

const PREP_TYPES = new Set(['talk_upsert', 'source_upsert', 'source_remove', 'correction_confirmed'])
const INBOUND = new Set(['talk_upsert', 'source_upsert', 'source_remove', 'correction_confirmed', 'session_start', 'capture_gap', 'capture_status', 'ui_feedback', 'teammate_note', 'teammate_note_withdrawn', 'teammate_handoff', 'session_end'])
const REATTACH_MS = 60_000
/** S7: an ended session (its transcript and review) is dropped from memory after this. A second
 *  End within it gets the same review back; the phone's copy lives in notes-service. */
const FORGET_MS = 10 * 60_000

export interface ServerOptions {
  port: number
  /** Address to listen on. Default: every IPv4 and IPv6 address (Node's default, '::' dual-stack). */
  host?: string
  /** Fixture(s) with prep messages to load at startup, e.g. fixtures/demo-talk.json */
  preload?: string[]
  /** Override the transcriber (tests). Default: Deepgram if DEEPGRAM_API_KEY is set. */
  makeTranscriber?: () => Transcriber
  /** Use the configured AI provider (default: on when a key is set). */
  ai?: boolean
  log?: (line: string) => void
  /** Where point IDs and model extractions are kept across restarts. Default: none (memory only). */
  stateDir?: string
  /** How long an ended session stays in memory (tests). Default 10 minutes. */
  forgetMs?: number
  /** P13 (tests): stand-in for Deepgram's pre-recorded transcription. */
  transcribeClip?: typeof transcribeClip
  /** Shared access token. Default: SUBTEXT_TOKEN. Undefined or empty: no auth (local development). */
  token?: string
  /** Usage limits (tests). Default: from LIMIT_* variables, with public defaults when a token is set. */
  limits?: Partial<Limits>
}

interface SessionEntry {
  session: LiveSession
  conn: Conn | null
  /** The reattach or forget timer. */
  timer?: NodeJS.Timeout
  /** Ends the session at the length limit. */
  maxTimer?: NodeJS.Timeout
  /** When the last audio frame arrived (or the session started), for the idle limit. */
  lastAudioAt: number
}

/** Used when no speech-to-text key is configured: pauses and section cues still work. */
class NoTranscriber implements Transcriber {
  readonly name = 'none'
  onEvent = () => {}
  onStatus: (s: ServiceState, r?: string) => void = () => {}
  async start() {
    this.onStatus('degraded', 'no transcription provider configured (set DEEPGRAM_API_KEY)')
  }
  push() {}
  gap() {}
  async finish() {}
}

interface Conn {
  ws: WebSocket
  /** Answered the last heartbeat ping. */
  alive: boolean
  seen: Set<string>
  talks: Set<string>
  session: LiveSession | null
}

export async function startServer(opts: ServerOptions) {
  const log = opts.log ?? ((l: string) => console.log(l))
  const useAi = opts.ai ?? aiEnabled()
  const token = 'token' in opts ? opts.token?.trim() || undefined : configuredToken()
  const limits: Limits = { ...resolveLimits(process.env, token !== undefined), ...opts.limits }
  const voiceRate = new RateWindow(limits.voicePerMinute)
  const talks = new Map<string, TalkStore>()
  const subscribers = new Map<string, Set<Conn>>()
  const sessions = new Map<string, SessionEntry>()

  const talk = (id: string) => {
    let store = talks.get(id)
    if (!store) {
      const model: Extractor = src => extractSourceModel(src, log)
      // v2: "slide two" is a reference, not a fact; a v1 cache could still hold one.
      const extractor = !useAi ? undefined : opts.stateDir ? cachedExtractor(join(opts.stateDir, 'extractions'), `extract-v2 ${describeProvider()}`, model, log) : model
      store = new TalkStore(id, { extractor, log, stateDir: opts.stateDir })
      talks.set(id, store)
      let queued = false
      store.onChange(() => {
        if (queued) return
        queued = true
        queueMicrotask(() => {
          queued = false
          broadcastPrep(id)
        })
      })
    }
    return store
  }
  const prepMessages = (id: string): AdhvikToAbhi[] => {
    const p = talk(id).prepared
    return [toPrepResult(p), toConflicts(p)]
  }
  const broadcastPrep = (id: string) => {
    const msgs = prepMessages(id)
    for (const c of subscribers.get(id) ?? []) for (const m of msgs) sendTo(c, m)
    const p = talk(id).prepared
    log(`[prep] ${id} v${p.version}: ${p.sections.length} sections, ${p.sections.reduce((n, s) => n + s.points.length, 0)} points, ${p.conflicts.filter(c => !c.resolution).length} open conflicts`)
  }
  const subscribe = (c: Conn, id: string) => {
    if (c.talks.has(id)) return
    c.talks.add(id)
    if (!subscribers.has(id)) subscribers.set(id, new Set())
    subscribers.get(id)!.add(c)
  }
  const sendTo = (c: Conn | null, m: AdhvikToAbhi) => {
    if (c && c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(m))
  }

  for (const file of opts.preload ?? []) {
    const fixture = JSON.parse(readFileSync(file, 'utf8')) as { messages: PrepMessage[] }
    for (const m of fixture.messages) talk((m as { talk_id: string }).talk_id).apply(m)
    log(`[prep] preloaded ${file}`)
  }

  function applyPrep(m: PrepMessage) {
    talk(m.talk_id).apply(m)
  }

  function startSession(c: Conn, m: Extract<AbhiToAdhvik, { type: 'session_start' }>) {
    const existing = sessions.get(m.session_id)
    if (existing) {
      // Reconnect: same session, new socket.
      if (existing.timer) clearTimeout(existing.timer)
      existing.conn = c
      c.session = existing.session
      log(`[session] ${m.session_id} reattached`)
      return
    }
    const store = talk(m.talk_id)
    const transcriber = opts.makeTranscriber?.() ?? (process.env.DEEPGRAM_API_KEY ? new DeepgramTranscriber(process.env.DEEPGRAM_API_KEY, log, undefined, talkKeyterms(store.prepared, store.talk?.title)) : new NoTranscriber())
    if (limits.maxSessions && liveSessions() >= limits.maxSessions) {
      log(`[limits] refused session ${m.session_id}: ${limits.maxSessions} live sessions already`)
      c.ws.close(1013, 'Too many live sessions; try again later')
      return
    }
    const entry: SessionEntry = { session: null as unknown as LiveSession, conn: c, lastAudioAt: Date.now() }
    entry.session = new LiveSession({
      start: m,
      store,
      transcriber,
      send: msg => sendTo(entry.conn, msg),
      log: l => log(`[${m.session_id}] ${l}`),
      semantic: useAi && process.env.SEMANTIC !== 'off' ? modelSemanticMatcher(l => log(`[${m.session_id}] ${l}`)) : null,
      onEnded: () => {
        if (entry.timer) clearTimeout(entry.timer)
        if (entry.maxTimer) clearTimeout(entry.maxTimer)
        entry.timer = setTimeout(() => {
          if (sessions.get(m.session_id) === entry) sessions.delete(m.session_id)
          log(`[session] ${m.session_id} forgotten (transcript dropped from memory)`)
        }, opts.forgetMs ?? FORGET_MS)
        entry.timer.unref?.()
      },
    })
    sessions.set(m.session_id, entry)
    c.session = entry.session
    if (limits.sessionMaxMs) {
      entry.maxTimer = setTimeout(() => {
        if (entry.session.ended) return
        log(`[limits] ${m.session_id} reached ${limits.sessionMaxMs / 60_000} min; ending it`)
        void entry.session.end()
      }, limits.sessionMaxMs)
      entry.maxTimer.unref?.()
    }
    void entry.session.start()
    log(`[session] ${m.session_id} started for ${m.talk_id} (mic: ${m.mic_source}, stt: ${transcriber.name}, ai: ${useAi ? describeProvider() : 'off'})`)
  }

  function handleJson(c: Conn, raw: string) {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return log('[ws] ignoring non-JSON frame')
    }
    // The app's dev-only reports (what the lens shows, raw input) are meant for a dev gateway, not us.
    if (/^dev_/.test(String((parsed as { type?: unknown })?.type ?? ''))) return
    const check = validateMessage(parsed)
    if (!check.ok) return log(`[ws] rejected: ${check.error}`)
    const m = check.message
    if (!INBOUND.has(m.type)) return log(`[ws] "${m.type}" is not an inbound message`)
    if (c.seen.has(m.msg_id)) return
    c.seen.add(m.msg_id)
    if (c.seen.size > 20_000) c.seen.delete(c.seen.values().next().value as string)

    if (PREP_TYPES.has(m.type)) {
      const pm = m as PrepMessage
      subscribe(c, pm.talk_id)
      applyPrep(pm)
      return
    }
    if (m.type === 'session_start') {
      subscribe(c, m.talk_id)
      for (const pm of prepMessages(m.talk_id)) sendTo(c, pm)
      return startSession(c, m)
    }
    const msg = m as AbhiToAdhvik
    const session = 'session_id' in msg ? sessions.get(msg.session_id)?.session : undefined
    if (!session) return log(`[ws] ${msg.type} for unknown session`)
    session.handleMessage(msg)
  }

  function handleBinary(c: Conn, data: Buffer) {
    if (!c.session) return
    const entry = sessions.get(c.session.session_id)
    if (entry) entry.lastAudioAt = Date.now()
    try {
      c.session.handleAudio(decodeAudioFrame(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)))
    } catch (err) {
      log(`[ws] bad audio frame: ${String(err)}`)
    }
  }

  // ---- HTTP --------------------------------------------------------------
  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': token ? 'content-type, authorization' : 'content-type', ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}) })
      res.end(JSON.stringify(body))
    }
    if (req.method === 'OPTIONS') return json(204, {})
    const url = new URL(req.url ?? '/', 'http://x')
    // Open without a token. With a token set it leaves out the talk ids, which are the user's own.
    if (req.method === 'GET' && url.pathname === '/health') {
      const status = { sessions: sessions.size, ai: useAi ? describeProvider() : 'off', stt: process.env.DEEPGRAM_API_KEY ? 'deepgram' : 'none' }
      return json(200, token ? { ok: true, ...status, auth: 'token' } : { ok: true, talks: [...talks.keys()], ...status })
    }
    if (url.pathname.startsWith('/v0/') && !isAuthorized(token, req)) {
      log(`[auth] refused ${req.method} ${url.pathname}: ${refusalReason(req)}`)
      return json(401, { error: UNAUTHORIZED })
    }
    const talkMatch = /^\/v0\/talks\/([^/]+)$/.exec(url.pathname)
    if (req.method === 'GET' && talkMatch) {
      const id = decodeURIComponent(talkMatch[1])
      if (!talks.has(id)) return json(404, { error: 'unknown talk' })
      return json(200, prepMessages(id))
    }
    if (req.method === 'POST' && url.pathname === '/v0/messages') {
      let body = ''
      req.on('data', chunk => (body += chunk))
      req.on('end', async () => {
        try {
          const input = JSON.parse(body) as unknown
          const list = Array.isArray(input) ? input : [input]
          const touched = new Set<string>()
          for (const item of list) {
            const check = validateMessage(item)
            if (!check.ok || !PREP_TYPES.has(check.message.type)) return json(400, { error: check.ok ? `${check.message.type} is not a prep message` : check.error })
            const pm = check.message as PrepMessage
            applyPrep(pm)
            touched.add(pm.talk_id)
          }
          if (url.searchParams.get('wait') === 'model') await Promise.all([...touched].map(id => talk(id).settled()))
          return json(200, [...touched].flatMap(id => prepMessages(id)))
        } catch (err) {
          return json(400, { error: String(err) })
        }
      })
      return
    }
    // P13: a spoken correction. {audio_base64, mime, options: ["13 customers", "30 customers"]}
    // → {transcript, proposal}. Nothing is kept; the phone reads it back before anything is saved.
    if (req.method === 'POST' && url.pathname === '/v0/voice-correction') {
      const chunks: Buffer[] = []
      let size = 0
      req.on('data', (c: Buffer) => {
        size += c.length
        if (size <= 3_000_000) chunks.push(c)
      })
      req.on('end', async () => {
        if (size > 3_000_000) return json(413, { error: 'that recording is too long: say just the value' })
        if (!voiceRate.take()) return json(429, { error: 'too many voice corrections; wait a minute' })
        const key = process.env.DEEPGRAM_API_KEY ?? (opts.transcribeClip ? 'test' : undefined)
        if (!key) return json(503, { error: 'voice needs DEEPGRAM_API_KEY in speech-service/.env' })
        try {
          const b = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { audio_base64?: string; mime?: string; options?: unknown }
          const options = Array.isArray(b.options) ? b.options.map(String).slice(0, 20) : []
          if (!b.audio_base64 || !options.length) return json(400, { error: 'give audio_base64 and the conflict’s options' })
          const transcript = await (opts.transcribeClip ?? transcribeClip)(new Uint8Array(Buffer.from(b.audio_base64, 'base64')), String(b.mime ?? ''), key)
          log(`[voice] correction clip: ${transcript.length} chars heard`)
          return json(200, { transcript, proposal: interpretCorrection(transcript, options) })
        } catch (err) {
          return json(502, { error: `couldn’t transcribe it (${err instanceof Error ? err.message : String(err)})` })
        }
      })
      return
    }
    json(404, { error: 'not found' })
  })

  const wss = new WebSocketServer({
    server: http,
    ...(limits.maxMessageBytes ? { maxPayload: limits.maxMessageBytes } : {}),
    verifyClient: (info, cb) => {
      if (!isAuthorized(token, info.req)) {
        log(`[auth] refused WebSocket ${redactUrl(info.req.url)}: ${refusalReason(info.req)}`)
        return cb(false, 401, UNAUTHORIZED, { 'WWW-Authenticate': 'Bearer' })
      }
      if (limits.maxSockets && wss.clients.size >= limits.maxSockets) {
        log(`[limits] refused WebSocket: ${limits.maxSockets} sockets already open`)
        return cb(false, 503, 'Too many connections; try again later')
      }
      cb(true)
    },
  })
  const conns = new WeakMap<WebSocket, Conn>()
  const liveSessions = () => [...sessions.values()].filter(e => !e.session.ended).length

  // Idle limit: a live session with no audio for limits.idleMs is ended (it stops Deepgram).
  const idleSweep = limits.idleMs
    ? setInterval(() => {
        const now = Date.now()
        for (const [id, e] of sessions) {
          if (e.session.ended || now - e.lastAudioAt < limits.idleMs) continue
          log(`[limits] ${id} had no audio for ${Math.round(limits.idleMs / 1000)} s; ending it`)
          void e.session.end()
        }
      }, Math.max(50, Math.min(10_000, limits.idleMs / 4)))
    : undefined
  idleSweep?.unref?.()

  // Heartbeat: drop sockets that stop answering pings (dead phones, dropped Wi-Fi).
  const heartbeat = limits.heartbeatMs
    ? setInterval(() => {
        for (const ws of wss.clients) {
          const c = conns.get(ws)
          if (!c) continue
          if (!c.alive) {
            ws.terminate()
            continue
          }
          c.alive = false
          ws.ping()
        }
      }, limits.heartbeatMs)
    : undefined
  heartbeat?.unref?.()

  wss.on('connection', (ws, req) => {
    const c: Conn = { ws, alive: true, seen: new Set(), talks: new Set(), session: null }
    conns.set(ws, c)
    ws.on('pong', () => (c.alive = true))
    // e.g. a message over the size limit: ws closes the socket (1009) itself; without a listener it would crash the process.
    ws.on('error', err => log(`[ws] socket error: ${err.message}`))
    log(`[ws] connected ${redactUrl(req.url)}`)
    ws.on('message', (data, isBinary) => (isBinary ? handleBinary(c, data as Buffer) : handleJson(c, String(data))))
    ws.on('close', () => {
      for (const id of c.talks) subscribers.get(id)?.delete(c)
      const s = c.session
      if (!s || s.ended) return
      const entry = sessions.get(s.session_id)
      if (!entry || entry.conn !== c) return
      entry.conn = null
      log(`[session] ${s.session_id} socket closed; waiting ${REATTACH_MS / 1000} s for reconnect`)
      s.handleMessage({ v: 0, type: 'capture_status', msg_id: `srv-close-${Date.now()}`, session_id: s.session_id, state: 'broken', at_ms: s.audioMs, reason: 'socket_closed' })
      entry.timer = setTimeout(() => void s.end(), REATTACH_MS)
    })
  })

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    if (opts.host) http.listen(opts.port, opts.host, resolve)
    else http.listen(opts.port, resolve)
  })
  const port = (http.address() as { port: number }).port
  log(`[server] listening on ws://localhost:${port} (ai: ${useAi ? describeProvider() : 'off'}, stt: ${process.env.DEEPGRAM_API_KEY ? 'deepgram' : 'none'})`)
  log(`[server] auth: ${token ? 'token required on WebSockets and /v0' : 'off (SUBTEXT_TOKEN unset)'}; limits: ${describeLimits(limits)}`)
  if (token && token.length < 24) log('[server] warning: SUBTEXT_TOKEN is short; use at least 32 random characters')
  return {
    port,
    talks,
    async close() {
      if (idleSweep) clearInterval(idleSweep)
      if (heartbeat) clearInterval(heartbeat)
      for (const { timer, maxTimer } of sessions.values()) {
        if (timer) clearTimeout(timer)
        if (maxTimer) clearTimeout(maxTimer)
      }
      for (const client of wss.clients) client.terminate()
      await new Promise<void>(r => wss.close(() => r()))
      await new Promise<void>(r => http.close(() => r()))
    },
  }
}
