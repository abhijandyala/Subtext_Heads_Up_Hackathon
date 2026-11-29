// A whole presentation, the way a user does it, through the REAL stack, with screenshots of everything.
//   npm run presentation-run [-- --hold]
// Even's simulator runs the app set up like a phone. Every phone step is a TAP on the visible screen
// (a dev hook presses the button or link by its label), except creating the talk, which needs typing:
// that one is the phone API's PUT, the same call the New talk form makes.
//   1. a talk: Abhi wears the glasses, Adhvik presents too, 2 minutes
//   2. Material: the sample deck, then the sample script (read in the phone, as an upload would be)
//   3. the real assistant builds the outline (OpenAI); the home screen's steps; What AI knows
//   4. Conflicts: tap "Use 30", then "Confirm"
//   5. a teammate joins through Telegram (the fake Telegram, a scripted teammate)
//   6. Before you start → tap "Start now"
//   7. the talk, spoken by macOS voices into the simulator's mic (BlackHole): Samantha is Abhi, Daniel
//      a judge. Abhi blanks twice (long pauses), the judge asks a question, the teammate sends a note.
//   8. tap End twice → the Review
// Every lens change is saved; the phone is screenshotted at each step and during the talk.
// Output: tools/presentation-run-out/ (phone-*.png, lens/, timeline, transcript, review) and README.md.
// --hold keeps everything up afterwards (touch tools/presentation-run-out/stop to finish), so the
// phone screens can be opened in a browser against the same service.
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { saveSession, sessionView, sleep, startLiveStack, timeline, type Line, type LiveStack } from './live-stack'

const WORK = fileURLToPath(new URL('./presentation-run-out/', import.meta.url))
const HOLD = process.argv.includes('--hold')
rmSync(WORK, { recursive: true, force: true })
mkdirSync(`${WORK}lens`, { recursive: true })
const log = (l: string) => {
  console.log(`[presentation] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}

const TALK = 'talk-pres'
const ABHI = 'Samantha'
const JUDGE = 'Daniel'
const LINES: Line[] = [
  { text: 'Hi everyone, we are Speaking Cues.', pause: 1.2, voice: ABHI },
  { text: 'We help speakers keep their place when a question changes the order.', pause: 1.2, voice: ABHI },
  { text: 'Most speakers rehearse with slides, and then a judge asks about pricing on slide two.', pause: 5, voice: ABHI, tag: 'blank-1' },
  { text: 'Right. Our glasses listen during the talk, and offer a few words when the room falls quiet.', pause: 1.2, voice: ABHI, tag: 'note-during' },
  { text: 'The speaker decides how to say the rest.', pause: 4, voice: ABHI, tag: 'note-pause' },
  { text: 'How many customers do you have?', pause: 4, voice: JUDGE, tag: 'question' },
  // The speaker gets things wrong, the way people do.
  { text: 'Today we have thirteen paying customers this month.', pause: 4, voice: ABHI, tag: 'wrong-figure' },
  { text: 'Sorry, thirty. Thirty paying customers.', pause: 1.5, voice: ABHI },
  { text: 'Our first customer signed up within, um,', pause: 4, voice: ABHI, tag: 'unfinished' },
  { text: 'within two days, and pays thirty dollars a month.', pause: 1.5, voice: ABHI },
  { text: 'We are asking for two introductions to schools that run debate clubs.', pause: 2, voice: ABHI },
  { text: 'Thank you.', pause: 3, voice: ABHI },
]

interface Step { step: string; got: string; pass: boolean; shot?: string }
const steps: Step[] = []
let shotN = 0
let stack: LiveStack | null = null
let code = 1

async function phoneStep(s: LiveStack, step: string, action: () => unknown, ok: (x: { hash: string; text: string }) => boolean, ms = 8000, name?: string) {
  await action()
  const t0 = Date.now()
  let scr = await s.phoneScreen()
  while (!ok(scr) && Date.now() - t0 < ms) {
    await sleep(600)
    scr = await s.phoneScreen()
  }
  const pass = ok(scr)
  let shot: string | undefined
  if (name) {
    shot = `phone-${String(++shotN).padStart(2, '0')}-${name}.png`
    await s.phoneShot(`${WORK}${shot}`)
  }
  const line = scr.text.split('\n').map(l => l.trim()).filter(Boolean).filter(l => !/^(Speaking Cues|Subtext|Laptop ✓|AI ✓|AI \(simulated\)|‹ .*)$/.test(l)).slice(0, 3).join(' · ').slice(0, 140)
  steps.push({ step, got: `${scr.hash || '#/'} · ${line}`, pass, shot })
  log(`${pass ? 'PASS' : 'FAIL'} ${step}`)
  return scr
}

try {
  stack = await startLiveStack({ work: WORK, log })
  const s = stack
  const tap = (label: string) => () => s.dev(`tap:${label}`)
  const route = (hash: string) => () => s.dev(`route:${hash}`)

  // 1. The talk (the New talk form's PUT).
  const put = await s.phone('PUT', `/talks/${TALK}`, {
    title: 'Pitch to the judges',
    presenters: [
      { presenter_id: 'p-abhi-pres', name: 'Abhi', wears_glasses: true },
      { presenter_id: 'p-adhvik-pres', name: 'Adhvik', wears_glasses: false },
    ],
    wearer_presenter_id: 'p-abhi-pres',
    time_limit_s: 120,
  })
  if (put.error) throw new Error(`talk refused: ${put.error}`)
  await s.startSimulator(TALK, 'p-abhi-pres', { phoneSetup: true })
  // A talk interrupted in an earlier run (within 15 minutes) is resumed by the app's crash recovery: end it first.
  s.dev('end')
  await sleep(3000)

  // 2. Material, by taps.
  await phoneStep(s, 'Home: the new talk and its steps', route('#/'), x => x.text.includes('Pitch to the judges') && x.text.includes('Add your slides and script'), 8000, 'home-new-talk')
  await phoneStep(s, 'Open the talk → Material', tap('Pitch to the judges'), x => x.hash.includes(`/talk/${TALK}`) && /Upload a file/i.test(x.text), 6000, 'material-empty')
  await phoneStep(s, 'Sample deck: read in the phone', route(`#/talk/${TALK}/add/sample-deck`), x => x.text.includes('7 slides'), 20000, 'sample-deck')
  await phoneStep(s, '“‹ Material”, then “sample script”', async () => (s.dev('tap:‹ Material'), await sleep(1500), s.dev(`route:#/talk/${TALK}/add/sample-script`)), x => x.text.includes('Saved.') && x.text.includes('para 1'), 10000, 'sample-script')

  // 3. The real outline.
  log('waiting for the real outline (OpenAI)…')
  let prep = await s.waitOutline(TALK, 2)
  await phoneStep(s, 'Home: material ✓, outline ✓, a conflict to settle', route('#/'), x => /\d+ points/.test(x.text) && /conflict/.test(x.text), 15000, 'home-after-material')
  await phoneStep(s, '“What AI knows”: the outline with sources', route(`#/talk/${TALK}/outline`), x => /\d+ points? in \d+ sections?/.test(x.text), 8000, 'outline')

  // 4. The conflict, by taps.
  const conflict = (prep.conflicts as Array<{ options: Array<{ value: string }> }>).find(c => c.options.some(o => /\b30\b/.test(o.value)))
  if (conflict) {
    await phoneStep(s, 'Conflicts: 13 vs 30, unresolved', route(`#/talk/${TALK}/conflicts`), x => /unresolved/i.test(x.text) && x.text.includes('Use 30'), 8000, 'conflict')
    await phoneStep(s, 'Tap “Use 30”: a read-back', tap('Use 30'), x => x.text.includes('Confirm'), 5000)
    await phoneStep(s, 'Tap “Confirm”: decided', tap('Confirm'), x => x.text.includes('Using 30'), 8000, 'conflict-decided')
  } else steps.push({ step: 'Conflicts: 13 vs 30', got: 'the assistant found no 13 vs 30 conflict this time', pass: false })
  prep = await s.phone('GET', `/talks/${TALK}/prep`)

  // 5. A teammate on Telegram.
  const mate = await s.pairTeammate(TALK, 'p-abhi-pres')
  await phoneStep(s, 'Team: presenters, the time limit, the teammate', route(`#/talk/${TALK}/team`), x => /Who presents/i.test(x.text) && x.text.includes('Adhvik'), 8000, 'team')
  await phoneStep(s, 'Home: ready to start', route('#/'), x => x.text.includes('Ready: start the talk'), 8000, 'home-ready')

  // 6. Start from the phone.
  const track = s.buildTrack('talk', LINES, 1)
  log(`track: ${track.length_s.toFixed(1)} s`)
  const before = new Set(s.records.filter(r => r.msg.type === 'session_start').map(r => String(r.msg.session_id)))
  await phoneStep(s, 'Before you start', route(`#/talk/${TALK}/before-start`), x => x.text.includes('Start now'), 8000, 'before-start')
  await phoneStep(s, 'Tap “Start now”: Live', tap('Start now'), x => x.hash === '#/live' && /On the lens now/i.test(x.text), 60000, 'live-start') // the simulator's mic can be slow to start
  const startRec = s.records.find(r => r.msg.type === 'session_start' && !before.has(String(r.msg.session_id)))
  if (!startRec) throw new Error('no session_start from the phone’s Start')
  const sid = String(startRec.msg.session_id)
  await sleep(1500) // the mic is armed after the page is up

  // 7. The talk.
  const frames = s.frames(`${WORK}lens/`, startRec.t)
  const playT = s.now()
  const player = s.play(track.file)
  const at = (tag: string) => track.spoken.find(x => x.tag === tag)!
  // The teammate's note goes out mid-sentence; it should wait for the next pause.
  const noteLine = at('note-during')
  setTimeout(() => void mate.say('Slow down and look at the judges'), Math.round((noteLine.from_s + 1.5) * 1000))
  // The phone during the talk: a screenshot in each blank, after the question, and now and then.
  const phoneTimes = [...['blank-1', 'note-pause', 'question', 'wrong-figure', 'unfinished'].map(tag => at(tag).to_s + 2.2), track.length_s - 1]
  const phoneShots = phoneTimes.map((t, i) =>
    sleep(t * 1000).then(async () => {
      const f = `phone-live-${i + 1}-t${Math.round(t)}s.png`
      await s.phoneShot(`${WORK}${f}`).catch(() => {})
      await s.glassesShot(`${WORK}glasses-live-${i + 1}-t${Math.round(t)}s.png`).catch(() => {})
      return f
    }),
  )
  await player.done
  await Promise.all(phoneShots)
  await sleep(2000)
  frames.stop()

  // 8. End from the phone, and the review.
  await phoneStep(s, 'Tap “End”: asks again', tap('End'), x => x.text.includes('Tap again to end the talk'), 4000)
  await phoneStep(s, 'Tap again: the talk ends → Review', tap('Tap again to end the talk'), x => /#\/review\//.test(x.hash), 20000)
  const reviewScr = await phoneStep(s, 'The review arrives', () => {}, x => /Transcript/i.test(x.text) && !x.text.includes('isn’t ready yet'), 40000, 'review')
  writeFileSync(`${WORK}phone-review.txt`, reviewScr.text)
  await phoneStep(s, 'Home afterwards', route('#/'), x => x.text.includes('Pitch to the judges'), 8000, 'home-after')

  // The record.
  const v = sessionView(s, sid, startRec.t)
  saveSession(`${WORK}session/`, v)
  const offset = playT - startRec.t
  const cueShown = (tag: string) => {
    const line = at(tag)
    const from = offset + line.to_s * 1000
    const to = from + (LINES.find(l => l.tag === tag)!.pause * 1000)
    // What the lens shows during the blank: the latest state up to its end (a cue held from the pause before counts).
    return v.lens.filter(l => l.t <= to + 300).at(-1)?.cue?.trim() || null // a space is a cleared line
  }
  const mateShown = v.lens.find(l => l.mate && /slow down/i.test(l.mate))
  const checks = [
    { step: 'Blank 1 (after “…pricing on slide two”): a cue on the lens', got: cueShown('blank-1') ?? 'nothing', pass: !!cueShown('blank-1') },
    { step: 'The teammate’s note (sent mid-sentence) shows at a pause, not during speech', got: mateShown ? `“${mateShown.mate}” at ${(mateShown.t / 1000).toFixed(1)} s` : 'never shown', pass: !!mateShown && mateShown.t > offset + noteLine.to_s * 1000 },
    { step: 'The judge’s question: an answer cue from the material', got: cueShown('question') ?? 'nothing', pass: !!cueShown('question') },
    { step: 'A wrong figure (“thirteen”, after 30 was settled): a check on the lens', got: cueShown('wrong-figure') ?? 'nothing', pass: /30/.test(cueShown('wrong-figure') ?? '') },
    { step: 'Trailing off (“signed up within, um,”): the figure to finish with', got: cueShown('unfinished') ?? 'nothing', pass: /48 hours|two days|2 days/i.test(cueShown('unfinished') ?? '') },
    { step: 'The talk’s name heard right (keyterms): “Speaking Cues”, not “speakingQs”', got: v.finals[0]?.text ?? 'nothing', pass: /speaking cues/i.test(v.finals[0]?.text ?? '') },
    { step: 'A transcript', got: `${v.finals.length} final lines`, pass: v.finals.length >= LINES.length - 2 },
    { step: 'The review (real, not simulated)', got: v.review ? `${(v.review.review?.missed_points ?? []).length} missed · ${(v.review.review?.strengths ?? []).length} strengths` : 'none', pass: !!v.review },
  ]
  for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'} ${c.step}: ${c.got}`)
  const all = [...steps, ...checks]
  writeFileSync(
    `${WORK}README.md`,
    [
      `# A whole presentation, by taps and voices, in Even's simulator: ${all.every(x => x.pass) ? 'PASS' : 'FAIL'}`,
      '',
      `${new Date().toISOString()} · speech service: ${s.health.ai} · ${s.health.stt} · fake Telegram with a scripted teammate. Lens frames: lens/ (${frames.saved.length}).`,
      '',
      '## Phone steps',
      '| | Step | Got | Screen |',
      '|---|---|---|---|',
      ...steps.map(x => `| ${x.pass ? '✓' : '✗'} | ${x.step} | ${x.got.replace(/\|/g, '/')} | ${x.shot ? `[${x.shot}](${x.shot})` : ''} |`),
      '',
      '## The talk',
      '| | Check | Got |',
      '|---|---|---|',
      ...checks.map(x => `| ${x.pass ? '✓' : '✗'} | ${x.step} | ${String(x.got).replace(/\|/g, '/')} |`),
      '',
      '## Timeline (ms since session_start)',
      '| t | what |',
      '|---|---|',
      ...timeline(v, track.spoken, offset),
      '',
    ].join('\n'),
  )
  code = all.every(x => x.pass) ? 0 : 1
  log(`${all.filter(x => x.pass).length}/${all.length} pass → tools/presentation-run-out/README.md`)
  if (HOLD) {
    log(`holding: phone link http://localhost:5173/?service=${encodeURIComponent(s.notesUrl)}&phone_token=${s.ownerToken}&talk=${TALK} · touch tools/presentation-run-out/stop to finish`)
    while (!existsSync(`${WORK}stop`)) await sleep(1000)
  }
} catch (err) {
  log(`ERROR ${err instanceof Error ? err.stack : String(err)}`)
} finally {
  await stack?.stop()
  process.exit(code)
}
