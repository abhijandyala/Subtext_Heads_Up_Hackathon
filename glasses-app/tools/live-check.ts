// S2: the brief's integration check through the REAL stack, recorded (see tools/live-stack.ts).
//   npm run live-check            → a spoken recording played into the simulator's mic (BlackHole), unattended
//   npm run live-check -- --live  → your voice on the Mac mic; read the lines it prints
// The check (Abhi's brief, "one early integration check"):
//  1. speak, pause → a real cue on the lens
//  2. "Our first customer signed up within…" pause → "48 hours" on the lens
//  3. say "two days" → that cue clears as spoken
//  4. a Telegram note sent during speech shows at the next pause
// Saved to evidence/s2/<recording|live>/: lens frames, the service's messages with timestamps, the
// transcript, the review, and README.md with pass/fail. Exits non-zero if a check fails.
// LIVE_CHECK_AID picks another input for --live (see `ffmpeg -f avfoundation -list_devices true -i ''`).
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { pasteToUnits, pdfToUnits, type PdfLib } from '../src/phone/extract'
import { ROOT, saveSession, sessionView, sleep, startLiveStack, timeline, type Line, type LiveStack, type Spoken } from './live-stack'

const { values: args } = parseArgs({ options: { live: { type: 'boolean', default: false } } })
const LIVE = args.live
const WORK = fileURLToPath(new URL('./live-check-out/', import.meta.url))
const OUT = fileURLToPath(new URL(`../../evidence/s2/${LIVE ? 'live' : 'recording'}/`, import.meta.url))
const NOTE = 'Mention the clinic pilot'
mkdirSync(WORK, { recursive: true })
rmSync(`${WORK}run`, { recursive: true, force: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
writeFileSync(`${WORK}run.log`, '')
const log = (l: string) => {
  console.log(`[live-check] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}

/** What is spoken, in order, with the silence after each line. */
const LINES: Array<Line & { note?: true }> = [
  { text: 'Speakers lose their place when a question changes the order of the talk.', pause: 2.5 },
  { text: 'We help speakers keep their place.', pause: 2 },
  { text: 'Our first customer signed up within', pause: 3.5 },
  { text: 'two days, and pays thirty dollars a month.', pause: 3.5, note: true },
  { text: 'Our ask is two introductions to schools that run debate clubs.', pause: 2.5 },
]

interface Check { step: string; expect: string; got: string; pass: boolean }
const checks: Check[] = []
let code = 1
let stack: LiveStack | null = null

try {
  stack = await startLiveStack({ work: WORK, log, live: LIVE, mic: process.env.LIVE_CHECK_AID })
  const s = stack
  const fixtures = `${ROOT}public/fixtures/`
  const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib
  await s.phone('POST', '/talks/talk-demo/sources', { name: 'Sample pitch deck', format: 'pdf', units: await pdfToUnits(new Uint8Array(readFileSync(`${fixtures}pitch-deck.pdf`)), lib) })
  await s.phone('POST', '/talks/talk-demo/sources', { name: 'Sample script', format: 'text', units: pasteToUnits(readFileSync(`${fixtures}script.txt`, 'utf8')) })
  const outline = await s.waitOutline('talk-demo', 2)
  const points = outline.prep.sections.flatMap((x: any) => x.points)
  writeFileSync(`${OUT}outline.json`, JSON.stringify({ simulated: outline.simulated, sections: outline.prep.sections.map((x: any) => ({ title: x.title, points: x.points.map((p: any) => ({ summary: p.summary, details: p.details, source: p.sources[0]?.ref })) })), conflicts: outline.conflicts.map((c: any) => ({ subject: c.subject, options: c.options.map((o: any) => o.value) })) }, null, 2))
  const fc = points.find((p: any) => /48 hours/.test(`${p.summary} ${p.details.join(' ')}`))
  checks.push({ step: 'Material: the sample deck and script, through the real service', expect: 'an outline (not simulated) with "First customer within 48 hours"', got: `${outline.prep.sections.length} sections, ${points.length} points; ${fc ? `“${fc.summary}”` : 'no 48 hours point'}`, pass: !outline.simulated && !!fc })

  const adhvik = await s.pairTeammate('talk-demo', 'p-abhi')
  await s.startSimulator('talk-demo', 'p-abhi')

  // Start, speak, send the note during speech, End.
  const track = LIVE ? null : s.buildTrack('s2', LINES)
  const session = await s.startSession()
  const frames = s.frames(`${OUT}frames/`, session.t)
  const playT = s.now()
  let noteSentT: number | null = null
  const spoken: Spoken[] = track?.spoken ?? []
  if (track) {
    const player = s.play(track.file)
    const noteLine = track.spoken[LINES.findIndex(l => l.note)]
    await sleep((noteLine.from_s + 0.6) * 1000)
    adhvik.say(NOTE)
    noteSentT = s.now()
    log('teammate note sent during speech')
    await player.done
    await sleep(1500)
  } else {
    // Follows your speech: the note goes out when the transcript hears "two days" (you're still
    // speaking), and the run ends a few seconds after "debate clubs" (or after 2 minutes).
    console.log('\n──── Read these aloud now, with a pause of a second or two after each line ────\n')
    for (const l of LINES) console.log(`   ${l.text}${l.note ? '      ← a Telegram note is sent while you say this' : ''}\n`)
    const heard = (re: RegExp, final?: boolean) => s.records.some(r => r.msg.type === 'transcript_update' && (final === undefined || r.msg.final === final) && re.test(String(r.msg.text)))
    const t0 = s.now()
    while (s.now() - t0 < 120_000 && !heard(/debate|clubs/i, true)) {
      if (noteSentT === null && heard(/\b(two|2)\b.*\bdays?\b|\bdays\b/i)) {
        adhvik.say(NOTE)
        noteSentT = s.now()
        log('teammate note sent during speech')
      }
      await sleep(100)
    }
    if (noteSentT === null) log('never heard "two days": no note was sent')
    await sleep(3000)
  }
  await s.endSession(session.session_id)
  frames.stop()
  await sleep(300)

  const v = sessionView(s, session.session_id, session.t)
  const { pauses, lens, finals, shows, clears } = v
  const s48 = (text: string) => /48\s*hours?/i.exec(text)?.[0] ?? text

  // Check 1: speak, pause → a real cue on the lens during the first pause.
  const p1 = pauses[0]
  const lensInP1 = p1 ? lens.find(l => l.t >= p1.t - 50 && l.t <= Math.min(p1.end_t, p1.t + 3000) && l.cue) : undefined
  checks.push({ step: '1 · Speak, pause', expect: 'pause_start from the service, and a cue on the lens during that pause', got: p1 ? `pause at ${p1.at_ms} ms (session audio); lens: ${lensInP1 ? `“${lensInP1.cue}” at +${lensInP1.t - p1.t} ms` : 'no cue'}` : 'no pause_start', pass: !!lensInP1 })

  // Check 2 and 3: "48 hours" shows at the pause after "…within", then "two days" clears it as spoken.
  const cue48 = shows.find(x => /48\s*hours?/i.test(x.text))
  const lens48 = cue48 ? lens.find(l => l.t >= cue48.t && l.cue?.includes(s48(cue48.text))) : undefined
  checks.push({ step: '2 · “Our first customer signed up within…” and a pause', expect: 'a cue with 48 hours on the lens', got: cue48 ? `${cue48.label} · “${cue48.text}”; lens ${lens48 ? `shows it at +${lens48.t} ms` : 'never showed it'}` : `no 48 hours cue (cues: ${shows.map(x => `“${x.text}”`).join(', ') || 'none'})`, pass: !!lens48 })
  const clear48 = cue48 ? clears.find(c => c.id === cue48.id) : undefined
  const evidence = clear48?.utt ? finals.find(f => f.id === clear48.utt)?.text : undefined
  const offLens = clear48 ? lens.find(l => l.t >= clear48.t && !l.cue?.includes(s48(cue48!.text))) : undefined
  checks.push({ step: '3 · Say “two days”', expect: 'the 48 hours cue clears as spoken, citing that utterance, and leaves the lens', got: clear48 ? `cue_clear ${clear48.reason}; evidence “${evidence ?? clear48.utt ?? '—'}”; lens ${offLens ? `cleared at +${offLens.t} ms` : 'still showing it'}` : 'never cleared', pass: clear48?.reason === 'spoken' && /two days|2 days/i.test(evidence ?? '') && !!offLens })

  // Check 4: the note sent during speech waits for the next pause.
  const sentRel = noteSentT === null ? null : v.rel(noteSentT)
  const nextPause = sentRel === null ? undefined : pauses.find(p => p.t > sentRel)
  const mateFirst = lens.find(l => l.mate && l.mate.includes('clinic'))
  const forwarded = v.of('teammate_note').find(r => r.dir === 'app→svc')
  checks.push({
    step: '4 · A Telegram note during speech',
    expect: 'it reaches the app (and the service), and shows on the lens at the next pause, not during speech',
    got: `sent at +${sentRel} ms; ${forwarded ? 'forwarded to the service' : 'not forwarded'}; next pause +${nextPause?.t ?? '—'} ms; lens shows it ${mateFirst ? `at +${mateFirst.t} ms (“${mateFirst.mate}”)` : 'never'}`,
    pass: !!mateFirst && !!nextPause && mateFirst.t >= nextPause.t - 50 && !!forwarded,
  })

  saveSession(OUT, v)
  const ok = checks.every(c => c.pass)
  writeFileSync(
    `${OUT}README.md`,
    [
      `# S2 live check (${LIVE ? 'live: Mac microphone' : 'recording through BlackHole'}): ${ok ? 'PASS' : 'FAIL'}`,
      '',
      `Real stack: Even's simulator running the glasses app → recording proxy → speech-service (${s.health.ai}; ${s.health.stt}) · notes-service with the fake Telegram and a scripted teammate. Times are from the moment the service saw \`session_start\`.`,
      LIVE ? 'Audio: the MacBook microphone.' : `Audio: macOS speech (Samantha) played into BlackHole, the simulator's microphone, starting at +${playT - session.t} ms.`,
      '',
      '| | Step | Expect | Got |',
      '|---|---|---|---|',
      ...checks.map(c => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`),
      '',
      `**Service status:** ${v.statuses.join(', ') || 'none sent'} · audio frames sent: ${s.audioFrames()} · lens frames saved: ${frames.saved.length}`,
      '',
      '## Timeline',
      '| t (ms) | what |',
      '|---|---|',
      ...timeline(v, spoken, LIVE ? 0 : playT - session.t),
      '',
      'Files: `frames/` (every lens change, named by time), `messages.jsonl` (every contract message, both ways), `lens.jsonl` (what the app reported the lens showing), `transcript.txt`, `review.json`, `outline.json`.',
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
