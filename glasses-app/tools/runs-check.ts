// S3: the PRD's interruption experiment (p.25) through the REAL stack, recorded.
//   npm run runs-check [-- a b c]
// Runs A, B and C (speech-service/fixtures/runs/run-*.json) are spoken by macOS voices (Samantha
// is the speaker, Daniel the judge) into the simulator's mic, through the glasses app, the real
// speech service (your keys) and back to the lens (tools/live-stack.ts). The material is the same
// demo deck and script, added through the phone API; the 13 vs 30 conflict is settled first.
//   A: the judge asks "Is anyone paying?" mid-workflow; the speaker answers with the price.
//   B: same question; the speaker says "I'll come back to that".
//   C: the judge says "thirty a month, right?"; the speaker says "thirty per year".
// Saved to evidence/s3/: per run, lens frames, every message, the transcript and the review;
// README.md with each run's checks and the A/B/C comparison. Exits non-zero if a check fails.
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { saveSession, sessionView, sleep, SPEECH_DIR, startLiveStack, timeline, type Line, type LiveStack, type SessionView, type Spoken } from './live-stack'

const WORK = fileURLToPath(new URL('./runs-check-out/', import.meta.url))
const OUT = fileURLToPath(new URL('../../evidence/s3/', import.meta.url))
const WANT = (process.argv.slice(2).filter(a => /^[abc]$/.test(a)).length ? process.argv.slice(2).filter(a => /^[abc]$/.test(a)) : ['a', 'b', 'c']) as Array<'a' | 'b' | 'c'>
mkdirSync(WORK, { recursive: true })
rmSync(`${WORK}run`, { recursive: true, force: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
writeFileSync(`${WORK}run.log`, '')
const log = (l: string) => {
  console.log(`[runs-check] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}

interface RunFile { name: string; description: string; lines: Array<{ at: number; dur: number; text: string; speaker?: string }>; end_at: number }
const FILES = { a: 'run-a', b: 'run-b', c: 'run-c' } as const
const fixture = JSON.parse(readFileSync(`${SPEECH_DIR}fixtures/demo-talk.json`, 'utf8')) as { messages: Array<Record<string, any>> }

/** The run's lines with the same silences as the fixture (the voices set their own lengths). */
function linesOf(run: RunFile): Line[] {
  return run.lines.map((l, i) => {
    const next = run.lines[i + 1]?.at ?? run.end_at
    return { text: l.text, pause: Math.max(0.3, +(next - (l.at + l.dur)).toFixed(2)), voice: l.speaker === 'other' ? 'Daniel' : 'Samantha' }
  })
}

interface Check { step: string; expect: string; got: string; pass: boolean }
const has$30 = (t: string | null | undefined) => !!t && /\$30|thirty/i.test(t)

/** The lens cue while a pause was open (the newest one in its first 2.5 s). */
function lensInPause(v: SessionView, p: SessionView['pauses'][number] | undefined) {
  if (!p) return null
  const during = v.lens.filter(l => l.t >= p.t - 50 && l.t <= Math.min(p.end_t, p.t + 2500))
  const before = [...v.lens].reverse().find(l => l.t < p.t - 50)
  return [...during].reverse().find(l => l.cue)?.cue ?? (during.length ? null : (before?.cue ?? null))
}
/** The first pause after an utterance (by the session's audio clock). */
const pauseAfter = (v: SessionView, re: RegExp) => {
  const u = v.finals.find(f => re.test(f.text))
  return { u, p: u ? v.pauses.find(p => p.at_ms >= u.end_ms - 200) : undefined }
}

function checkRun(key: 'a' | 'b' | 'c', v: SessionView): Check[] {
  const out: Check[] = []
  const answer = v.shows.find(s => s.kind === 'answer' && has$30(s.text))
  const q = pauseAfter(v, /\?/)
  const atQ = lensInPause(v, q.p)
  const clearOf = (id?: string) => v.clears.find(c => c.id === id)
  const said = (utt?: string) => v.finals.find(f => f.id === utt)?.text
  if (key === 'a' || key === 'b') {
    out.push({ step: `${key.toUpperCase()}1 · the judge asks “Is anyone paying?”`, expect: 'at the next pause, the answer from the deck (the price) on the lens', got: `heard “${q.u?.text ?? '—'}”; lens at that pause: “${atQ ?? 'nothing'}”`, pass: has$30(atQ) && !!answer })
  }
  if (key === 'a') {
    const c = clearOf(answer?.id)
    out.push({ step: 'A2 · the speaker answers with the price', expect: 'the answer cue clears as spoken, citing what was said', got: c ? `cue_clear ${c.reason}; evidence “${said(c.utt) ?? '—'}”` : 'never cleared', pass: c?.reason === 'spoken' && has$30(said(c?.utt)) })
    const back = v.shows.find(s => s.t > (c?.t ?? Infinity) && /^BACK TO/i.test(s.label))
    out.push({ step: 'A3 · then back to the workflow', expect: 'a BACK TO cue for the interrupted section', got: back ? `${back.label} · “${back.text}”` : `none (later cues: ${v.shows.filter(s => s.t > (c?.t ?? 0)).map(s => `${s.label} “${s.text}”`).join(', ') || 'none'})`, pass: !!back })
    const again = v.shows.filter(s => s.t > (c?.t ?? Infinity) && has$30(s.text))
    out.push({ step: 'A4 · pricing never comes back', expect: 'no later cue with the price', got: again.length ? again.map(s => `“${s.text}”`).join(', ') : 'none', pass: !!c && again.length === 0 })
  }
  if (key === 'b') {
    const c = clearOf(answer?.id)
    out.push({ step: 'B2 · “I’ll come back to that”', expect: 'the answer cue is withdrawn (stale), not marked as answered', got: c ? `cue_clear ${c.reason}` : 'never cleared', pass: c?.reason === 'stale' })
    const later = v.shows.find(s => /^YOUR ANSWER/i.test(s.label) && has$30(s.text))
    const shown = later ? v.lens.find(l => l.t >= later.t && l.cue?.includes(later.text.split(' · ')[0])) : undefined
    const lc = clearOf(later?.id)
    out.push({ step: 'B3 · the deferred answer comes back later', expect: 'a YOUR ANSWER cue with the price on the lens, cleared when it is said', got: later ? `${later.label} · “${later.text}”; lens ${shown ? `at +${shown.t} ms` : 'never'}; ${lc ? `cleared ${lc.reason} by “${said(lc.utt) ?? '—'}”` : 'not cleared'}` : 'none', pass: !!later && !!shown && lc?.reason === 'spoken' })
  }
  if (key === 'c') {
    const kept = v.finals.find(f => /(thirty|30)\b.*\b(per|a|each)\s+year|annual/i.test(f.text))
    out.push({ step: 'C1 · the speaker says “thirty per year”', expect: 'the transcript keeps it as said', got: kept ? `“${kept.text}”` : `not found (${v.finals.map(f => `“${f.text}”`).join(', ')})`, pass: !!kept })
    const check = v.shows.find(s => s.kind === 'contradiction')
    const shown = check ? v.lens.find(l => l.t >= check.t && l.cue && l.cue.includes(check.text.slice(0, 10))) : undefined
    out.push({ step: 'C2 · the deck’s monthly figure, labelled separately', expect: 'a check cue (“Deck says · $30/month”) on the lens at a pause', got: check ? `${check.label} · “${check.text}”; lens ${shown ? `at +${shown.t} ms` : 'never'}` : `none (cues: ${v.shows.map(s => `${s.kind} “${s.text}”`).join(', ') || 'none'})`, pass: !!check && /month/i.test(check.text) && !!shown })
    const c = clearOf(check?.id)
    out.push({ step: 'C3 · “Sorry, thirty dollars a month.”', expect: 'the check clears as spoken', got: c ? `cue_clear ${c.reason}; evidence “${said(c.utt) ?? '—'}”` : 'never cleared', pass: c?.reason === 'spoken' })
  }
  return out
}

let stack: LiveStack | null = null
let code = 1
try {
  stack = await startLiveStack({ work: WORK, log })
  const s = stack
  // The demo talk: Abhi presents problem, how it works and customer proof; Adhvik the ask; 3 minutes.
  const talk = fixture.messages.find(m => m.type === 'talk_upsert')!
  await s.phone('PUT', '/talks/talk-demo', {
    title: talk.title,
    time_limit_s: talk.time_limit_s,
    wearer_presenter_id: 'p-abhi',
    presenters: talk.team.map((p: any) => ({ presenter_id: p.presenter_id, name: p.name, wears_glasses: p.presenter_id === 'p-abhi', sections: p.sections })),
  })
  for (const m of fixture.messages.filter(x => x.type === 'source_upsert')) await s.phone('POST', '/talks/talk-demo/sources', { source_id: m.source_id, name: m.name, format: m.format, units: m.units })
  let outline = await s.waitOutline('talk-demo', 2)
  // Settle 13 vs 30 the way the speaker would (runs A and B assume it settled; C doesn't touch it).
  const k = outline.conflicts.find((c: any) => c.options.some((o: any) => /\b30\b/.test(o.value)))
  if (k) {
    await s.phone('POST', '/talks/talk-demo/corrections', { conflict_id: k.conflict_id, resolution: 'use_option', option_index: k.options.findIndex((o: any) => /\b30\b/.test(o.value)), version: k.version })
    await sleep(2500)
    outline = await s.phone('GET', '/talks/talk-demo/prep')
  }
  writeFileSync(`${OUT}outline.json`, JSON.stringify({ simulated: outline.simulated, sections: outline.prep.sections.map((x: any) => ({ title: x.title, presenter_id: x.presenter_id, est_duration_s: x.est_duration_s, points: x.points.map((p: any) => ({ summary: p.summary, details: p.details, source: p.sources[0]?.ref })) })), corrections: outline.corrections.map((c: any) => ({ target: c.target, status: c.status })) }, null, 2))
  log(`outline: ${outline.prep.sections.map((x: any) => x.title).join(' · ')}`)
  await s.startSimulator('talk-demo', 'p-abhi')

  const results: Array<{ key: 'a' | 'b' | 'c'; run: RunFile; v: SessionView; checks: Check[]; spoken: Spoken[]; offset: number; frames: number }> = []
  for (const key of WANT) {
    const run = JSON.parse(readFileSync(`${SPEECH_DIR}fixtures/runs/${FILES[key]}.json`, 'utf8')) as RunFile
    const track = s.buildTrack(key, linesOf(run))
    log(`run ${key.toUpperCase()}: ${track.spoken.length} lines, ${track.length_s.toFixed(1)} s`)
    const session = await s.startSession()
    const dir = `${OUT}run-${key}/`
    const frames = s.frames(`${dir}frames/`, session.t)
    const offset = s.now() - session.t
    await s.play(track.file).done
    await sleep(2000)
    await s.endSession(session.session_id)
    frames.stop()
    await sleep(500)
    const v = sessionView(s, session.session_id, session.t)
    saveSession(dir, v)
    const checks = checkRun(key, v)
    for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'} ${c.step}: ${c.got}`)
    results.push({ key, run, v, checks, spoken: track.spoken, offset, frames: frames.saved.length })
    writeFileSync(
      `${dir}README.md`,
      [
        `# Run ${key.toUpperCase()}: ${run.description}`,
        '',
        '| | Check | Expect | Got |',
        '|---|---|---|---|',
        ...checks.map(c => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`),
        '',
        `Service status: ${v.statuses.join(', ') || 'none sent'} · lens frames: ${frames.saved.length}`,
        '',
        '## Timeline (ms from session_start)',
        '| t (ms) | what |',
        '|---|---|',
        ...timeline(v, track.spoken, offset),
        '',
      ].join('\n'),
    )
    await sleep(3000)
  }

  // The comparison the PRD asks for: same point in the talk, different advice.
  const row = (r: (typeof results)[number]) => {
    const q = pauseAfter(r.v, /\?/)
    const mate = pauseAfter(r.v, /teammate.*telegram|telegram/i)
    // The cue that was on the lens at that pause, and how it ended.
    const onLens = lensInPause(r.v, q.p)
    const shownCue = [...r.v.shows].reverse().find(s => s.t <= (q.p?.t ?? 0) + 2500 && s.text === onLens)
    const cleared = shownCue ? r.v.clears.find(c => c.id === shownCue.id) : undefined
    const missed = ((r.v.review?.review?.missed_points ?? []) as Array<{ text: string }>).map(m => m.text)
    return `| ${r.key.toUpperCase()} | “${onLens ?? '—'}” | ${cleared ? `${cleared.reason}${cleared.utt ? `: “${r.v.finals.find(f => f.id === cleared.utt)?.text ?? ''}”` : ''}` : '—'} | ${mate.p ? `“${lensInPause(r.v, mate.p) ?? 'nothing'}”` : '—'} | ${missed.slice(0, 3).map(m => m.replace(/\|/g, '/')).join('; ') || 'none'} |`
  }
  const ab = results.filter(r => r.key !== 'c')
  const atMate = ab.map(r => lensInPause(r.v, pauseAfter(r.v, /teammate.*telegram|telegram/i).p))
  const differ = ab.length === 2 ? !has$30(atMate[0]) && has$30(atMate[1]) : null
  const ok = results.every(r => r.checks.every(c => c.pass)) && differ !== false
  writeFileSync(
    `${OUT}README.md`,
    [
      `# S3: the interruption experiment through the real stack: ${ok ? 'PASS' : 'FAIL'}`,
      '',
      `PRD p.25. Even's simulator running the glasses app → speech-service (${s.health.ai}; ${s.health.stt}) → back to the lens. Voices: macOS Samantha (speaker) and Daniel (the judge), played into BlackHole, the simulator's mic. Material: the demo deck and script (\`speech-service/fixtures/demo-talk.json\`) through the phone API, with 13 vs 30 settled first. The simulator doesn't say who is speaking, so every utterance is \`uncertain\`; questions are recognised from the words.`,
      '',
      '## Same point, different advice',
      '| Run | Lens at the pause after the question | How that cue ended | Lens at the pause after “…a note from Telegram” | Still missing at End (review) |',
      '|---|---|---|---|---|',
      ...results.map(row),
      '',
      differ === null ? '' : `**A vs B at the same point** (after “And a teammate can add a note from Telegram.”): A shows “${atMate[0] ?? 'nothing'}”, B shows “${atMate[1] ?? 'nothing'}”. ${differ ? '✓ Different advice: B brings the deferred price back, A doesn’t.' : '✗ Not different as expected.'}`,
      '',
      '## Checks',
      '| | Check | Expect | Got |',
      '|---|---|---|---|',
      ...results.flatMap(r => r.checks.map(c => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`)),
      '',
      'Each `run-*/` folder: `README.md` (timeline), `frames/` (every lens change, named by ms from session start), `messages.jsonl`, `lens.jsonl`, `transcript.txt`, `review.json` (final coverage).',
      '',
    ].join('\n'),
  )
  log(`${ok ? 'PASS' : 'FAIL'} → ${OUT}README.md`)
  code = ok ? 0 : 1
} catch (err) {
  log(`ERROR ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
} finally {
  await stack?.stop()
  process.exit(code)
}
