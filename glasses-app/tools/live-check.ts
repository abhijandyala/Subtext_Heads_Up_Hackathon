// S2: the brief's integration check through the REAL stack, recorded.
//   npm run live-check            → a spoken recording played into the simulator's mic (BlackHole), unattended
//   npm run live-check -- --live  → your voice on the Mac mic; read the lines it prints
//
// Runs:
// - the real speech service (../speech-service, with your keys) on :8789, with its own state folder
// - notes-service on :8796 with the FAKE Telegram and a scripted teammate (a temporary database)
// - the sample deck and script, added through the phone API
// - Even's simulator with the real glasses app
//
// The app talks to the speech service through a small recording proxy on :8788. It forwards
// every contract message both ways, timestamps them, and keeps the app's dev reports (what the
// lens shows) for itself. It can also press Start and End.
//
// The check (Abhi's brief, "one early integration check"):
//  1. speak, pause → a real cue on the lens
//  2. "Our first customer signed up within…" pause → "48 hours" on the lens
//  3. say "two days" → that cue clears as spoken
//  4. a Telegram note sent during speech shows at the next pause
// Saved to evidence/s2/<recording|live>/: lens frames, the service's messages with timestamps, the
// transcript, the review, and README.md with pass/fail. Exits non-zero if a check fails.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { WebSocket, WebSocketServer } from 'ws'
import { pasteToUnits, pdfToUnits, type PdfLib } from '../src/phone/extract'
import { reachable, waitFor } from './harness'

const { values: args } = parseArgs({ options: { live: { type: 'boolean', default: false }, keep: { type: 'boolean', default: false } } })
const LIVE = args.live
const ROOT = fileURLToPath(new URL('../', import.meta.url))
const SPEECH_DIR = fileURLToPath(new URL('../../speech-service/', import.meta.url))
const WORK = fileURLToPath(new URL('./live-check-out/', import.meta.url))
const OUT = fileURLToPath(new URL(`../../evidence/s2/${LIVE ? 'live' : 'recording'}/`, import.meta.url))
const PORTS = { proxy: 8788, speech: 8789, notes: 8796, sim: 9901 }
const VITE = 'http://localhost:5173'
const SIM = `http://127.0.0.1:${PORTS.sim}`
const ADHVIK = { id: 501, first_name: 'Adhvik' }
const NOTE = 'Mention the clinic pilot'
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const log = (l: string) => {
  console.log(`[live-check] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}

/** What is spoken, in order. `pause` is the silence after the line, in seconds. */
const LINES: Array<{ text: string; pause: number; note?: true }> = [
  { text: 'Speakers lose their place when a question changes the order of the talk.', pause: 2.5 },
  { text: 'We help speakers keep their place.', pause: 2 },
  { text: 'Our first customer signed up within', pause: 3.5 },
  { text: 'two days, and pays thirty dollars a month.', pause: 3.5, note: true },
  { text: 'Our ask is two introductions to schools that run debate clubs.', pause: 2.5 },
]

rmSync(`${WORK}run`, { recursive: true, force: true })
mkdirSync(`${WORK}run`, { recursive: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(`${OUT}frames`, { recursive: true })
writeFileSync(`${WORK}run.log`, '')

const children: ChildProcess[] = []
const background = (cmd: string, argv: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; logFile: string }) => {
  const child = spawn(cmd, argv, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout?.on('data', d => appendFileSync(opts.logFile, d))
  child.stderr?.on('data', d => appendFileSync(opts.logFile, d))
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

// ── the recording: macOS speech, laid out with real silences ────────────────
interface Spoken { text: string; from_s: number; to_s: number; note?: true }
function buildTrack(): { file: string; spoken: Spoken[]; length_s: number } {
  const dir = `${WORK}run/track/`
  mkdirSync(dir, { recursive: true })
  const parts: string[] = []
  const spoken: Spoken[] = []
  let t = 1
  const silence = (s: number, name: string) => {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', String(s), '-c:a', 'pcm_s16le', `${dir}${name}.wav`])
    parts.push(`${dir}${name}.wav`)
  }
  silence(1, 'lead')
  LINES.forEach((l, i) => {
    execFileSync('say', ['-v', 'Samantha', '-r', '175', '-o', `${dir}l${i}.aiff`, l.text])
    execFileSync('ffmpeg', ['-v', 'error', '-i', `${dir}l${i}.aiff`, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', `${dir}l${i}.wav`])
    const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${dir}l${i}.wav`], { encoding: 'utf8' }).trim())
    parts.push(`${dir}l${i}.wav`)
    spoken.push({ text: l.text, from_s: t, to_s: t + dur, note: l.note })
    t += dur
    silence(l.pause, `p${i}`)
    t += l.pause
  })
  writeFileSync(`${dir}list.txt`, parts.map(p => `file '${p}'`).join('\n'))
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}list.txt`, '-c', 'copy', `${dir}track.wav`])
  return { file: `${dir}track.wav`, spoken, length_s: t }
}

// ── the recording proxy between the app and the speech service ──────────────
interface Rec { t: number; dir: 'app→svc' | 'svc→app'; msg: Record<string, any> }
const records: Rec[] = []
const lensReports: Array<{ t: number; shown: Record<string, string | null> }> = []
let appSocket: WebSocket | null = null
let audioFrames = 0
const T0 = Date.now()
const now = () => Date.now() - T0
function startProxy() {
  const http = createServer((_, res) => res.writeHead(404).end())
  const wss = new WebSocketServer({ server: http })
  wss.on('connection', (app, req) => {
    appSocket = app
    const up = new WebSocket(`ws://localhost:${PORTS.speech}${req.url ?? '/session'}`)
    const queue: Array<{ data: Buffer | string; binary: boolean }> = []
    up.on('open', () => queue.splice(0).forEach(q => up.send(q.data, { binary: q.binary })))
    app.on('message', (data, binary) => {
      if (binary) audioFrames++
      else {
        const msg = JSON.parse(String(data)) as Record<string, any>
        if (msg.type === 'dev_lens') return void lensReports.push({ t: now(), shown: msg.shown })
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
    const close = () => (app.close(), up.close())
    app.on('close', close)
    up.on('close', () => app.close())
    up.on('error', () => {})
  })
  return new Promise<{ close: () => void }>(r => http.listen(PORTS.proxy, () => r({ close: () => (wss.close(), http.close()) })))
}
let devN = 0
const dev = (cmd: string) => appSocket?.send(JSON.stringify({ v: 0, type: 'dev', msg_id: `live-check-dev-${++devN}`, cmd }))

// ── lens frames: every change, with its time ────────────────────────────────
const frames: Array<{ t: number; file: string }> = []
let framing = false
async function frameLoop(sessionStartT: () => number | null) {
  framing = true
  let last = ''
  while (framing) {
    try {
      const png = new Uint8Array(await (await fetch(`${SIM}/api/screenshot/glasses`)).arrayBuffer())
      const hash = createHash('sha1').update(png).digest('hex')
      if (hash !== last) {
        last = hash
        const t = now() - (sessionStartT() ?? now())
        const file = `${String(frames.length).padStart(3, '0')}-t${String(Math.max(0, t)).padStart(6, '0')}.png`
        writeFileSync(`${OUT}frames/${file}`, png)
        frames.push({ t, file })
      }
    } catch {
      /* simulator busy */
    }
    await sleep(200)
  }
}

// ── run ──────────────────────────────────────────────────────────────────────
interface Check { step: string; expect: string; got: string; pass: boolean }
const checks: Check[] = []
let code = 1
let notesSvc: Awaited<ReturnType<typeof import('../../notes-service/src/service.ts')['startService']>> | null = null
let tg: InstanceType<(typeof import('../../notes-service/tools/fake-telegram/server.ts'))['FakeTelegram']> | null = null
let proxy: { close: () => void } | null = null
const dbDir = mkdtempSync(join(tmpdir(), 'live-check-'))

try {
  if (!existsSync(`${SPEECH_DIR}node_modules`)) throw new Error('run npm install in speech-service/ first')
  const keys = existsSync(`${SPEECH_DIR}.env`) ? readFileSync(`${SPEECH_DIR}.env`, 'utf8') : ''
  const has = (k: string) => new RegExp(`^${k}=\\S+`, 'm').test(keys) || !!process.env[k]
  log(`keys: Deepgram ${has('DEEPGRAM_API_KEY') ? 'yes' : 'NO'} · AI ${has('OPENAI_API_KEY') || has('ANTHROPIC_API_KEY') ? 'yes' : 'NO'} (values never printed)`)

  // 1. The speech service, its own port and state (the extraction cache makes reruns quick).
  background('npx', ['tsx', '--env-file-if-exists=.env', 'src/main.ts', '--port', String(PORTS.speech)], {
    cwd: SPEECH_DIR,
    env: { STATE_DIR: `${WORK}state` },
    logFile: `${WORK}run/speech-service.log`,
  })
  await waitFor('the speech service', () => reachable(`http://localhost:${PORTS.speech}/health`), 30_000)
  const health = await (await fetch(`http://localhost:${PORTS.speech}/health`)).json()
  log(`speech service: ai ${health.ai} · stt ${health.stt}`)

  // 2. notes-service with the fake Telegram, prep linked to the speech service.
  const { startService } = await import('../../notes-service/src/service.ts')
  const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
  const { Teammate } = await import('../../notes-service/tools/fake-telegram/teammate.ts')
  tg = await new FakeTelegram('123456:fake-test-token').start()
  notesSvc = await startService(
    { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dbDir, 'n.db'), port: PORTS.notes, pollTimeoutS: 1, prepUrl: `ws://localhost:${PORTS.speech}/prep` },
    { log: l => appendFileSync(`${WORK}run/notes-service.log`, `${l}\n`) },
  )
  const svc = notesSvc
  const phone = async (method: string, path: string, body?: unknown) =>
    (await (await fetch(`http://127.0.0.1:${PORTS.notes}${path}`, { method, headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })).json()) as Record<string, any>
  const fixtures = `${ROOT}public/fixtures/`
  const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib
  await phone('POST', '/talks/talk-demo/sources', { name: 'Sample pitch deck', format: 'pdf', units: await pdfToUnits(new Uint8Array(readFileSync(`${fixtures}pitch-deck.pdf`)), lib) })
  await phone('POST', '/talks/talk-demo/sources', { name: 'Sample script', format: 'text', units: pasteToUnits(readFileSync(`${fixtures}script.txt`, 'utf8')) })
  // The outline the speaker sees, once the model's extraction is in (the speech service logs each one).
  await waitFor('the real outline', async () => {
    const v = await phone('GET', '/talks/talk-demo/prep')
    const extractions = (readFileSync(`${WORK}run/speech-service.log`, 'utf8').match(/extraction (for|from cache)|from cache/g) ?? []).length
    return !v.pending && !!v.prep && !v.simulated && (extractions >= 2 || !has('OPENAI_API_KEY'))
  }, 90_000)
  await sleep(500)
  const outline = await phone('GET', '/talks/talk-demo/prep')
  const points = outline.prep.sections.flatMap((s: any) => s.points)
  writeFileSync(`${OUT}outline.json`, JSON.stringify({ simulated: outline.simulated, sections: outline.prep.sections.map((s: any) => ({ title: s.title, points: s.points.map((p: any) => ({ summary: p.summary, details: p.details, source: p.sources[0]?.ref })) })), conflicts: outline.conflicts.map((c: any) => ({ subject: c.subject, options: c.options.map((o: any) => o.value) })) }, null, 2))
  const fc = points.find((p: any) => /48 hours/.test(`${p.summary} ${p.details.join(' ')}`))
  checks.push({ step: 'Material: the sample deck and script, through the real service', expect: 'an outline (not simulated) with "First customer within 48 hours"', got: `${outline.prep.sections.length} sections, ${points.length} points; ${fc ? `“${fc.summary}”` : 'no 48 hours point'}`, pass: !outline.simulated && !!fc })

  // 3. A teammate pairs through the invite link.
  const adhvik = new Teammate(tg, ADHVIK)
  const invite = await phone('POST', '/talks/talk-demo/invites', { recipient: 'p-abhi' })
  adhvik.open(invite.token)
  await waitFor('the invite card', async () => adhvik.inbox().some(m => tg!.buttons(ADHVIK.id, m.message_id).some(b => b.startsWith('join:'))), 5000)
  adhvik.join()
  await waitFor('pairing', async () => svc.store.activePairing(ADHVIK.id)?.talk_id === 'talk-demo', 5000)
  const appToken = (await phone('POST', '/talks/talk-demo/app-token')).app_token as string

  // 4. The proxy, Vite, the simulator.
  proxy = await startProxy()
  if (!(await reachable(VITE))) {
    background('npx', ['vite', '--port', '5173', '--strictPort'], { cwd: ROOT, logFile: `${WORK}run/vite.log` })
    await waitFor('Vite', () => reachable(VITE), 30_000)
  }
  const appUrl = `${VITE}/?${new URLSearchParams({ autostart: '0', gateway: `ws://localhost:${PORTS.proxy}/session`, notes: `ws://localhost:${PORTS.notes}/relay`, notes_token: appToken, talk: 'talk-demo', wearer: 'p-abhi' })}`
  // LIVE_CHECK_AID picks another input for --live (an external mic: see `ffmpeg -f avfoundation -list_devices true -i ''`).
  const mic = LIVE ? (process.env.LIVE_CHECK_AID ?? 'coreaudio:BuiltInMicrophoneDevice') : 'coreaudio:BlackHole2ch_UID'
  background('npx', ['evenhub-simulator', appUrl, '--automation-port', String(PORTS.sim), '--aid', mic], { cwd: ROOT, logFile: `${WORK}run/simulator.log` })
  await waitFor('the app in the simulator', async () => {
    try {
      return (await (await fetch(`${SIM}/api/console`)).text()).includes('[app] page created') && appSocket !== null
    } catch {
      return false
    }
  }, 60_000)
  log(`simulator up (mic: ${LIVE ? mic : 'BlackHole ← the recording'})`)
  await sleep(1500)

  // 5. Start, speak, send the note during speech, End.
  const track = LIVE ? null : buildTrack()
  dev('start')
  await waitFor('session_start', async () => records.some(r => r.msg.type === 'session_start'), 10_000)
  const sessionT = records.find(r => r.msg.type === 'session_start')!.t
  void frameLoop(() => sessionT)
  await sleep(1200) // the mic is armed after the page container is up
  const playT = now()
  let noteSentT: number | null = null
  const spoken: Spoken[] = track?.spoken ?? []
  if (track) {
    const player = background('ffmpeg', ['-v', 'error', '-re', '-i', track.file, '-f', 'audiotoolbox', '-audio_device_index', '0', '-'], { cwd: ROOT, logFile: `${WORK}run/player.log` })
    const noteLine = track.spoken.find(s => s.note)!
    await sleep((noteLine.from_s + 0.6) * 1000)
    adhvik.say(NOTE)
    noteSentT = now()
    log('teammate note sent during speech')
    await new Promise(r => player.on('exit', r))
    await sleep(1500)
  } else {
    // Follows your speech: the note goes out when the transcript hears "two days" (you're still
    // speaking), and the run ends a few seconds after "debate clubs" (or after 2 minutes).
    console.log('\n──── Read these aloud now, with a pause of a second or two after each line ────\n')
    for (const l of LINES) console.log(`   ${l.text}${l.note ? '      ← a Telegram note is sent while you say this' : ''}\n`)
    const heard = (re: RegExp, final?: boolean) => records.some(r => r.msg.type === 'transcript_update' && (final === undefined || r.msg.final === final) && re.test(String(r.msg.text)))
    const t0 = now()
    while (now() - t0 < 120_000 && !heard(/debate|clubs/i, true)) {
      if (noteSentT === null && heard(/\b(two|2)\b.*\bdays?\b|\bdays\b/i)) {
        adhvik.say(NOTE)
        noteSentT = now()
        log('teammate note sent during speech')
      }
      await sleep(100)
    }
    if (noteSentT === null) log('never heard "two days": no note was sent')
    await sleep(3000)
  }
  dev('end')
  await waitFor('the review', async () => records.some(r => r.msg.type === 'session_review'), 20_000).catch(() => log('no review within 20 s'))
  framing = false
  await sleep(300)

  // 6. What happened, relative to session start.
  const rel = (t: number) => t - sessionT
  const of = (type: string) => records.filter(r => r.msg.type === type)
  const pauses = of('pause_start').map(r => ({ id: r.msg.pause_id as string, t: rel(r.t), at_ms: r.msg.at_ms as number, end: of('pause_end').find(e => e.msg.pause_id === r.msg.pause_id) }))
  const pauseEndT = (p: (typeof pauses)[number]) => (p.end ? rel(p.end.t) : Infinity)
  const lens = lensReports.map(l => ({ t: rel(l.t), cue: l.shown.cue ?? null, mate: l.shown.mate ?? null, status: l.shown.status ?? null }))
  const finals = of('transcript_update').filter(r => r.msg.final).map(r => ({ t: rel(r.t), id: r.msg.utterance_id, text: r.msg.text as string, start_ms: r.msg.start_ms, end_ms: r.msg.end_ms, speaker: r.msg.speaker }))
  const shows = of('cue_show').map(r => ({ t: rel(r.t), id: r.msg.cue_id as string, label: r.msg.label as string, text: r.msg.text as string, pause_id: r.msg.pause_id }))
  const clears = of('cue_clear').map(r => ({ t: rel(r.t), id: r.msg.cue_id as string, reason: r.msg.reason as string, utt: r.msg.evidence_utterance_id as string | undefined }))
  const statuses = of('service_status').map(r => `${r.msg.state}${r.msg.reason ? ` (${r.msg.reason})` : ''}`)

  // Check 1: speak, pause → a real cue on the lens during the first pause.
  const p1 = pauses[0]
  const lensInP1 = p1 ? lens.find(l => l.t >= p1.t - 50 && l.t <= Math.min(pauseEndT(p1), p1.t + 3000) && l.cue) : undefined
  checks.push({ step: '1 · Speak, pause', expect: 'pause_start from the service, and a cue on the lens during that pause', got: p1 ? `pause at ${p1.at_ms} ms (session audio); lens: ${lensInP1 ? `“${lensInP1.cue}” at +${lensInP1.t - p1.t} ms` : 'no cue'}` : 'no pause_start', pass: !!lensInP1 })

  // Check 2 and 3: "48 hours" shows at the pause after "…within", then "two days" clears it as spoken.
  const cue48 = shows.find(s => /48\s*hours?/i.test(s.text))
  const lens48 = cue48 ? lens.find(l => l.t >= cue48.t && l.cue?.includes(s48(cue48.text))) : undefined
  checks.push({ step: '2 · “Our first customer signed up within…” and a pause', expect: 'a cue with 48 hours on the lens', got: cue48 ? `${cue48.label} · “${cue48.text}”; lens ${lens48 ? `shows it at +${lens48.t} ms` : 'never showed it'}` : `no 48 hours cue (cues: ${shows.map(s => `“${s.text}”`).join(', ') || 'none'})`, pass: !!lens48 })
  const clear48 = cue48 ? clears.find(c => c.id === cue48.id) : undefined
  const evidence = clear48?.utt ? finals.find(f => f.id === clear48.utt)?.text : undefined
  const offLens = clear48 ? lens.find(l => l.t >= clear48.t && !l.cue?.includes(s48(cue48!.text))) : undefined
  checks.push({ step: '3 · Say “two days”', expect: 'the 48 hours cue clears as spoken, citing that utterance, and leaves the lens', got: clear48 ? `cue_clear ${clear48.reason}; evidence “${evidence ?? clear48.utt ?? '—'}”; lens ${offLens ? `cleared at +${offLens.t} ms` : 'still showing it'}` : 'never cleared', pass: clear48?.reason === 'spoken' && /two days|2 days/i.test(evidence ?? '') && !!offLens })

  // Check 4: the note sent during speech waits for the next pause.
  const sentRel = noteSentT === null ? null : rel(noteSentT)
  const nextPause = sentRel === null ? undefined : pauses.find(p => p.t > sentRel)
  const mateFirst = lens.find(l => l.mate && l.mate.includes('clinic'))
  const forwarded = of('teammate_note').find(r => r.dir === 'app→svc')
  checks.push({
    step: '4 · A Telegram note during speech',
    expect: 'it reaches the app (and the service), and shows on the lens at the next pause, not during speech',
    got: `sent at +${sentRel} ms; ${forwarded ? 'forwarded to the service' : 'not forwarded'}; next pause +${nextPause?.t ?? '—'} ms; lens shows it ${mateFirst ? `at +${mateFirst.t} ms (“${mateFirst.mate}”)` : 'never'}`,
    pass: !!mateFirst && !!nextPause && mateFirst.t >= nextPause.t - 50 && !!forwarded,
  })

  // Save everything.
  writeFileSync(`${OUT}messages.jsonl`, records.map(r => JSON.stringify({ t_ms: rel(r.t), dir: r.dir, msg: r.msg })).join('\n') + '\n')
  writeFileSync(`${OUT}lens.jsonl`, lens.map(l => JSON.stringify(l)).join('\n') + '\n')
  writeFileSync(`${OUT}transcript.txt`, finals.map(f => `${(f.start_ms / 1000).toFixed(2)}–${(f.end_ms / 1000).toFixed(2)} s  [${f.speaker}]  ${f.text}`).join('\n') + '\n')
  const review = of('session_review')[0]?.msg
  if (review) writeFileSync(`${OUT}review.json`, JSON.stringify(review, null, 2))
  const ok = checks.every(c => c.pass)
  const row = (c: Check) => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`
  writeFileSync(
    `${OUT}README.md`,
    [
      `# S2 live check (${LIVE ? 'live: Mac microphone' : 'recording through BlackHole'}): ${ok ? 'PASS' : 'FAIL'}`,
      '',
      `Real stack: Even's simulator running the glasses app → recording proxy → speech-service (${health.ai}; ${health.stt}) · notes-service with the fake Telegram and a scripted teammate. Times are from the moment the service saw \`session_start\`.`,
      LIVE ? 'Audio: the MacBook microphone.' : `Audio: macOS speech (Samantha) played into BlackHole, the simulator's microphone, starting at +${playT - sessionT} ms.`,
      '',
      '| | Step | Expect | Got |',
      '|---|---|---|---|',
      ...checks.map(row),
      '',
      `**Service status:** ${statuses.join(', ') || 'none sent'} · audio frames sent: ${audioFrames} · lens frames saved: ${frames.length}`,
      '',
      '## Timeline',
      '| t (ms) | what |',
      '|---|---|',
      ...[
        ...spoken.map(s => ({ t: Math.round((LIVE ? 0 : playT - sessionT) + s.from_s * 1000), what: `spoken${LIVE ? ' (prompted)' : ''}: “${s.text}”` })),
        ...finals.map(f => ({ t: f.t, what: `transcript (final): “${f.text}”` })),
        ...pauses.map(p => ({ t: p.t, what: `pause_start ${p.id}` })),
        ...shows.map(s => ({ t: s.t, what: `cue_show ${s.id} · ${s.label} · “${s.text}”${s.pause_id ? ` (in ${s.pause_id})` : ''}` })),
        ...clears.map(c => ({ t: c.t, what: `cue_clear ${c.id} · ${c.reason}` })),
        ...(sentRel === null ? [] : [{ t: sentRel, what: 'teammate sends a Telegram note' }]),
        ...lens.filter((l, i) => i === 0 || l.cue !== lens[i - 1].cue || l.mate !== lens[i - 1].mate).map(l => ({ t: l.t, what: `lens: cue “${l.cue ?? ''}” · teammate “${l.mate ?? ''}”` })),
      ]
        .sort((a, b) => a.t - b.t)
        .map(e => `| ${e.t} | ${e.what.replace(/\|/g, '/')} |`),
      '',
      'Files: `frames/` (every lens change, named by time), `messages.jsonl` (every contract message, both ways), `lens.jsonl` (what the app reported the lens showing), `transcript.txt`, `review.json`, `outline.json`.',
      '',
    ].join('\n'),
  )
  for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'} ${c.step}: ${c.got}`)
  log(`${ok ? 'PASS' : 'FAIL'} → ${OUT}README.md`)
  code = ok ? 0 : 1
} catch (err) {
  log(`ERROR ${err instanceof Error ? err.stack ?? err.message : String(err)}`)
} finally {
  framing = false
  killAll()
  proxy?.close()
  await notesSvc?.stop().catch(() => {})
  await tg?.stop().catch(() => {})
  if (!args.keep) rmSync(dbDir, { recursive: true, force: true })
  process.exit(code)
}

/** The part of a cue's text the lens shows ("48 hours"), for matching lens reports. */
function s48(text: string) {
  return /48\s*hours?/i.exec(text)?.[0] ?? text
}
