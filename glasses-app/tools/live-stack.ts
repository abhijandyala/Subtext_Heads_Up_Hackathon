// The real stack for recorded checks (S2 live-check, S3 runs-check):
// - the real speech service (../speech-service with your keys) on its own port and state folder
// - notes-service with the FAKE Telegram (a temporary database)
// - Even's simulator running the glasses app
// - a small recording proxy between the app and the speech service. It forwards every contract
//   message both ways, timestamps them, keeps the app's dev reports (what the lens shows) for
//   itself, and can press Start and End.
// Audio is macOS speech played into BlackHole (the simulator's mic), or the Mac mic with `live`.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { reachable, waitFor } from './harness'
import { decodeAudioFrame, samplesToMs } from '../src/contract/audio-frame'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
export const SPEECH_DIR = fileURLToPath(new URL('../../speech-service/', import.meta.url))
export const PORTS = { proxy: 8788, speech: 8789, notes: 8796, sim: 9901 }
const VITE = 'http://localhost:5173'
const SIM = `http://127.0.0.1:${PORTS.sim}`
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export interface Rec { t: number; dir: 'app→svc' | 'svc→app'; msg: Record<string, any> }
export interface LensReport { t: number; session_id: string; shown: Record<string, string | null> }
export interface Spoken { text: string; from_s: number; to_s: number; voice: string; tag?: string }
export interface Line { text: string; /** Silence after it, in seconds. */ pause: number; voice?: string; tag?: string }

type NotesService = Awaited<ReturnType<(typeof import('../../notes-service/src/service.ts'))['startService']>>
type FakeTg = InstanceType<(typeof import('../../notes-service/tools/fake-telegram/server.ts'))['FakeTelegram']>

export async function startLiveStack(opts: { work: string; log: (l: string) => void; live?: boolean; mic?: string; /** Extra environment for the speech service (S6: a broken AI address). */ speechEnv?: NodeJS.ProcessEnv }) {
  const { work, log } = opts
  mkdirSync(`${work}run`, { recursive: true })
  const children: ChildProcess[] = []
  const background = (cmd: string, argv: string[], o: { cwd: string; env?: NodeJS.ProcessEnv; logFile: string }) => {
    const child = spawn(cmd, argv, { cwd: o.cwd, env: { ...process.env, ...o.env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout?.on('data', d => appendFileSync(o.logFile, d))
    child.stderr?.on('data', d => appendFileSync(o.logFile, d))
    children.push(child)
    return child
  }
  const killAll = () => {
    for (const c of children.splice(0))
      try {
        if (c.pid) process.kill(-c.pid, 'SIGTERM')
      } catch {
        /* gone */
      }
  }
  process.on('SIGINT', () => (killAll(), process.exit(130)))

  const T0 = Date.now()
  const now = () => Date.now() - T0
  const records: Rec[] = []
  const lensReports: LensReport[] = []
  /** The phone screen's text, each time the app reported it (`phone_report`). */
  const phoneReports: Array<{ t: number; hash: string; text: string }> = []
  let appSocket: WebSocket | null = null
  let audioFrames = 0
  /** Every audio frame the app sent: when the proxy got it, its seq and its place on the session's audio clock. */
  const frameLog: Array<{ t: number; seq: number; at_ms: number }> = []
  let tg: FakeTg | null = null
  let svc: NotesService | null = null
  let proxyClose: (() => void) | null = null
  const dbDir = mkdtempSync(join(tmpdir(), 'live-stack-'))

  const keys = existsSync(`${SPEECH_DIR}.env`) ? readFileSync(`${SPEECH_DIR}.env`, 'utf8') : ''
  const has = (k: string) => new RegExp(`^${k}=\\S+`, 'm').test(keys) || !!process.env[k]
  const stop = async () => {
    killAll()
    proxyClose?.()
    await svc?.stop().catch(() => {})
    await tg?.stop().catch(() => {})
    rmSync(dbDir, { recursive: true, force: true })
  }

  try {
    if (!existsSync(`${SPEECH_DIR}node_modules`)) throw new Error('run npm install in speech-service/ first')
    log(`keys: Deepgram ${has('DEEPGRAM_API_KEY') ? 'yes' : 'NO'} · AI ${has('OPENAI_API_KEY') || has('ANTHROPIC_API_KEY') ? 'yes' : 'NO'} (values never printed)`)

    // 1. The speech service, its own port and state (the extraction cache makes reruns quick).
    background('npx', ['tsx', '--env-file-if-exists=.env', 'src/main.ts', '--port', String(PORTS.speech)], { cwd: SPEECH_DIR, env: { STATE_DIR: `${work}state`, ...opts.speechEnv }, logFile: `${work}run/speech-service.log` })
    await waitFor('the speech service', () => reachable(`http://localhost:${PORTS.speech}/health`), 30_000)
    const health = (await (await fetch(`http://localhost:${PORTS.speech}/health`)).json()) as { ai: string; stt: string }
    log(`speech service: ai ${health.ai} · stt ${health.stt}`)

    // 2. notes-service with the fake Telegram, prep linked to the speech service.
    const { startService } = await import('../../notes-service/src/service.ts')
    const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
    const { Teammate } = await import('../../notes-service/tools/fake-telegram/teammate.ts')
    tg = await new FakeTelegram('123456:fake-test-token').start()
    svc = await startService(
      { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dbDir, 'n.db'), port: PORTS.notes, pollTimeoutS: 1, prepUrl: `ws://localhost:${PORTS.speech}/prep` },
      { log: l => appendFileSync(`${work}run/notes-service.log`, `${l}\n`) },
    )
    const service = svc
    const fakeTg = tg
    const phone = async (method: string, path: string, body?: unknown) =>
      (await (await fetch(`http://127.0.0.1:${PORTS.notes}${path}`, { method, headers: { authorization: `Bearer ${service.ownerToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })).json()) as Record<string, any>

    // 3. The recording proxy.
    const http = createServer((_, res) => res.writeHead(404).end())
    const wss = new WebSocketServer({ server: http })
    wss.on('connection', (app, req) => {
      appSocket = app
      const up = new WebSocket(`ws://localhost:${PORTS.speech}${req.url ?? '/session'}`)
      const queue: Array<{ data: Buffer; binary: boolean }> = []
      up.on('open', () => queue.splice(0).forEach(q => up.send(q.data, { binary: q.binary })))
      app.on('message', (data, binary) => {
        if (binary) {
          audioFrames++
          try {
            const f = decodeAudioFrame(new Uint8Array(data as Buffer))
            frameLog.push({ t: now(), seq: f.seq, at_ms: Math.round(samplesToMs(f.sampleOffset)) })
          } catch {
            /* not ours to judge */
          }
        }
        else {
          const msg = JSON.parse(String(data)) as Record<string, any>
          // The app stamps each report with when the lens was written (it holds them through an outage).
          if (msg.type === 'dev_lens') return void lensReports.push({ t: typeof msg.wall === 'number' ? msg.wall - T0 : now(), session_id: String(msg.session_id ?? ''), shown: msg.shown })
          if (msg.type === 'dev_phone') return void phoneReports.push({ t: now(), hash: String(msg.hash ?? ''), text: String(msg.text ?? '') })
          if (String(msg.type).startsWith('dev_')) return
          records.push({ t: now(), dir: 'app→svc', msg })
        }
        if (up.readyState === WebSocket.OPEN) up.send(data as Buffer, { binary })
        else queue.push({ data: data as Buffer, binary })
      })
      up.on('message', (data, binary) => {
        if (!binary) records.push({ t: now(), dir: 'svc→app', msg: JSON.parse(String(data)) })
        if (app.readyState === WebSocket.OPEN) app.send(data as Buffer, { binary })
      })
      app.on('close', () => up.close())
      up.on('close', () => app.close())
      up.on('error', () => {})
    })
    await new Promise<void>(r => http.listen(PORTS.proxy, () => r()))
    proxyClose = () => (wss.close(), http.close())
    /** S6: the network goes away for `ms`: the app's socket is cut and nothing listens (reconnects are refused). */
    const outage = (ms: number) => {
      http.close()
      for (const c of wss.clients) c.terminate()
      setTimeout(() => http.listen(PORTS.proxy), ms)
    }
    let devN = 0
    const dev = (cmd: string) => appSocket?.send(JSON.stringify({ v: 0, type: 'dev', msg_id: `stack-dev-${++devN}`, cmd }))

    const stack = {
      health,
      hasAi: has('OPENAI_API_KEY') || has('ANTHROPIC_API_KEY'),
      svc: service,
      tg: fakeTg,
      phone,
      records,
      lensReports,
      now,
      audioFrames: () => audioFrames,
      stop,
      /** A dev command to the app (start, end, mic_fault_on, …). */
      dev,
      outage,
      frameLog,
      ownerToken: service.ownerToken,
      notesUrl: `http://localhost:${PORTS.notes}`,

      /** Wait for an outline about the current material, after the model's extraction of `sources` sources. */
      async waitOutline(talkId: string, sources: number) {
        await waitFor('the real outline', async () => {
          const v = await phone('GET', `/talks/${talkId}/prep`)
          const extractions = (readFileSync(`${work}run/speech-service.log`, 'utf8').match(/extraction for|extraction from cache/g) ?? []).length
          return !v.pending && !!v.prep && !v.simulated && (extractions >= sources || !stack.hasAi)
        }, 120_000)
        await sleep(500)
        return phone('GET', `/talks/${talkId}/prep`)
      },

      /** A teammate pairs through an invite link, the way T2 does it. */
      async pairTeammate(talkId: string, recipient: string, user = { id: 501, first_name: 'Adhvik' }) {
        const mate = new Teammate(fakeTg, user)
        const invite = await phone('POST', `/talks/${talkId}/invites`, { recipient })
        mate.open(invite.token)
        await waitFor('the invite card', async () => mate.inbox().some(m => fakeTg.buttons(user.id, m.message_id).some(b => b.startsWith('join:'))), 5000)
        mate.join()
        await waitFor('pairing', async () => service.store.activePairing(user.id)?.talk_id === talkId, 5000)
        return mate
      },

      /**
       * Vite (if not running) and the simulator with the app, wired to the proxy and the notes relay.
       * `phoneSetup`: the app is set up like a real phone (a setup link with the laptop service and
       * phone token), so it gets its own relay token and forwards the review (S5).
       */
      async startSimulator(talkId: string, wearer: string, o: { phoneSetup?: boolean } = {}) {
        if (!(await reachable(VITE))) {
          background('npx', ['vite', '--port', '5173', '--strictPort'], { cwd: ROOT, logFile: `${work}run/vite.log` })
          await waitFor('Vite', () => reachable(VITE), 30_000)
        }
        const wiring: Record<string, string> = o.phoneSetup
          ? { service: `http://localhost:${PORTS.notes}`, phone_token: service.ownerToken }
          : { notes: `ws://localhost:${PORTS.notes}/relay`, notes_token: (await phone('POST', `/talks/${talkId}/app-token`)).app_token as string }
        const appUrl = `${VITE}/?${new URLSearchParams({ autostart: '0', gateway: `ws://localhost:${PORTS.proxy}/session`, ...wiring, talk: talkId, wearer })}`
        const mic = opts.live ? (opts.mic ?? 'coreaudio:BuiltInMicrophoneDevice') : 'coreaudio:BlackHole2ch_UID'
        background('npx', ['evenhub-simulator', appUrl, '--automation-port', String(PORTS.sim), '--aid', mic], { cwd: ROOT, logFile: `${work}run/simulator.log` })
        await waitFor('the app in the simulator', async () => {
          try {
            return (await (await fetch(`${SIM}/api/console`)).text()).includes('[app] page created') && appSocket !== null
          } catch {
            return false
          }
        }, 60_000)
        log(`simulator up (mic: ${opts.live ? mic : 'BlackHole ← the recording'})`)
        await sleep(1500)
      },

      phoneReports,
      /** The phone screen inside the simulator: its route and text, fresh. */
      async phoneScreen() {
        const n = phoneReports.length
        dev('phone_report')
        await waitFor('the phone report', async () => phoneReports.length > n, 5000).catch(() => {})
        return phoneReports.at(-1) ?? { t: now(), hash: '', text: '' }
      },
      /** Save a screenshot of the phone screen (the simulator's WebView). */
      async phoneShot(file: string) {
        writeFileSync(file, new Uint8Array(await (await fetch(`${SIM}/api/screenshot/webview`)).arrayBuffer()))
      },
      /** Save a screenshot of the glasses. */
      async glassesShot(file: string) {
        writeFileSync(file, new Uint8Array(await (await fetch(`${SIM}/api/screenshot/glasses`)).arrayBuffer()))
      },

      /** Start a session; returns its ID and when the service saw session_start. */
      async startSession() {
        const before = new Set(records.filter(r => r.msg.type === 'session_start').map(r => r.msg.session_id))
        dev('start')
        await waitFor('session_start', async () => records.some(r => r.msg.type === 'session_start' && !before.has(r.msg.session_id)), 10_000)
        const rec = records.find(r => r.msg.type === 'session_start' && !before.has(r.msg.session_id))!
        await sleep(1200) // the mic is armed after the page container is up
        return { session_id: String(rec.msg.session_id), t: rec.t }
      },

      /** End the session and wait for its review. */
      async endSession(sessionId: string) {
        dev('end')
        await waitFor('the review', async () => records.some(r => r.msg.type === 'session_review' && r.msg.session_id === sessionId), 25_000).catch(() => log('no review within 25 s'))
        return records.find(r => r.msg.type === 'session_review' && r.msg.session_id === sessionId)?.msg
      },

      /** Save every lens change as a PNG named by its time since `t0`, until the returned stop(). */
      frames(dir: string, t0: number) {
        mkdirSync(dir, { recursive: true })
        const saved: Array<{ t: number; file: string }> = []
        let on = true
        void (async () => {
          let last = ''
          while (on) {
            try {
              const png = new Uint8Array(await (await fetch(`${SIM}/api/screenshot/glasses`)).arrayBuffer())
              const hash = createHash('sha1').update(png).digest('hex')
              if (hash !== last) {
                last = hash
                const t = Math.max(0, now() - t0)
                const file = `${String(saved.length).padStart(3, '0')}-t${String(t).padStart(6, '0')}.png`
                writeFileSync(`${dir}${file}`, png)
                saved.push({ t, file })
              }
            } catch {
              /* simulator busy */
            }
            await sleep(200)
          }
        })()
        return { saved, stop: () => void (on = false) }
      },

      /** macOS speech laid out with real silences. `voice` per line (Samantha by default). */
      buildTrack(name: string, lines: Line[], lead = 1) {
        const dir = `${work}run/track-${name}/`
        rmSync(dir, { recursive: true, force: true })
        mkdirSync(dir, { recursive: true })
        const parts: string[] = []
        const spoken: Spoken[] = []
        let t = lead
        const silence = (s: number, n: string) => {
          execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', String(s), '-c:a', 'pcm_s16le', `${dir}${n}.wav`])
          parts.push(`${dir}${n}.wav`)
        }
        silence(lead, 'lead')
        lines.forEach((l, i) => {
          const voice = l.voice ?? 'Samantha'
          execFileSync('say', ['-v', voice, '-r', '175', '-o', `${dir}l${i}.aiff`, l.text])
          execFileSync('ffmpeg', ['-v', 'error', '-i', `${dir}l${i}.aiff`, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', `${dir}l${i}.wav`])
          const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${dir}l${i}.wav`], { encoding: 'utf8' }).trim())
          parts.push(`${dir}l${i}.wav`)
          spoken.push({ text: l.text, from_s: t, to_s: t + dur, voice, tag: l.tag })
          t += dur
          silence(l.pause, `p${i}`)
          t += l.pause
        })
        writeFileSync(`${dir}list.txt`, parts.map(p => `file '${p}'`).join('\n'))
        execFileSync('ffmpeg', ['-v', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}list.txt`, '-c', 'copy', `${dir}track.wav`])
        return { file: `${dir}track.wav`, spoken, length_s: t }
      },

      /** Play a track into BlackHole (the simulator's mic). Resolves when it has finished. */
      play(file: string) {
        const player = background('ffmpeg', ['-v', 'error', '-re', '-i', file, '-f', 'audiotoolbox', '-audio_device_index', '0', '-'], { cwd: ROOT, logFile: `${work}run/player.log` })
        return { done: new Promise<void>(r => player.on('exit', () => r())) }
      },
    }
    return stack
  } catch (err) {
    await stop()
    throw err
  }
}

export type LiveStack = Awaited<ReturnType<typeof startLiveStack>>

/** What happened in one session, relative to its session_start. */
export function sessionView(stack: LiveStack, sessionId: string, t0: number) {
  const mine = stack.records.filter(r => r.msg.session_id === sessionId)
  const rel = (t: number) => t - t0
  const of = (type: string) => mine.filter(r => r.msg.type === type)
  const pauses = of('pause_start').map(r => {
    const end = of('pause_end').find(e => e.msg.pause_id === r.msg.pause_id)
    return { id: String(r.msg.pause_id), t: rel(r.t), at_ms: Number(r.msg.at_ms), end_t: end ? rel(end.t) : Infinity }
  })
  const lens = stack.lensReports
    .filter(l => l.session_id === sessionId)
    .map(l => ({ t: rel(l.t), cue: l.shown.cue ?? null, mate: l.shown.mate ?? null, status: l.shown.status ?? null }))
    .sort((a, b) => a.t - b.t)
  const finals = of('transcript_update')
    .filter(r => r.msg.final)
    .map(r => ({ t: rel(r.t), id: String(r.msg.utterance_id), text: String(r.msg.text), start_ms: Number(r.msg.start_ms), end_ms: Number(r.msg.end_ms), speaker: String(r.msg.speaker) }))
  const shows = of('cue_show').map(r => ({ t: rel(r.t), id: String(r.msg.cue_id), kind: String(r.msg.kind), label: String(r.msg.label), text: String(r.msg.text), pause_id: r.msg.pause_id as string | undefined }))
  const updates = of('cue_update').map(r => ({ t: rel(r.t), id: String(r.msg.cue_id), text: String(r.msg.text ?? '') }))
  const clears = of('cue_clear').map(r => ({ t: rel(r.t), id: String(r.msg.cue_id), reason: String(r.msg.reason), utt: r.msg.evidence_utterance_id as string | undefined }))
  const statuses = of('service_status').map(r => `${r.msg.state}${r.msg.reason ? ` (${r.msg.reason})` : ''}`)
  const review = of('session_review')[0]?.msg
  return { mine, rel, of, pauses, lens, finals, shows, updates, clears, statuses, review }
}
export type SessionView = ReturnType<typeof sessionView>

/** Save a session's messages, lens reports and transcript into `dir`. */
export function saveSession(dir: string, v: SessionView) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}messages.jsonl`, v.mine.map(r => JSON.stringify({ t_ms: v.rel(r.t), dir: r.dir, msg: r.msg })).join('\n') + '\n')
  writeFileSync(`${dir}lens.jsonl`, v.lens.map(l => JSON.stringify(l)).join('\n') + '\n')
  writeFileSync(`${dir}transcript.txt`, v.finals.map(f => `${(f.start_ms / 1000).toFixed(2)}–${(f.end_ms / 1000).toFixed(2)} s  [${f.speaker}]  ${f.text}`).join('\n') + '\n')
  if (v.review) writeFileSync(`${dir}review.json`, JSON.stringify(v.review, null, 2))
}

/** A readable timeline: what was spoken, heard, cued and shown, in order. */
export function timeline(v: SessionView, spoken: Spoken[], playOffsetMs: number) {
  return [
    ...spoken.map(s => ({ t: Math.round(playOffsetMs + s.from_s * 1000), what: `spoken${s.voice !== 'Samantha' ? ` (${s.voice}, the judge)` : ''}: “${s.text}”` })),
    ...v.finals.map(f => ({ t: f.t, what: `transcript (final): “${f.text}”` })),
    ...v.pauses.map(p => ({ t: p.t, what: `pause_start ${p.id}` })),
    ...v.shows.map(s => ({ t: s.t, what: `cue_show ${s.id} · ${s.kind} · ${s.label} · “${s.text}”${s.pause_id ? ` (in ${s.pause_id})` : ''}` })),
    ...v.updates.map(u => ({ t: u.t, what: `cue_update ${u.id} · “${u.text}”` })),
    ...v.clears.map(c => ({ t: c.t, what: `cue_clear ${c.id} · ${c.reason}` })),
    ...v.lens
      .filter((l, i) => i === 0 || l.cue !== v.lens[i - 1].cue || l.mate !== v.lens[i - 1].mate || l.status !== v.lens[i - 1].status)
      .map(l => ({ t: l.t, what: `lens: cue “${l.cue ?? ''}” · teammate “${l.mate ?? ''}” · status “${l.status ?? ''}”` })),
  ]
    .sort((a, b) => a.t - b.t)
    .map(e => `| ${e.t} | ${e.what.replace(/\|/g, '/')} |`)
}
