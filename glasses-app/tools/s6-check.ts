// S6: honest numbers and failure behaviour, through the REAL stack (tools/live-stack.ts).
//   npm run s6-check
// 1. Latency, measured over three recorded sessions (runs A and B, and the S2 lines). Every time is on
//    one clock (this tool's): when each spoken line ended in the recording, when the proxy saw each
//    contract message, and when the app says it wrote the lens.
//      last word → pause_start · pause_start → lens · line end → final transcript · cue ready → lens
// 2. Network off during a question, then back on (PRD p.23): the proxy cuts the app's socket and
//    refuses reconnects for 7 s while the speaker answers. The lens must not show an old answer as
//    current; the review must include what was recovered.
// 3. AI timeout (PRD p.22): a second speech service whose OpenAI address goes nowhere. Cues must
//    continue from exact words and section order, and "Cues limited" must show.
// Saved to evidence/s6/. Exits non-zero if a failure check fails.
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { saveSession, sessionView, sleep, SPEECH_DIR, startLiveStack, timeline, type Line, type LiveStack, type SessionView, type Spoken } from './live-stack'

// `npm run s6-check -- outage` (or numbers, ai) runs only those parts; the default is all three.
const PARTS = new Set(process.argv.slice(2).filter(a => ['numbers', 'outage', 'ai'].includes(a)))
const want = (p: string) => PARTS.size === 0 || PARTS.has(p)
const WORK = fileURLToPath(new URL('./s6-check-out/', import.meta.url))
const OUT = fileURLToPath(new URL('../../evidence/s6/', import.meta.url))
mkdirSync(WORK, { recursive: true })
rmSync(`${WORK}run`, { recursive: true, force: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
writeFileSync(`${WORK}run.log`, '')
const log = (l: string) => {
  console.log(`[s6-check] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}
const fixture = JSON.parse(readFileSync(`${SPEECH_DIR}fixtures/demo-talk.json`, 'utf8')) as { messages: Array<Record<string, any>> }
interface RunFile { lines: Array<{ at: number; dur: number; text: string; speaker?: string }>; end_at: number }
const runLines = (name: string): Line[] => {
  const run = JSON.parse(readFileSync(`${SPEECH_DIR}fixtures/runs/${name}.json`, 'utf8')) as RunFile
  return run.lines.map((l, i) => ({ text: l.text, pause: Math.max(0.3, +((run.lines[i + 1]?.at ?? run.end_at) - (l.at + l.dur)).toFixed(2)), voice: l.speaker === 'other' ? 'Daniel' : 'Samantha' }))
}
const NUMBERS: Record<string, Line[]> = {
  'run-a': runLines('run-a'),
  'run-b': runLines('run-b'),
  s2: [
    { text: 'Speakers lose their place when a question changes the order of the talk.', pause: 2.5 },
    { text: 'Here is how it works. The glasses listen during the talk.', pause: 2.5 },
    { text: 'Our first customer signed up within', pause: 3 },
    { text: 'two days, and pays thirty dollars a month.', pause: 2.5 },
    { text: 'And a teammate can add a note from Telegram.', pause: 2.5 },
    { text: 'Our ask is two introductions to clinic networks.', pause: 2.5 },
  ],
}
const OUTAGE: Line[] = [
  { text: 'Speakers lose their place when a question changes the order of the talk.', pause: 2 },
  { text: 'Here is how it works. The glasses listen during the talk.', pause: 1 },
  { text: 'Is anyone paying?', pause: 1.5, voice: 'Daniel', tag: 'question' },
  { text: 'Yes. Our first customer pays thirty dollars a month.', pause: 2.5, tag: 'answer' },
  { text: 'The glasses show a short reminder after one second of silence.', pause: 2.5 },
  { text: 'And a teammate can add a note from Telegram.', pause: 3 },
]
const AI_DOWN: Line[] = [
  { text: 'Speakers lose their place when a question changes the order of the talk.', pause: 2.5 },
  { text: 'Here is how it works. The glasses listen during the talk.', pause: 3 },
  { text: 'Someone paid us two days in.', pause: 3 },
  { text: 'And a teammate can add a note from Telegram.', pause: 3 },
  { text: 'Our first customer pays thirty dollars a month.', pause: 3 },
  { text: 'Our ask is two introductions to clinic networks.', pause: 3 },
  { text: 'That is the whole idea.', pause: 3 },
]

const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9$ ]/g, ' ').split(/\s+/).filter(w => w.length > 2))
const overlap = (a: string, b: string) => {
  const A = words(a)
  const B = words(b)
  return A.size && B.size ? [...A].filter(w => B.has(w)).length / Math.min(A.size, B.size) : 0
}

/** Samples from one recorded session; all on this tool's clock, ms from session_start. */
function measure(v: SessionView, spoken: Spoken[], offset: number) {
  const out = { lastWordToPause: [] as number[], serviceSide: [] as number[], pauseToLens: [] as number[], lineToFinal: [] as number[], cueToLens: [] as number[] }
  const used = new Set<string>()
  spoken.forEach((s, i) => {
    const start = offset + s.from_s * 1000
    const end = offset + s.to_s * 1000
    const nextStart = spoken[i + 1] ? offset + spoken[i + 1].from_s * 1000 : Infinity
    // The final for this line: the best word overlap among finals that arrived after it began.
    const f = v.finals.filter(x => x.t >= start && !used.has(x.id)).map(x => ({ x, o: overlap(x.text, s.text) })).sort((a, b) => b.o - a.o)[0]
    if (f && f.o >= 0.5) {
      used.add(f.x.id)
      out.lineToFinal.push(f.x.t - end)
    }
    // A pause after this line (only when the recording left a second or more of silence).
    if (nextStart - end >= 1000) {
      const p = v.pauses.find(x => x.t > end - 200 && x.t < nextStart + 300)
      if (p) {
        out.lastWordToPause.push(p.t - end)
        if (f && f.o >= 0.5) out.serviceSide.push(p.at_ms - f.x.end_ms)
      }
    }
  })
  for (const p of v.pauses) {
    const before = [...v.lens].reverse().find(l => l.t < p.t - 50)?.cue ?? ''
    const l = v.lens.find(x => x.t >= p.t - 50 && x.t <= p.t + 2500 && x.cue && x.cue.trim() && x.cue !== before)
    if (l) out.pauseToLens.push(Math.max(0, l.t - p.t))
  }
  for (const c of v.shows.filter(x => x.pause_id)) {
    const l = v.lens.find(x => x.t >= c.t - 50 && x.cue === c.text)
    if (l) out.cueToLens.push(Math.max(0, l.t - c.t))
  }
  return out
}
const stat = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? { n: s.length, median: Math.round(s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2), slowest: Math.round(s[s.length - 1]), fastest: Math.round(s[0]) } : { n: 0, median: NaN, slowest: NaN, fastest: NaN }
}

async function setupTalk(s: LiveStack) {
  const talk = fixture.messages.find(m => m.type === 'talk_upsert')!
  await s.phone('PUT', '/talks/talk-demo', { title: talk.title, presenters: [{ presenter_id: 'p-abhi', name: 'Abhi', wears_glasses: true }, { presenter_id: 'p-adhvik', name: 'Adhvik' }], wearer_presenter_id: 'p-abhi' })
  for (const m of fixture.messages.filter(x => x.type === 'source_upsert')) await s.phone('POST', '/talks/talk-demo/sources', { source_id: m.source_id, name: m.name, format: m.format, units: m.units })
  const outline = await s.waitOutline('talk-demo', 2)
  const k = outline.conflicts.find((c: any) => c.options.some((o: any) => /\b30\b/.test(o.value)))
  if (k) await s.phone('POST', '/talks/talk-demo/corrections', { conflict_id: k.conflict_id, resolution: 'use_option', option_index: k.options.findIndex((o: any) => /\b30\b/.test(o.value)), version: k.version })
  await sleep(1500)
  await s.startSimulator('talk-demo', 'p-abhi')
}

/** Record one session; `during` runs alongside the audio (for the outage). */
async function record(s: LiveStack, name: string, lines: Line[], during?: (spoken: Spoken[], t0: number) => Promise<void>) {
  const track = s.buildTrack(name, lines)
  log(`${name}: ${lines.length} lines, ${track.length_s.toFixed(1)} s`)
  const session = await s.startSession()
  const dir = `${OUT}${name}/`
  const frames = s.frames(`${dir}frames/`, session.t)
  const offset = s.now() - session.t
  const playing = s.play(track.file).done
  if (during) await during(track.spoken, session.t)
  await playing
  await sleep(2500)
  await s.endSession(session.session_id)
  frames.stop()
  await sleep(500)
  const v = sessionView(s, session.session_id, session.t)
  saveSession(dir, v)
  writeFileSync(`${dir}README.md`, [`# S6 · ${name}`, '', `Service status: ${v.statuses.join(', ') || 'none sent'} · lens frames: ${frames.saved.length}`, '', '| t (ms) | what |', '|---|---|', ...timeline(v, track.spoken, offset), ''].join('\n'))
  return { v, spoken: track.spoken, offset, session }
}

interface Check { step: string; expect: string; got: string; pass: boolean }
const checks: Check[] = []
let stack: LiveStack | null = null
let code = 1
let health = { ai: '', stt: '' }
const all = { lastWordToPause: [] as number[], serviceSide: [] as number[], pauseToLens: [] as number[], lineToFinal: [] as number[], cueToLens: [] as number[] }
try {
  // ── 1 and 2: the real service ───────────────────────────────────────────────
  stack = await startLiveStack({ work: WORK, log })
  health = stack.health
  await setupTalk(stack)
  for (const [name, lines] of Object.entries(NUMBERS)) {
    if (!want('numbers')) break
    const r = await record(stack, name, lines)
    const m = measure(r.v, r.spoken, r.offset)
    for (const k of Object.keys(all) as Array<keyof typeof all>) all[k].push(...m[k])
    await sleep(2500)
  }

  let outageFrom = 0
  let outageTo = 0
  if (want('outage')) {
  const framesBefore = stack.frameLog.length
  const o = await record(stack, 'network-off', OUTAGE, async (spoken, t0) => {
    const q = spoken.find(x => x.tag === 'question')!
    await sleep(q.to_s * 1000 + 300)
    outageFrom = stack!.now() - t0
    stack!.outage(7000)
    log('network off')
    await sleep(7000)
    outageTo = stack!.now() - t0
    log('network back')
  })
  {
    const v = o.v
    const answerTexts = new Set(v.shows.filter(x => x.kind === 'answer').map(x => x.text))
    const staleAnswer = v.lens.filter(l => l.t > outageFrom && l.cue && answerTexts.has(l.cue))
    const reconnecting = v.lens.find(l => l.t >= outageFrom && l.t <= outageTo + 2000 && /reconnecting/i.test(l.status ?? ''))
    const resumed = v.of('session_start').length
    const r = v.review?.review as Record<string, any> | undefined
    const said = v.finals.find(f => /\$30|thirty/i.test(f.text) && /customer|pays/i.test(f.text))
    const answered = ((r?.answered_questions ?? []) as Array<{ text: string }>).map(x => x.text)
    const gaps = ((v.review?.gaps ?? []) as Array<{ from_ms: number; to_ms: number; reason: string }>).map(g => `${(g.from_ms / 1000).toFixed(1)}–${(g.to_ms / 1000).toFixed(1)} s ${g.reason}`)
    checks.push({ step: 'Network off · the lens during the outage', expect: '“Reconnecting” on the status line', got: reconnecting ? `“${reconnecting.status}” at +${reconnecting.t} ms` : 'not shown', pass: !!reconnecting })
    checks.push({ step: 'Network off · back on', expect: 'the app resumes the same session (a second session_start with the same ID)', got: `${resumed} session_start for this session`, pass: resumed >= 2 })
    checks.push({ step: 'Network off · no old answer as current', expect: 'the price answer is never on the lens after the network dropped (it was answered meanwhile)', got: staleAnswer.length ? staleAnswer.map(l => `“${l.cue}” at +${l.t} ms`).join(', ') : `none (lens after the drop: ${[...new Set(v.lens.filter(l => l.t > outageFrom && l.cue).map(l => `“${l.cue}”`))].join(', ') || 'nothing'})`, pass: staleAnswer.length === 0 })
    // What the app sent once the network was back: did the audio it held come through?
    const sent = stack.frameLog.slice(framesBefore).map(f => ({ ...f, t: f.t - o.session.t }))
    const after = sent.filter(f => f.t >= outageTo - 200)
    const firstAfter = after.length ? Math.min(...after.map(f => f.at_ms)) : null
    const lastBefore = Math.max(...sent.filter(f => f.t < outageFrom).map(f => f.at_ms))
    const held = firstAfter !== null && firstAfter <= lastBefore + 200
    writeFileSync(`${OUT}network-off/audio-frames.json`, JSON.stringify({ outage_ms: [outageFrom, outageTo], frames: sent }, null, 1))
    checks.push({ step: 'Network off · the audio it held', expect: 'after the network is back, the app sends the audio it kept during the outage (up to 10 s)', got: `last frame before the drop: ${lastBefore} ms of audio; first after: ${firstAfter ?? '—'} ms (${held ? 'the held audio came through' : `${firstAfter === null ? '?' : ((firstAfter - lastBefore) / 1000).toFixed(1)} s of audio never arrived`})`, pass: held })
    checks.push({ step: 'Network off · the review', expect: 'includes the answer spoken during the outage (recovered from the app’s buffer), or marks a gap', got: `answer in transcript: ${said ? `“${said.text}”` : 'no'}; answered: ${answered.join('; ') || 'none'}; gaps: ${gaps.join(', ') || 'none'}`, pass: !!v.review && (!!said || gaps.length > 0) })
  }
  }
  await stack.stop()
  stack = null

  // ── 3: the AI times out ────────────────────────────────────────────────────
  if (want('ai')) {
  // An address nothing answers on; the model's extraction comes from the cache made above.
  stack = await startLiveStack({ work: WORK, log, speechEnv: { OPENAI_BASE_URL: 'http://10.255.255.1:9/v1' } })
  await setupTalk(stack)
  const a = await record(stack, 'ai-timeout', AI_DOWN)
  {
    const v = a.v
    const degraded = v.of('service_status').find(r => r.msg.state === 'degraded')
    const limited = v.lens.find(l => /cues limited/i.test(l.status ?? ''))
    const cued = v.pauses.filter(p => v.lens.some(l => l.t >= p.t - 50 && l.t <= Math.min(p.end_t, p.t + 2500) && l.cue && l.cue.trim()))
    const unsupported = v.shows.filter(x => !['next', 'timing', 'handoff'].includes(x.kind) && !(v.of('cue_show').find(r => r.msg.cue_id === x.id)?.msg.sources ?? []).length)
    checks.push({ step: 'AI timeout · the degraded state', expect: 'service_status degraded with the reason, and “Cues limited” on the lens', got: `${degraded ? `degraded: “${degraded.msg.reason}” at +${v.rel(degraded.t)} ms` : 'never degraded'}; lens ${limited ? `“${limited.status}” at +${limited.t} ms` : 'never showed it'}`, pass: !!degraded && !!limited })
    checks.push({ step: 'AI timeout · cues continue', expect: 'cues at pauses from exact words and section order, each with its source or a section title', got: `${cued.length} of ${v.pauses.length} pauses had a cue: ${[...new Set(v.shows.map(x => `${x.label} “${x.text}”`))].join(', ')}${unsupported.length ? `; without a source: ${unsupported.map(x => x.text).join(', ')}` : ''}`, pass: cued.length >= 3 && unsupported.length === 0 })
    checks.push({ step: 'AI timeout · the review', expect: 'still arrives after End', got: v.review ? `${(v.review.transcript as unknown[]).length} transcript lines` : 'missing', pass: !!v.review })
  }
  }

  // ── the report ─────────────────────────────────────────────────────────────
  const rows: Array<[string, number[], string]> = [
    ['Last word → pause_start', all.lastWordToPause, 'From the end of a spoken line in the recording to the proxy seeing pause_start. Includes the deliberate 1 s silence rule.'],
    ['… the same, by the service’s audio clock', all.serviceSide, 'pause_start.at_ms − the final transcript’s end_ms (Deepgram word times).'],
    ['pause_start → lens', all.pauseToLens, 'From the proxy seeing pause_start to the app writing a cue on the lens (the app’s own timestamp).'],
    ['Line end → final transcript', all.lineToFinal, 'From the end of a spoken line to its final transcript reaching the proxy.'],
    ['Cue ready → lens (cue sent inside an open pause)', all.cueToLens, 'From the proxy seeing cue_show to the lens write.'],
  ]
  const ok = checks.every(c => c.pass)
  writeFileSync(
    `${OUT}README.md`,
    [
      `# S6: measured latency and failure behaviour: ${ok ? 'PASS' : 'FAIL'} (failure checks)`,
      '',
      `Real stack on one MacBook: Even's simulator running the glasses app → recording proxy → speech-service (${health.ai}; ${health.stt}). Audio: macOS voices into BlackHole (the simulator's mic). Sessions: ${Object.keys(NUMBERS).join(', ')}. All times are on one clock. No hardware; numbers are from this setup only.`,
      '',
      '## Latency (ms)',
      '| Measure | Samples | Median | Slowest | Fastest | How |',
      '|---|---|---|---|---|---|',
      ...rows.map(([name, xs, how]) => {
        const st = stat(xs)
        const f = (x: number) => (Number.isFinite(x) ? String(x) : '—')
        return `| ${name} | ${st.n} | ${f(st.median)} | ${f(st.slowest)} | ${f(st.fastest)} | ${st.n ? how : `${how} No samples: every cue in these runs was sent ahead and shown when the pause opened (the row above).`} |`
      }),
      '',
      '## Failure behaviour',
      '| | Check | Expect | Got |',
      '|---|---|---|---|',
      ...checks.map(c => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`),
      '',
      `Network off: +${outageFrom}–${outageTo} ms in \`network-off/\` (the proxy cut the app's socket and refused reconnects). AI timeout: \`ai-timeout/\`, with a speech service whose OpenAI address goes nowhere (\`OPENAI_BASE_URL\`); the prepared outline came from the extraction cache.`,
      '',
      'Folders: per session, `README.md` (timeline), `frames/`, `messages.jsonl`, `lens.jsonl`, `transcript.txt`, `review.json`. Raw samples: `samples.json`.',
      '',
    ].join('\n'),
  )
  writeFileSync(`${OUT}samples.json`, JSON.stringify(all, null, 1))
  for (const [name, xs] of rows) log(`${name}: ${JSON.stringify(stat(xs))}`)
  for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'} ${c.step}: ${c.got}`)
  log(`${ok ? 'PASS' : 'FAIL'} → ${OUT}README.md`)
  code = ok ? 0 : 1
} catch (err) {
  log(`ERROR ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
} finally {
  await stack?.stop()
  process.exit(code)
}
