// S4: grounded Q&A, timing and handoff, and coverage for the whole team, through the REAL stack.
//   npm run s4-check
// The demo deck and script (speech-service/fixtures/demo-talk.json) through the phone API, with
// 13 vs 30 settled. The plan, as the phone's Team tab would set it (P6):
//   90 s limit · Adhvik presents the first section · Abhi (glasses) the rest · the close gets 20 s.
// Voices: Samantha is Abhi (the wearer), Daniel is Adhvik or the judge. Four sessions:
//   qa       the judge asks "What was the margin?"  → "Margin · no figure in materials"
//   timing   Adhvik opens; then Abhi runs long     → "You're next · …", then "N s left · move to …"
//   control  Abhi alone, up to the Telegram line   → which cue the glasses offer there
//   covered  Adhvik gives the price early, then the same lines → the price isn't offered to Abhi
// Saved to evidence/s4/: per session, lens frames, messages, transcript and review; README.md
// with the checks. Exits non-zero if a check fails. (The simulator doesn't tell voices apart, so
// coverage here comes from what was said, whoever said it: on hardware the glasses' speaker
// role labels it.)
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { saveSession, sessionView, sleep, SPEECH_DIR, startLiveStack, timeline, type Line, type LiveStack, type SessionView } from './live-stack'

const WORK = fileURLToPath(new URL('./s4-check-out/', import.meta.url))
const OUT = fileURLToPath(new URL('../../evidence/s4/', import.meta.url))
mkdirSync(WORK, { recursive: true })
rmSync(`${WORK}run`, { recursive: true, force: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
writeFileSync(`${WORK}run.log`, '')
const log = (l: string) => {
  console.log(`[s4-check] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}
const fixture = JSON.parse(readFileSync(`${SPEECH_DIR}fixtures/demo-talk.json`, 'utf8')) as { messages: Array<Record<string, any>> }
const ABHI = 'Samantha'
const OTHER = 'Daniel'
const OPENING = 'Speakers lose their place when a question changes the order of the talk.'
const WORKFLOW: Line[] = [
  { text: 'Here is how it works. The glasses listen during the talk and show a short reminder after one second of silence.', pause: 2.5, voice: ABHI },
  { text: 'And a teammate can add a note from Telegram.', pause: 3, voice: ABHI, tag: 'telegram' },
]
const SESSIONS: Record<string, Line[]> = {
  qa: [
    { text: OPENING, pause: 1.5, voice: ABHI },
    { text: 'What was the margin?', pause: 3, voice: OTHER, tag: 'question' },
    { text: 'We have not shared a margin yet.', pause: 2, voice: ABHI },
  ],
  timing: [
    { text: OPENING, pause: 3, voice: OTHER, tag: 'adhvik' },
    { text: 'Thanks. Here is how it works.', pause: 2, voice: ABHI },
    { text: 'The glasses listen during the talk.', pause: 2, voice: ABHI },
    { text: 'They show a short reminder after one second of silence.', pause: 2.5, voice: ABHI },
    { text: 'That matters because speakers rehearse with slides.', pause: 2.5, voice: ABHI },
    { text: 'But a judge can jump straight to a different topic.', pause: 2.5, voice: ABHI },
    { text: 'When that happens, the speaker needs a way back.', pause: 2.5, voice: ABHI },
    { text: 'So the glasses keep track of what you covered.', pause: 2.5, voice: ABHI },
    { text: 'And what you still have to say.', pause: 3, voice: ABHI },
    { text: 'A teammate can add a note from Telegram.', pause: 3, voice: ABHI },
    { text: 'Let me say a little more about the workflow.', pause: 3, voice: ABHI },
    { text: 'It works without looking down at notes.', pause: 3, voice: ABHI },
    { text: 'And it never reads the script back to you.', pause: 3, voice: ABHI },
    { text: 'It only offers a few words when you stop.', pause: 3, voice: ABHI },
    { text: 'That is the whole idea of the workflow.', pause: 3.5, voice: ABHI },
  ],
  control: [{ text: OPENING, pause: 2, voice: ABHI }, ...WORKFLOW],
  covered: [
    { text: OPENING, pause: 1.5, voice: ABHI },
    { text: 'Our first customer pays thirty dollars a month and signed within two days.', pause: 2, voice: OTHER, tag: 'adhvik' },
    ...WORKFLOW,
  ],
}

interface Check { step: string; expect: string; got: string; pass: boolean }
const checks: Check[] = []
const lensInPause = (v: SessionView, p: SessionView['pauses'][number] | undefined, slot: 'cue' | 'status' = 'cue') => {
  if (!p) return null
  const during = v.lens.filter(l => l.t >= p.t - 50 && l.t <= Math.min(p.end_t, p.t + 2500))
  const before = [...v.lens].reverse().find(l => l.t < p.t - 50)
  return [...during].reverse().find(l => l[slot] && l[slot]!.trim())?.[slot] ?? (during.length ? null : (before?.[slot] ?? null))
}
const pauseAfter = (v: SessionView, re: RegExp) => {
  const u = v.finals.find(f => re.test(f.text))
  return { u, p: u ? v.pauses.find(p => p.at_ms >= u.end_ms - 200) : undefined }
}
const offersPrice = (t: string | null | undefined) => !!t && /\$30|48 hours|First customer · /i.test(t)

let stack: LiveStack | null = null
let code = 1
try {
  stack = await startLiveStack({ work: WORK, log })
  const s = stack
  const talk = fixture.messages.find(m => m.type === 'talk_upsert')!
  await s.phone('PUT', '/talks/talk-demo', { title: talk.title, presenters: [{ presenter_id: 'p-abhi', name: 'Abhi', wears_glasses: true }, { presenter_id: 'p-adhvik', name: 'Adhvik' }], wearer_presenter_id: 'p-abhi' })
  for (const m of fixture.messages.filter(x => x.type === 'source_upsert')) await s.phone('POST', '/talks/talk-demo/sources', { source_id: m.source_id, name: m.name, format: m.format, units: m.units })
  let outline = await s.waitOutline('talk-demo', 2)
  const k = outline.conflicts.find((c: any) => c.options.some((o: any) => /\b30\b/.test(o.value)))
  if (k) await s.phone('POST', '/talks/talk-demo/corrections', { conflict_id: k.conflict_id, resolution: 'use_option', option_index: k.options.findIndex((o: any) => /\b30\b/.test(o.value)), version: k.version })
  // The plan from the phone (P6): exact outline titles, a 90 s limit, the close's budget.
  const titles: string[] = outline.prep.sections.map((x: any) => x.title)
  const plan = {
    title: talk.title,
    time_limit_s: 90,
    wearer_presenter_id: 'p-abhi',
    presenters: [
      { presenter_id: 'p-abhi', name: 'Abhi', wears_glasses: true, sections: titles.slice(1) },
      { presenter_id: 'p-adhvik', name: 'Adhvik', sections: titles.slice(0, 1) },
    ],
    section_budgets: [{ title: titles.at(-1)!, seconds: 20 }],
  }
  const put = await s.phone('PUT', '/talks/talk-demo', plan)
  if (put.error) throw new Error(`plan refused: ${put.error}`)
  await sleep(3000)
  outline = await s.phone('GET', '/talks/talk-demo/prep')
  const planned = outline.prep.sections.map((x: any) => `${x.title} (${x.presenter_id === 'p-adhvik' ? 'Adhvik' : 'Abhi'}, ${x.est_duration_s} s)`)
  log(`plan: ${planned.join(' · ')}`)
  writeFileSync(`${OUT}plan.json`, JSON.stringify({ time_limit_s: 90, sections: outline.prep.sections.map((x: any) => ({ title: x.title, presenter: x.presenter_id, est_duration_s: x.est_duration_s, points: x.points.map((p: any) => p.summary) })) }, null, 2))
  await s.startSimulator('talk-demo', 'p-abhi')

  const views: Record<string, { v: SessionView; offset: number; spoken: ReturnType<LiveStack['buildTrack']>['spoken'] }> = {}
  for (const [name, lines] of Object.entries(SESSIONS)) {
    const track = s.buildTrack(name, lines)
    log(`${name}: ${lines.length} lines, ${track.length_s.toFixed(1)} s`)
    const session = await s.startSession()
    const dir = `${OUT}${name}/`
    const frames = s.frames(`${dir}frames/`, session.t)
    const offset = s.now() - session.t
    await s.play(track.file).done
    await sleep(2000)
    await s.endSession(session.session_id)
    frames.stop()
    await sleep(500)
    const v = sessionView(s, session.session_id, session.t)
    saveSession(dir, v)
    views[name] = { v, offset, spoken: track.spoken }
    writeFileSync(`${dir}README.md`, [`# S4 · ${name}`, '', `Service status: ${v.statuses.join(', ') || 'none sent'} · lens frames: ${frames.saved.length}`, '', '| t (ms) | what |', '|---|---|', ...timeline(v, track.spoken, offset), ''].join('\n'))
    await sleep(3000)
  }

  // 1. Grounded Q&A: no figure in the material → say so, don't invent one.
  {
    const v = views.qa.v
    const q = pauseAfter(v, /margin/i)
    const cue = lensInPause(v, q.p)
    checks.push({ step: 'Q&A · the judge asks “What was the margin?”', expect: 'the lens says there is no margin figure in the materials (nothing invented)', got: `heard “${q.u?.text ?? '—'}”; lens at the next pause: “${cue ?? 'nothing'}”`, pass: !!cue && /no figure in materials/i.test(cue) && /margin/i.test(cue) })
  }
  // 2. Handoff, then timing, on the status line.
  {
    const v = views.timing.v
    const handoff = v.lens.find(l => /you're next|you’re next/i.test(l.status ?? ''))
    const show = v.shows.find(x => x.kind === 'handoff')
    checks.push({ step: 'Handoff · Adhvik presents the first section', expect: '“You’re next · …” on the wearer’s status line before their section', got: handoff ? `“${handoff.status}” at +${handoff.t} ms` : `not shown (${show ? `sent: “${show.text}”` : 'never sent'})`, pass: !!handoff })
    const timing = v.lens.filter(l => /s left · move to|time up/i.test(l.status ?? ''))
    const distinct = [...new Set(timing.map(l => l.status))]
    const close = titles.at(-1)!.replace(/^the\s+/i, '').toLowerCase()
    checks.push({ step: 'Timing · the wearer runs past the plan', expect: `a “N s left · move to …” warning on the status line, ending with “move to ${close}” near the close`, got: distinct.length ? distinct.map(x => `“${x}”`).join(' → ') : `none (statuses sent: ${v.shows.filter(x => x.kind === 'timing').map(x => `“${x.text}”`).join(', ') || 'none'})`, pass: distinct.length > 0 && distinct.some(x => x!.includes(`move to ${close}`)) })
  }
  // 3. Coverage for the whole team: the same point in the talk, with and without Adhvik giving the price.
  {
    const at = (name: string) => lensInPause(views[name].v, pauseAfter(views[name].v, /telegram/i).p)
    const control = at('control')
    const covered = at('covered')
    const coveredV = views.covered.v
    const adhvikSaid = pauseAfter(coveredV, /thirty|\$30/i).u
    const priceAfter = coveredV.shows.filter(x => adhvikSaid && x.t > adhvikSaid.t && offersPrice(x.text))
    checks.push({ step: 'Control · Abhi alone, after “…a note from Telegram.”', expect: 'the glasses offer what comes next', got: `“${control ?? 'nothing'}”`, pass: !!control })
    checks.push({
      step: 'Team coverage · Adhvik gives the price early',
      expect: 'at the same point the price isn’t offered to Abhi, and it is never cued again',
      got: `Adhvik: “${adhvikSaid?.text ?? '—'}”; lens at the same point: “${covered ?? 'nothing'}”; later price cues: ${priceAfter.length ? priceAfter.map(x => `“${x.text}”`).join(', ') : 'none'}`,
      pass: !!adhvikSaid && !offersPrice(covered) && priceAfter.length === 0,
    })
  }

  const ok = checks.every(c => c.pass)
  writeFileSync(
    `${OUT}README.md`,
    [
      `# S4: grounded Q&A, timing and team coverage through the real stack: ${ok ? 'PASS' : 'FAIL'}`,
      '',
      `Even's simulator running the glasses app → speech-service (${s.health.ai}; ${s.health.stt}) → back to the lens. Voices: macOS Samantha (Abhi, wearing the glasses) and Daniel (Adhvik, or the judge), played into BlackHole.`,
      '',
      `**Plan from the phone (P6):** 90 s limit · ${planned.join(' · ')}.`,
      '',
      '| | Check | Expect | Got |',
      '|---|---|---|---|',
      ...checks.map(c => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`),
      '',
      'The simulator doesn’t tell voices apart (every utterance is `uncertain`), so coverage here comes from what was said, whoever said it. On the glasses, the speaker role labels it.',
      '',
      'Folders `qa/`, `timing/`, `control/`, `covered/`: `README.md` (timeline), `frames/`, `messages.jsonl`, `lens.jsonl`, `transcript.txt`, `review.json`.',
      '',
    ].join('\n'),
  )
  for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'} ${c.step}: ${c.got}`)
  log(`${ok ? 'PASS' : 'FAIL'} → ${OUT}README.md`)
  code = ok ? 0 : 1
} catch (err) {
  log(`ERROR ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
} finally {
  await stack?.stop()
  process.exit(code)
}
