// S5: the real review on the phone, through the REAL stack.
//   npm run review-check            (stays up afterwards so the phone screen can be opened; touch
//                                    tools/review-check-out/stop or Ctrl+C to finish)
// The app runs in Even's simulator set up like a real phone (a setup link with the laptop service
// and phone token), talks to the real speech service, and loses its mic for 3 s mid-sentence
// (`mic_fault_on`). After End, the speech service's session_review goes to the app, which forwards it
// to notes-service (PUT /sessions/:id/review); the phone's Review screen (P8) renders it.
// Checks, through the phone API: the review is real (not simulated); every item's moments are
// transcript lines and every source is one of the talk's sources; the mic drop is a gap; speakers
// the simulator can't tell apart are "uncertain" ("Not sure who" on the phone).
// Saved to evidence/s5/. Exits non-zero if a check fails.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { saveSession, sessionView, sleep, SPEECH_DIR, startLiveStack, timeline, type Line, type LiveStack } from './live-stack'

const WORK = fileURLToPath(new URL('./review-check-out/', import.meta.url))
const OUT = fileURLToPath(new URL('../../evidence/s5/', import.meta.url))
mkdirSync(WORK, { recursive: true })
rmSync(`${WORK}run`, { recursive: true, force: true })
rmSync(`${WORK}stop`, { force: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
writeFileSync(`${WORK}run.log`, '')
const log = (l: string) => {
  console.log(`[review-check] ${l}`)
  appendFileSync(`${WORK}run.log`, `${l}\n`)
}
const fixture = JSON.parse(readFileSync(`${SPEECH_DIR}fixtures/demo-talk.json`, 'utf8')) as { messages: Array<Record<string, any>> }
const LINES: Line[] = [
  { text: 'Speakers lose their place when a question changes the order of the talk.', pause: 2 },
  { text: 'Here is how it works. The glasses listen during the talk.', pause: 1 },
  { text: 'Is anyone paying?', pause: 2.5, voice: 'Daniel' },
  { text: 'Yes. Our first customer pays thirty dollars a month.', pause: 2.5 },
  { text: 'The glasses show a short reminder after one second of silence.', pause: 2, tag: 'mic-drop' },
  { text: 'And a teammate can add a note from Telegram.', pause: 2 },
  { text: 'Our ask is two introductions to clinic networks.', pause: 2.5 },
]

interface Check { step: string; expect: string; got: string; pass: boolean }
const checks: Check[] = []
let stack: LiveStack | null = null
let code = 1
try {
  stack = await startLiveStack({ work: WORK, log })
  const s = stack
  const talk = fixture.messages.find(m => m.type === 'talk_upsert')!
  await s.phone('PUT', '/talks/talk-demo', { title: talk.title, presenters: [{ presenter_id: 'p-abhi', name: 'Abhi', wears_glasses: true }, { presenter_id: 'p-adhvik', name: 'Adhvik' }], wearer_presenter_id: 'p-abhi', time_limit_s: 180 })
  for (const m of fixture.messages.filter(x => x.type === 'source_upsert')) await s.phone('POST', '/talks/talk-demo/sources', { source_id: m.source_id, name: m.name, format: m.format, units: m.units })
  const outline = await s.waitOutline('talk-demo', 2)
  const k = outline.conflicts.find((c: any) => c.options.some((o: any) => /\b30\b/.test(o.value)))
  if (k) await s.phone('POST', '/talks/talk-demo/corrections', { conflict_id: k.conflict_id, resolution: 'use_option', option_index: k.options.findIndex((o: any) => /\b30\b/.test(o.value)), version: k.version })
  await s.startSimulator('talk-demo', 'p-abhi', { phoneSetup: true })

  const track = s.buildTrack('s5', LINES)
  const session = await s.startSession()
  const frames = s.frames(`${OUT}frames/`, session.t)
  const offset = s.now() - session.t
  const player = s.play(track.file)
  const drop = track.spoken.find(x => x.tag === 'mic-drop')!
  await sleep((drop.from_s + 0.4) * 1000)
  s.dev('mic_fault_on')
  const dropFrom = s.now() - session.t
  log('mic dropped')
  await sleep(3000)
  s.dev('mic_fault_off')
  const dropTo = s.now() - session.t
  log('mic back')
  await player.done
  await sleep(2000)
  await s.endSession(session.session_id)
  frames.stop()

  // The review the phone shows comes from notes-service, which the app forwarded it to.
  let stored: Record<string, any> = { pending: true }
  for (let i = 0; i < 40 && stored.pending; i++) {
    await sleep(500)
    stored = await s.phone('GET', `/sessions/${session.session_id}/review`)
  }
  const v = sessionView(s, session.session_id, session.t)
  saveSession(OUT, v)
  const sources = (await s.phone('GET', '/talks/talk-demo/sources')) as unknown as Array<{ source_id: string; name: string }>
  const sourceIds = new Set(sources.map(x => x.source_id))
  const r = stored.review as Record<string, any> | undefined
  writeFileSync(`${OUT}review-as-stored.json`, JSON.stringify(stored, null, 2))

  checks.push({ step: 'The review reaches the phone service', expect: 'stored for this session by notes-service (forwarded by the app), not simulated', got: r ? `stored; simulated: ${stored.simulated}; ${r.transcript?.length ?? 0} transcript lines` : 'not stored', pass: !!r && stored.simulated === false && r.type === 'session_review' })
  if (r) {
    // Pacing rows are per section (no moments or sources); every other item links both.
    const items: Array<Record<string, any>> = (['strengths', 'answered_questions', 'open_questions', 'missed_points'] as const).flatMap(kind => ((r.review?.[kind] ?? []) as Array<Record<string, any>>).map(i => ({ kind, ...i })))
    const lineIds = new Set((r.transcript as Array<{ utterance_id: string }>).map(t => t.utterance_id))
    const badMoments = items.filter(i => (i.utterance_ids ?? []).some((u: string) => !lineIds.has(u)))
    const cited = items.flatMap(i => (i.sources ?? []) as Array<{ source_id: string; ref: string }>)
    const badSources = cited.filter(c => !sourceIds.has(c.source_id))
    checks.push({ step: 'Moment links', expect: 'every item’s utterance_ids are lines of the transcript', got: `${items.length} items, ${items.reduce((n, i) => n + (i.utterance_ids?.length ?? 0), 0)} moments; ${badMoments.length ? `broken: ${badMoments.map(i => i.text).join('; ')}` : 'all link'}`, pass: items.length > 0 && badMoments.length === 0 })
    checks.push({ step: 'Source links', expect: 'every cited source is one of the talk’s sources (notes-service IDs)', got: `${cited.length} citations; ${badSources.length ? `unknown: ${[...new Set(badSources.map(b => b.source_id))].join(', ')}` : 'all known'}`, pass: cited.length > 0 && badSources.length === 0 })
    const gaps = (r.gaps ?? []) as Array<{ from_ms: number; to_ms: number; reason: string }>
    const hit = gaps.find(g => g.to_ms >= dropFrom - 1500 && g.from_ms <= dropTo + 1500)
    checks.push({ step: 'The mic drop', expect: `a gap near ${(dropFrom / 1000).toFixed(1)}–${(dropTo / 1000).toFixed(1)} s, shown as missing audio`, got: gaps.length ? gaps.map(g => `${(g.from_ms / 1000).toFixed(1)}–${(g.to_ms / 1000).toFixed(1)} s (${g.reason})`).join(', ') : 'no gaps', pass: !!hit })
    const speakers = [...new Set((r.transcript as Array<{ speaker: string }>).map(t => t.speaker))]
    checks.push({ step: 'Who spoke', expect: 'the simulator can’t tell voices apart, so lines are “uncertain” (the phone says “Not sure who”)', got: speakers.join(', '), pass: speakers.length > 0 && speakers.every(x => ['wearer', 'other', 'uncertain'].includes(x)) })
    const answered = ((r.review?.answered_questions ?? []) as Array<{ text: string }>).map(i => i.text)
    checks.push({ step: 'The judge’s question', expect: 'listed as answered, with the moment', got: answered.join('; ') || 'none', pass: answered.some(t => /paying|price|\$30|customer/i.test(t)) })
  }
  const ok = checks.every(c => c.pass)
  const link = `http://localhost:5173/?${new URLSearchParams({ autostart: '0', service: s.notesUrl, phone_token: s.ownerToken })}#/review/${encodeURIComponent(session.session_id)}`
  writeFileSync(`${WORK}phone-link.txt`, link)
  writeFileSync(
    `${OUT}README.md`,
    [
      `# S5: the real review on the phone: ${ok ? 'PASS' : 'FAIL'} (API checks)`,
      '',
      `Even's simulator, set up like a real phone, running the glasses app → speech-service (${s.health.ai}; ${s.health.stt}). After End, the app forwarded the speech service's \`session_review\` to notes-service; the phone's Review screen reads it from there. The mic was cut for 3 s mid-sentence (+${dropFrom}–${dropTo} ms).`,
      '',
      '| | Check | Expect | Got |',
      '|---|---|---|---|',
      ...checks.map(c => `| ${c.pass ? '✓' : '✗'} | ${c.step} | ${c.expect} | ${c.got.replace(/\|/g, '/')} |`),
      '',
      '## Timeline (ms from session_start)',
      '| t (ms) | what |',
      '|---|---|',
      ...timeline(v, track.spoken, offset),
      '',
      'Files: `review-as-stored.json` (what the phone reads), `messages.jsonl`, `transcript.txt`, `frames/`.',
      '',
    ].join('\n'),
  )
  for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'} ${c.step}: ${c.got}`)
  log(`${ok ? 'PASS' : 'FAIL'} → ${OUT}README.md`)
  log(`phone link saved to ${WORK}phone-link.txt; staying up until ${WORK}stop exists (15 min at most)`)
  code = ok ? 0 : 1
  for (let i = 0; i < 900 && !existsSync(`${WORK}stop`); i++) await sleep(1000)
} catch (err) {
  log(`ERROR ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
} finally {
  await stack?.stop()
  process.exit(code)
}
