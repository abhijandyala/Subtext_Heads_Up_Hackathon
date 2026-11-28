// Fake gateway: stands in for Adhvik's service so the glasses side can be
// built and tested on its own. It speaks the v0 contract (docs/contract.md):
// accepts session_start + binary audio from the app, logs and checks it, and
// plays a scenario timeline of Adhvik-side (and fake Telegram) messages back.
//
// Everything it sends is flagged simulated. It is NOT a model of the real
// service's timing or judgement.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import { decodeAudioFrame } from '../../src/contract/audio-frame'
import type { CaptureGap, ContractMessage, SessionStart, TranscriptUpdate } from '../../src/contract/events'
import { FakePrep, fakeReview } from './prep'
import { validateMessage } from '../../src/contract/validate'
import { AudioStats } from './audio-stats'
import { bindMessage, listScenarioFiles, loadScenario, type Expectation, type Scenario } from './scenario'

/** What the app last reported on the lens (dev_lens), per slot as drawn. */
export interface LensReport {
  shown: Record<string, string | null>
  focus: string | null
  at: number
}

export interface ExpectResult {
  t_ms: number
  pass: boolean
  expect: Expectation
  got: Expectation
  note?: string
}

/** Lens text as scenario files describe it: blank slot = null, no "SIM" marker. */
export function lensAsExpectation(report: LensReport | null): Required<Expectation> {
  const slot = (name: string) => {
    let t = report?.shown[name]?.trim() ?? ''
    if (name === 'status') t = t.replace(/^SIM( · )?/, '')
    return t === '' ? null : t
  }
  return { label: slot('label'), cue: slot('cue'), mate: slot('mate'), status: slot('status'), focus: report?.focus ?? null }
}

export function checkExpectation(expect: Expectation, report: LensReport | null): { pass: boolean; got: Expectation } {
  const all = lensAsExpectation(report)
  const got = Object.fromEntries(Object.keys(expect).map(k => [k, all[k as keyof Expectation]])) as Expectation
  const pass = Object.entries(expect).every(([k, v]) => got[k as keyof Expectation] === v)
  return { pass, got }
}

export interface GatewayOptions {
  port: number
  /** Scenario auto-played when a session starts ("1", "01-first-customer", …). */
  scenario?: string
  /** 2 = twice as fast. Tests use high values. */
  speed?: number
  /** Simulator automation URL (e.g. http://127.0.0.1:9898) to perform gesture lines. */
  simUrl?: string
  /** Where session WAVs go; omit to skip writing. */
  outDir?: string
  /** ms without audio frames before reporting a stall. */
  stallMs?: number
  log?: (line: string) => void
}

interface SessionState {
  ws: WebSocket
  start: SessionStart
  startedAt: number
  stats: AudioStats
  seenMsgIds: Set<string>
  timers: NodeJS.Timeout[]
  runCount: number
  stalled: boolean
  ended: boolean
  received: ContractMessage[]
  gapsReported: CaptureGap[]
  lens: LensReport | null
  /** Every lens report, by the app's wall time (so outages can be checked afterwards). */
  lensLog: LensReport[]
  /** Expect lines of the latest scenario run, with the wall time they apply to. */
  expects: { scenario: string; run: string; pending: Array<{ t_ms: number; wall: number; expect: Expectation; note?: string }> } | null
  /** Messages due while the app was disconnected; sent (late) when it comes back. */
  backlog: ContractMessage[]
  /** Transcript lines this gateway sent, for the simulated review at End (section 3). */
  transcript: TranscriptUpdate[]
  resumes: string[]
  /** This session's log lines (GET /log?session=), for evidence folders. */
  log: string[]
  lengthCheck?: { sessionMs: number; wavMs: number; diffMs: number }
}

export interface Gateway {
  port: number
  close(): Promise<void>
  /** Play a scenario into the newest open session, t=0 is now. */
  play(ref: string): Scenario
  sessions(): SessionState[]
  setDefaultScenario(ref: string | undefined): void
  /** Drop app sockets and refuse connections for `ms` (G17). */
  outage(ms: number): void
  /** Send now, or hold it until the session's app reconnects. */
  sendLater(sessionId: string, msg: ContractMessage): void
}

export async function startGateway(opts: GatewayOptions): Promise<Gateway> {
  const speed = opts.speed ?? 1
  const stallMs = opts.stallMs ?? 1500
  const log = opts.log ?? ((l: string) => console.log(l))
  let defaultScenario = opts.scenario
  const sessions: SessionState[] = []
  /** Intents the app reported (dev_input), newest last, for gesture checks. */
  const inputs: Array<{ kind: string; source: string; wall: number; receivedAt: number; raw: unknown }> = []
  /** P9: the phone screen as the app last reported it (dev_phone). */
  let phoneReport: { hash: string; text: string; at: number } | null = null
  if (opts.outDir) mkdirSync(opts.outDir, { recursive: true })

  const rel = (s: SessionState) => `+${String(Date.now() - s.startedAt).padStart(6)}ms`
  /** Log a line and keep it with the session it belongs to. */
  const slog = (s: SessionState, line: string) => {
    s.log.push(line)
    if (s.log.length > 5000) s.log.shift()
    log(line)
  }

  // ---- scenario playback ---------------------------------------------------
  function play(s: SessionState, ref: string, origin: number): Scenario {
    const scenario = loadScenario(ref)
    s.timers.forEach(clearTimeout)
    s.timers = []
    s.runCount += 1
    // Unique across sessions and gateway restarts: the app dedupes msg_ids for
    // its whole lifetime, so a per-session counter would make replays vanish.
    const runId = `r${s.runCount}-${Date.now().toString(36)}`
    slog(s, `[gw] ▶ scenario ${scenario.id}-${scenario.name} (${runId}, speed ×${speed}): ${scenario.description}`)
    s.expects = { scenario: `${scenario.id}-${scenario.name}`, run: runId, pending: [] }
    const pending = s.expects.pending
    // Audio-timeline fields in the scenario are relative to its own start.
    const offsetMs = Math.round(origin - s.startedAt)

    for (const line of scenario.lines) {
      if (line.kind === 'caption') continue // demo recordings only
      const delay = Math.max(0, origin + line.t_ms / speed - Date.now())
      const timer = setTimeout(() => {
        if (s.ended) return
        const open = s.ws.readyState === s.ws.OPEN && Date.now() >= outageUntil
        if (line.kind === 'message') {
          const msg = bindMessage(line.msg, s.start.session_id, runId, new Date(), offsetMs)
          if (msg.type === 'transcript_update') s.transcript.push(msg)
          const text = 'text' in msg ? ` "${msg.text}"` : ''
          if (!open) {
            s.backlog.push(msg)
            return slog(s, `[gw] ${rel(s)}   (app offline) held ${msg.type}${text}`)
          }
          s.ws.send(JSON.stringify(msg))
          slog(s, `[gw] ${rel(s)} → ${line.from === 'telegram' ? 'tg ' : ''}${msg.type}${text}`)
        } else if (line.kind === 'outage') {
          startOutage(line.ms)
        } else if (line.kind === 'gesture') {
          void performGesture(line.gesture, s)
        } else if (line.kind === 'dev') {
          if (!open) return slog(s, `[gw] ${rel(s)}   DEV ${line.cmd} skipped (app offline)`)
          sendDev(s.ws, line.cmd)
          slog(s, `[gw] ${rel(s)}   DEV ${line.cmd}${line.note ? `  (${line.note})` : ''}`)
        } else {
          pending.push({ t_ms: line.t_ms, wall: Date.now(), expect: line.expect, note: line.note })
          if (!open) return slog(s, `[gw] ${rel(s)}   EXPECT ${JSON.stringify(line.expect)} (checked after reconnect)`)
          const { pass, got } = checkExpectation(line.expect, s.lens)
          slog(s, `[gw] ${rel(s)}   EXPECT ${pass ? 'PASS' : 'FAIL'} ${JSON.stringify(line.expect)}${pass ? '' : ` got ${JSON.stringify(got)}`}${line.note ? `  (${line.note})` : ''}`)
        }
      }, delay)
      s.timers.push(timer)
    }
    return scenario
  }

  async function performGesture(gesture: string, s: SessionState) {
    if (!opts.simUrl) {
      slog(s, `[gw] ${rel(s)}   GESTURE ${gesture} (do it by hand: no --sim URL)`)
      return
    }
    try {
      const res = await fetch(`${opts.simUrl}/api/input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: gesture }),
      })
      slog(s, `[gw] ${rel(s)}   GESTURE ${gesture} → simulator HTTP ${res.status}`)
    } catch (err) {
      slog(s, `[gw] ${rel(s)}   GESTURE ${gesture} failed: ${(err as Error).message}`)
    }
  }

  /** Expect results, judged on the lens reports by the app's wall clock
   *  (reports made during an outage arrive after the reconnect). */
  function expectResults(s: SessionState): ExpectResult[] {
    return (s.expects?.pending ?? []).map(p => {
      const before = s.lensLog.filter(r => r.at <= p.wall)
      const { pass, got } = checkExpectation(p.expect, before.at(-1) ?? null)
      return { t_ms: p.t_ms, pass, expect: p.expect, got, note: p.note }
    })
  }

  // ---- outages (G17) ---------------------------------------------------------
  let outageUntil = 0
  function startOutage(ms: number) {
    outageUntil = Date.now() + ms
    const open = [...sockets].filter(ws => ws.readyState === ws.OPEN)
    log(`[gw] OUTAGE for ${ms} ms: dropping ${open.length} app socket(s), refusing connections`)
    open.forEach(ws => ws.terminate())
    setTimeout(() => log('[gw] outage over: accepting connections'), ms)
  }

  let devCounter = 0
  function sendDev(ws: WebSocket, cmd: string) {
    devCounter += 1
    ws.send(JSON.stringify({ v: 0, type: 'dev', msg_id: `dev-${devCounter}`, cmd }))
  }

  // ---- websocket -------------------------------------------------------------
  const http: Server = createServer((req, res) => void control(req, res))
  const wss = new WebSocketServer({ noServer: true })
  const sockets = new Set<WebSocket>()

  // ---- prep (section 3): a simulated stand-in for Adhvik's prep and review ----
  const prepWss = new WebSocketServer({ noServer: true })
  const prepSockets = new Set<WebSocket>()
  function onPrepSocket(ws: WebSocket) {
    // One stand-in per connection: two services (say, the dev bot and a sandbox) may both have a
    // talk called talk-demo, and must never see each other's material.
    const fakePrep = new FakePrep()
    prepSockets.add(ws)
    log('[gw] prep link connected (simulated prep)')
    ws.on('close', () => prepSockets.delete(ws))
    ws.on('message', data => {
      let raw: unknown
      try {
        raw = JSON.parse(data.toString())
      } catch {
        return log('[gw] prep: not JSON (ignored)')
      }
      const v = validateMessage(raw)
      if (!v.ok) return log(`[gw] prep: INVALID ${v.error}`)
      const m = v.message
      if (m.type !== 'talk_upsert' && m.type !== 'source_upsert' && m.type !== 'source_remove' && m.type !== 'correction_confirmed') return log(`[gw] prep: unexpected ${m.type}`)
      const replies = fakePrep.receive(m)
      log(`[gw] prep ← ${m.type} (${m.talk_id})${replies.length ? ` → ${replies.map(r => r.type).join(', ')}` : ''}`)
      for (const r of replies) ws.send(JSON.stringify(r))
    })
  }

  http.on('upgrade', (req, socket, head) => {
    if (req.url?.startsWith('/prep')) return prepWss.handleUpgrade(req, socket, head, ws => onPrepSocket(ws))
    if (!req.url?.startsWith('/session')) return socket.destroy()
    if (Date.now() < outageUntil) return socket.destroy()
    wss.handleUpgrade(req, socket, head, ws => onSocket(ws))
  })

  function onSocket(ws: WebSocket) {
    log('[gw] app connected')
    sockets.add(ws)
    ws.on('close', () => sockets.delete(ws))
    let session: SessionState | null = null

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        if (!session) return log('[gw] ! audio before session_start (dropped)')
        try {
          const frame = decodeAudioFrame(new Uint8Array(data as Buffer))
          session.stats.add(frame)
          if (session.stalled) {
            session.stalled = false
            slog(session, `[gw] ${rel(session)} AUDIO RESUMED (segment ${frame.segmentId})`)
          }
        } catch (err) {
          log(`[gw] ! bad audio frame: ${(err as Error).message}`)
        }
        return
      }

      let parsed: unknown
      try {
        parsed = JSON.parse(String(data))
      } catch {
        return log('[gw] ! non-JSON text frame')
      }
      // Dev-only side channel: what the app's lens shows right now.
      if ((parsed as { type?: unknown })?.type === 'dev_input') {
        const r = parsed as { kind: string; source: string; wall: number; raw: unknown }
        inputs.push({ kind: r.kind, source: r.source, wall: r.wall, receivedAt: Date.now(), raw: r.raw })
        if (inputs.length > 200) inputs.shift()
        log(`[gw] input ${r.kind} (${r.source})`)
        return
      }
      if ((parsed as { type?: unknown })?.type === 'dev_phone') {
        const r = parsed as { hash?: string; text?: string; wall?: number }
        phoneReport = { hash: r.hash ?? '', text: r.text ?? '', at: r.wall ?? Date.now() }
        return
      }
      if ((parsed as { type?: unknown })?.type === 'dev_lens') {
        const r = parsed as { session_id?: string | null; shown?: Record<string, string | null>; focus?: string | null; wall?: number }
        const target = sessions.find(x => x.start.session_id === r.session_id) ?? session
        if (target && r.shown) {
          const report = { shown: r.shown, focus: r.focus ?? null, at: r.wall ?? Date.now() }
          target.lensLog.push(report)
          if (target.lensLog.length > 5000) target.lensLog.shift()
          const prev = target.lens ? lensAsExpectation(target.lens) : null
          if (!target.lens || report.at >= target.lens.at) target.lens = report
          const now = lensAsExpectation(report)
          if (JSON.stringify(prev) !== JSON.stringify(now))
            target.log.push(`[lens] ${rel(target)} label=${JSON.stringify(now.label)} cue=${JSON.stringify(now.cue)} mate=${JSON.stringify(now.mate)} status=${JSON.stringify(now.status)}`)
        }
        return
      }
      const check = validateMessage(parsed)
      if (!check.ok) return log(`[gw] ! invalid message: ${check.error}`)
      const msg = check.message

      if (msg.type === 'session_start' && msg.resumed) {
        const existing = sessions.find(x => x.start.session_id === msg.session_id && !x.ended)
        if (existing) {
          existing.ws = ws
          existing.resumes.push(msg.resumed)
          existing.seenMsgIds.add(msg.msg_id)
          existing.received.push(msg)
          if (msg.resumed === 'app_restart') existing.stats.allowJump()
          session = existing
          slog(existing, `[gw] ${rel(existing)} session ${msg.session_id} RESUMED (${msg.resumed}); sending ${existing.backlog.length} held message(s) late`)
          for (const m of existing.backlog.splice(0)) {
            ws.send(JSON.stringify(m))
            slog(existing, `[gw] ${rel(existing)} → (late) ${m.type}${'text' in m ? ` "${m.text}"` : ''}`)
          }
          return
        }
        log(`[gw] ! resume of unknown session ${msg.session_id} (gateway restarted?): starting it fresh`)
      }
      if (msg.type === 'session_start') {
        session = {
          ws,
          start: msg,
          startedAt: Date.now(),
          stats: new AudioStats(),
          seenMsgIds: new Set([msg.msg_id]),
          timers: [],
          runCount: 0,
          stalled: false,
          ended: false,
          received: [msg],
          gapsReported: [],
          lens: null,
          lensLog: [],
          expects: null,
          backlog: [],
          transcript: [],
          resumes: [],
          log: [],
        }
        sessions.push(session)
        log(`[gw] session ${msg.session_id} started (talk ${msg.talk_id}, mic ${msg.mic_source})`)
        if (defaultScenario) play(session, defaultScenario, session.startedAt)
        return
      }
      if (!session) return log(`[gw] ! ${msg.type} before session_start`)
      if (session.seenMsgIds.has(msg.msg_id)) return slog(session, `[gw] ${rel(session)} ← duplicate ${msg.msg_id} ignored`)
      session.seenMsgIds.add(msg.msg_id)
      session.received.push(msg)
      if (msg.type === 'capture_gap') session.gapsReported.push(msg)
      slog(session, `[gw] ${rel(session)} ← ${msg.type} ${summarize(msg)}`)

      if (msg.type === 'session_end') endSession(session, msg.at_ms)
    })

    ws.on('close', () => {
      log('[gw] app disconnected')
      // Keep the scenario running: messages due while the app is away are
      // held and sent late when it resumes, as a real service would.
      if (session && !session.ended && session.ws === ws) log(`[gw] audio so far: ${session.stats.summary()}`)
    })
  }

  function endSession(s: SessionState, endAtMs?: number) {
    if (s.ended) return
    s.ended = true
    s.timers.forEach(clearTimeout)
    log(`[gw] session ${s.start.session_id} ended. ${s.stats.summary()}`)
    if (endAtMs !== undefined && s.stats.frames > 0) {
      const diff = Math.round(endAtMs - s.stats.timelineMs)
      s.lengthCheck = { sessionMs: endAtMs, wavMs: Math.round(s.stats.timelineMs), diffMs: diff }
      log(`[gw]   length check: session ${endAtMs}ms vs audio timeline ${Math.round(s.stats.timelineMs)}ms → diff ${diff}ms ${Math.abs(diff) <= 100 ? 'OK (≤100ms)' : 'OVER 100ms'}`)
    }
    if (s.gapsReported.length) log(`[gw]   gaps reported by app: ${s.gapsReported.map(g => `${g.from_ms}-${g.to_ms}ms ${g.reason}`).join(', ')}`)
    for (const issue of s.stats.issues.slice(0, 10)) log(`[gw]   audio issue: ${issue.kind} at seq ${issue.atSeq} (${issue.detail})`)
    if (opts.outDir && s.stats.frames > 0) {
      const path = join(opts.outDir, `${s.start.session_id}.wav`)
      s.stats.writeWav(path)
      log(`[gw]   wrote ${path}`)
    }
    // Section 3: the (simulated) review goes to Abhi's service over the prep link.
    const statuses = s.received.filter((m): m is Extract<ContractMessage, { type: 'capture_status' }> => m.type === 'capture_status')
    const review = fakeReview(s.start.session_id, s.transcript, s.gapsReported, endAtMs ?? Date.now() - s.startedAt, statuses)
    const open = [...prepSockets].filter(ws => ws.readyState === ws.OPEN)
    for (const ws of open) ws.send(JSON.stringify(review))
    log(`[gw]   review (simulated, ${review.transcript.length} transcript lines) → ${open.length} prep link(s)`)
  }

  // Stall watchdog: frames stopped arriving (dead mic or network), not silence.
  const watchdog = setInterval(() => {
    for (const s of sessions) {
      const last = s.stats.lastFrameAt
      if (s.ended || s.stalled || last === null) continue
      if (Date.now() - last > stallMs) {
        s.stalled = true
        slog(s, `[gw] ${rel(s)} AUDIO STALLED: no frames for ${stallMs}ms (expect capture_status/capture_gap from the app)`)
      }
    }
  }, 250)

  // ---- HTTP control ----------------------------------------------------------
  async function control(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body, null, 2))
    }
    try {
      // P9: what the phone screen said in the app's last dev_phone report.
      if (req.method === 'GET' && url.pathname === '/phone') return send(200, phoneReport)
      if (req.method === 'GET' && url.pathname === '/status') {
        return send(200, {
          defaultScenario: defaultScenario ?? null,
          speed,
          apps: [...sockets].filter(ws => ws.readyState === ws.OPEN).length,
          inputs: inputs.slice(-50),
          sessions: sessions.map(s => ({
            session_id: s.start.session_id,
            ended: s.ended,
            stalled: s.stalled,
            audio: s.stats.summary(),
            audioIssues: s.stats.issues.slice(0, 20),
            lengthCheck: s.lengthCheck ?? null,
            gapsReported: s.gapsReported.map(g => ({ from_ms: g.from_ms, to_ms: g.to_ms, reason: g.reason })),
            received: s.received.map(m => m.type),
            lens: lensAsExpectation(s.lens),
            expects: s.expects ? { scenario: s.expects.scenario, run: s.expects.run, results: expectResults(s) } : null,
            resumes: s.resumes,
            audioDuplicates: s.stats.duplicates,
          })),
        })
      }
      if (req.method === 'GET' && url.pathname === '/scenarios') return send(200, listScenarioFiles())
      if (req.method === 'GET' && url.pathname === '/log') {
        const s = sessions.find(x => x.start.session_id === url.searchParams.get('session'))
        if (!s) return send(404, { error: 'unknown session' })
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
        return res.end(s.log.join('\n') + '\n')
      }
      if (req.method === 'POST' && url.pathname === '/play') {
        const ref = url.searchParams.get('scenario')
        if (!ref) return send(400, { error: 'missing ?scenario=' })
        const s = [...sessions].reverse().find(x => !x.ended && x.ws.readyState === x.ws.OPEN)
        if (!s) return send(409, { error: 'no open session: start the app first' })
        const sc = play(s, ref, Date.now())
        return send(200, { playing: `${sc.id}-${sc.name}`, session_id: s.start.session_id })
      }
      if (req.method === 'POST' && url.pathname === '/dev') {
        const cmd = url.searchParams.get('cmd')
        if (!cmd) return send(400, { error: 'missing ?cmd=' })
        const open = [...sockets].filter(ws => ws.readyState === ws.OPEN)
        if (open.length === 0) return send(409, { error: 'no app connected' })
        open.forEach(ws => sendDev(ws, cmd))
        log(`[gw] DEV ${cmd} → ${open.length} app(s)`)
        return send(200, { sent: cmd, apps: open.length })
      }
      if (req.method === 'POST' && url.pathname === '/outage') {
        const ms = Number(url.searchParams.get('ms') ?? 3000)
        startOutage(ms)
        return send(200, { outage_ms: ms })
      }
      if (req.method === 'POST' && url.pathname === '/default') {
        const ref = url.searchParams.get('scenario')
        defaultScenario = !ref || ref === 'none' ? undefined : ref
        if (defaultScenario) loadScenario(defaultScenario) // validate now
        return send(200, { defaultScenario: defaultScenario ?? null })
      }
      send(404, { error: 'unknown endpoint', endpoints: ['GET /status', 'GET /scenarios', 'POST /play?scenario=N', 'POST /default?scenario=N|none', 'POST /dev?cmd=start|end|mic_fault_on|mic_fault_off|mic_restart|stats'] })
    } catch (err) {
      send(400, { error: (err as Error).message })
    }
  }

  await new Promise<void>(resolve => http.listen(opts.port, resolve))
  const address = http.address()
  const port = typeof address === 'object' && address ? address.port : opts.port
  log(`[gw] fake gateway on ws://localhost:${port}/session (control: http://localhost:${port}/status)`)

  return {
    port,
    play(ref) {
      const s = [...sessions].reverse().find(x => !x.ended)
      if (!s) throw new Error('no open session')
      return play(s, ref, Date.now())
    },
    sessions: () => sessions,
    setDefaultScenario(ref) {
      defaultScenario = ref
    },
    outage: ms => startOutage(ms),
    sendLater(sessionId, msg) {
      const s = sessions.find(x => x.start.session_id === sessionId)
      if (!s) throw new Error(`no session ${sessionId}`)
      if (msg.type === 'transcript_update') s.transcript.push(msg)
      if (s.ws.readyState === s.ws.OPEN && Date.now() >= outageUntil) s.ws.send(JSON.stringify(msg))
      else s.backlog.push(msg)
    },
    async close() {
      clearInterval(watchdog)
      sessions.forEach(s => s.timers.forEach(clearTimeout))
      wss.clients.forEach(c => c.terminate())
      await new Promise<void>(resolve => wss.close(() => resolve()))
      prepWss.clients.forEach(c => c.terminate())
      await new Promise<void>(resolve => prepWss.close(() => resolve()))
      await new Promise<void>(resolve => http.close(() => resolve()))
    },
  }
}

function summarize(msg: ContractMessage): string {
  switch (msg.type) {
    case 'capture_gap':
      return `${msg.from_ms}-${msg.to_ms}ms (${msg.reason})`
    case 'capture_status':
      return `${msg.state}${msg.reason ? ` (${msg.reason})` : ''}`
    case 'ui_feedback':
      return `${msg.action} ${msg.cue_id}`
    case 'teammate_note':
      return `${msg.sender.name}: "${msg.text}"`
    default:
      return ''
  }
}
