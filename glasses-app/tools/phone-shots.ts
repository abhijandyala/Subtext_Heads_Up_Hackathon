// Section 3 evidence: the phone screens inside Even's official simulator
// (its real WebView, /api/screenshot/webview), plus the WebView probe there.
//   npm run phone-shots            → evidence/p0/ (the shell, material loaded over the API)
//   npm run phone-shots -- p45     → evidence/p45/ (the outline, conflicts, decisions and their status)
//   npm run phone-shots -- p78     → evidence/p78/ (before Start, live, End, the review)
//   npm run phone-shots -- p2      → evidence/p2/ (material added THROUGH the app: the sample
//                                    PDF read by pdf.js inside the simulator, the sample script,
//                                    a new version, and what the assistant made of it)
// Self-contained: its own notes-service (fake Telegram, temp database, port
// 8796) relaying prep to this harness's fake gateway (simulated assistant).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startHarness } from './harness'

const SET = (['p2', 'p45', 'p78'] as const).find(x => x === process.argv[2]) ?? 'p0'
const OUT = (process.env.EVIDENCE_DIR ?? fileURLToPath(new URL(`../../evidence/${SET}/`, import.meta.url))).replace(/\/?$/, '/')
const WORK = fileURLToPath(new URL('./phone-shots-out/', import.meta.url))
const PORT = 8796
const GW_PORT = 8798
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (l: string) => console.log(`[phone-shots] ${l}`)

rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const { startService } = await import('../../notes-service/src/service.ts')
const { FakeTelegram } = await import('../../notes-service/tools/fake-telegram/server.ts')
const tg = await new FakeTelegram('123456:fake-test-token').start()
const dbDir = mkdtempSync(join(tmpdir(), 'phone-shots-'))
const svc = await startService(
  { token: '123456:fake-test-token', apiRoot: tg.url, dbPath: join(dbDir, 'n.db'), port: PORT, pollTimeoutS: 1, prepUrl: `ws://localhost:${GW_PORT}/prep` },
  { log: l => say(`service ${l}`) },
)
const api = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return res.status === 204 ? null : ((await res.json()) as Record<string, any>)
}

// P0: the demo material (synthetic) over the API. P2 adds it through the app instead.
if (SET === 'p0') await api('POST', '/talks/talk-demo/sources', {
  source_id: 'deck',
  name: 'Pitch deck.pdf',
  format: 'pdf',
  units: [
    { ref: 'slide 1', kind: 'slide', text: 'Speaking cues for Even G2', readable: true },
    { ref: 'slide 2', kind: 'slide', text: 'The problem. A question changes the order and the speaker loses their place.', readable: true },
    { ref: 'slide 3', kind: 'slide', text: 'Traction. 13 paying customers this month.', readable: true },
    { ref: 'slide 4', kind: 'slide', text: 'First customer within 48 hours at $30 per month.', readable: true },
    { ref: 'slide 5', kind: 'slide', text: '', readable: false },
    { ref: 'slide 6', kind: 'slide', text: 'The ask. Two introductions to schools that run debate clubs.', readable: true },
  ],
})
if (SET === 'p0') await api('POST', '/talks/talk-demo/sources', {
  source_id: 'script',
  name: 'Script',
  format: 'text',
  units: [
    { ref: 'para 1', kind: 'paragraph', text: 'We help speakers keep their place when a question changes the order.', readable: true },
    { ref: 'para 6', kind: 'paragraph', text: 'Today we have 30 paying customers this month.', readable: true },
  ],
})

const shots: Array<{ file: string; route: string; what: string }> = []
let code = 1
const harness = await startHarness({
  logDir: WORK,
  audioDir: `${WORK}audio`,
  say,
  gwPort: GW_PORT,
  simPort: 9900,
  appParams: { service: `http://localhost:${PORT}`, phone_token: svc.ownerToken, talk: 'talk-demo', wearer: 'p-abhi' },
})

const shot = async (route: string, what: string, wait: number) => {
  await fetch(`${harness.gwHttp}/dev?cmd=${encodeURIComponent(`route:${route}`)}`, { method: 'POST' })
  await sleep(wait)
  const file = `${String(shots.length + 1).padStart(2, '0')}-${route.replace(/\?.*$/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').replace(/src-[0-9a-f]+/, 'source') || 'talks'}.png`
  writeFileSync(`${OUT}${file}`, new Uint8Array(await (await fetch(`${harness.simUrl}/api/screenshot/webview`)).arrayBuffer()))
  shots.push({ file, route, what })
  say(`shot ${file}`)
}
const sourcesNow = async () => (await api('GET', '/talks/talk-demo/sources')) as unknown as Array<{ source_id: string; name: string; revision: number; units: number; unreadable: number }>

if (SET === 'p78') {
  try {
    const { pdfToUnits, pasteToUnits } = await import('../src/phone/extract')
    const { createInvite, joinWithInvite } = await import('../../notes-service/src/pairing.ts')
    const fixtures = fileURLToPath(new URL('../public/fixtures/', import.meta.url))
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never
    const { readFileSync } = await import('node:fs')
    await api('POST', '/talks/talk-demo/sources', { name: 'Sample pitch deck', format: 'pdf', units: await pdfToUnits(new Uint8Array(readFileSync(`${fixtures}pitch-deck.pdf`)), lib) })
    await api('POST', '/talks/talk-demo/sources', { name: 'Sample script', format: 'text', units: pasteToUnits(readFileSync(`${fixtures}script.txt`, 'utf8')) })
    const ADHVIK = { id: 501, first_name: 'Adhvik' }
    joinWithInvite(svc.store, createInvite(svc.store, { talk_id: 'talk-demo', recipient_presenter_id: 'p-abhi' }).token, { id: ADHVIK.id, chat_id: ADHVIK.id, first_name: 'Adhvik' })
    await shot('#/talk/talk-demo/before-start', 'Before the first Start of a talk: what is recorded, where it goes, and that a transcript is made', 1500)
    const gwStatus = async () => ((await (await fetch(`${harness.gwHttp}/status`)).json()) as { sessions: Array<{ session_id: string; ended: boolean }> }).sessions
    const before = new Set((await gwStatus()).map(x => x.session_id))
    await fetch(`${harness.gwHttp}/dev?cmd=start`, { method: 'POST' }) // the same start() the phone's Start calls
    let sid = ''
    for (let i = 0; i < 50 && !sid; i++) (await sleep(100), (sid = (await gwStatus()).find(x => !before.has(x.session_id))?.session_id ?? ''))
    if (!sid) throw new Error('no session started')
    for (let i = 0; i < 50 && svc.health().apps === 0; i++) await sleep(100)
    await fetch(`${harness.gwHttp}/play?scenario=11`, { method: 'POST' })
    await sleep(4000)
    tg.text(ADHVIK, 'Mention the pilot')
    await shot('#/live', 'Live: clock, mic, assistant link, Telegram notes, and what the lens shows right now', 9000)
    await sleep(20000)
    await shot('#/live', 'Later in the talk (the scenario’s pauses, cues and the teammate note)', 1500)
    await sleep(8000)
    await fetch(`${harness.gwHttp}/dev?cmd=end`, { method: 'POST' }) // the same end() the phone's End calls
    for (let i = 0; i < 100 && !svc.store.getReview(sid); i++) await sleep(100)
    await shot(`#/review/${sid}`, 'Review: overview items with their moment (01:14-style links), pacing, questions, missed points', 2000)
    const review = svc.store.getReview(sid)?.body as { transcript: Array<{ start_ms: number }>; gaps: unknown[] } | undefined
    await shot(`#/review/${sid}?at=${review?.transcript.at(-1)?.start_ms ?? 0}`, 'A moment link opens the transcript there; teammates’ notes and Copy / Share / Delete follow', 2000)
    await shot('#/live', 'After End: Live lists past talks, each linking to its review', 1500)
    const notesN = svc.store.listNotes(sid).length
    const browser = [
      ['browser-1-before-start.jpg', 'First Start of a talk opens the notice; “Start now” starts'],
      ['browser-2-live-mic-lost.jpg', 'Live with the mic disconnected (a plain browser has no glasses mic): the problem, Reconnect mic, and the gap promise'],
      ['browser-3-review.jpg', 'Review after End (two taps on End)'],
      ['browser-4-review-bottom.jpg', 'Transcript, teammates’ notes, Copy, Delete'],
      ['browser-5-delete-confirm.jpg', 'Delete asks once more and says what goes'],
      ['browser-6-after-delete.jpg', 'Deleted: back to Live, nothing listed'],
    ]
    writeFileSync(
      `${OUT}README.md`,
      [
        `# P7–P8: before Start, live, End and the review (${new Date().toISOString()})`,
        '',
        'In Even’s simulator WebView (`npm run phone-shots -- p78`), with the Mac mic live: the demo scenario plays (AI cues',
        'simulated), a teammate sends a Telegram note (fake Telegram) during the talk, End, and the review the stand-in',
        'assistant sends (labelled simulated). The phone’s Start and End call the same functions as the dev commands used here.',
        '',
        '| Screen | What it shows |',
        '|---|---|',
        ...shots.map(x => `| [${x.route.replace(/s-[a-z0-9-]+/, '<session>').replace(/\?at=\d+/, '?at=…')}](${x.file}) | ${x.what} |`),
        '',
        'Taps done by hand in a 375 px browser against `npm run phone-sandbox`:',
        '',
        '| Screenshot | What it shows |',
        '|---|---|',
        ...browser.map(([f, w]) => `| [${f}](${f}) | ${w} |`),
        '',
        'Checked by this run:',
        `- the glasses got their Telegram relay token from the phone service at Start (no notes_token in the URL): ${notesN} teammate note(s) recorded for the session`,
        `- the review reached the service and is linked to the session: ${review ? `${review.transcript.length} transcript lines, ${review.gaps.length} gap(s)` : 'MISSING'}`,
        '',
      ].join('\n'),
    )
    code = review && notesN > 0 ? 0 : 1
    say(`${shots.length} screens → evidence/p78/README.md`)
  } catch (err) {
    say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    await harness.stop()
    await svc.stop()
    await tg.stop()
    rmSync(dbDir, { recursive: true, force: true })
  }
  process.exit(code)
}

if (SET === 'p45') {
  try {
    const { pdfToUnits, pasteToUnits } = await import('../src/phone/extract')
    const fixtures = fileURLToPath(new URL('../public/fixtures/', import.meta.url))
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never
    const { readFileSync } = await import('node:fs')
    await api('POST', '/talks/talk-demo/sources', { name: 'Sample pitch deck', format: 'pdf', units: await pdfToUnits(new Uint8Array(readFileSync(`${fixtures}pitch-deck.pdf`)), lib) })
    await api('POST', '/talks/talk-demo/sources', { name: 'Sample script', format: 'text', units: pasteToUnits(readFileSync(`${fixtures}script.txt`, 'utf8')) })
    type View = { pending: boolean; unresolved: number; conflicts: Array<{ conflict_id: string; version: number }>; corrections: Array<{ status: string }>; prep: { sections: Array<{ points: Array<{ point_id: string; summary: string }> }> } | null }
    const view = async () => (await api('GET', '/talks/talk-demo/prep')) as unknown as View
    const waitFor = async (ok: (v: View) => boolean) => {
      for (let i = 0; i < 100; i++) {
        const v = await view()
        if (ok(v)) return v
        await sleep(100)
      }
      throw new Error('the assistant (simulated) did not answer')
    }
    await waitFor(v => !v.pending && v.conflicts.length === 1)
    await shot('#/talk/talk-demo/outline', 'Quick start: one Start; 1 unresolved fact won’t be used for live prompts. Each point shows its source', 1500)
    await shot('#/talk/talk-demo/conflicts', '13 (slide 3) vs 30 (script para 6), with both excerpts and four ways to decide', 1500)
    const k = (await view()).conflicts[0]
    const first = await api('POST', '/talks/talk-demo/corrections', { conflict_id: k.conflict_id, resolution: 'use_option', option_index: 1, version: 0 })
    await waitFor(v => v.corrections.some(c => c.status === 'in_use'))
    await shot('#/talk/talk-demo/conflicts', 'Decided on the phone: using 30, “In use” once the assistant applied it', 1500)
    const stale = await fetch(`http://127.0.0.1:${PORT}/talks/talk-demo/corrections`, {
      method: 'POST',
      headers: { authorization: `Bearer ${svc.ownerToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ conflict_id: k.conflict_id, resolution: 'use_option', option_index: 0, version: 0 }),
    })
    const point = (await view()).prep!.sections.flatMap(x => x.points).find(x => /schools in the pilot/.test(x.summary))!
    await api('POST', '/talks/talk-demo/corrections', { point_id: point.point_id, resolution: 'custom_value', value: 'Four schools in the pilot.', version: 0 })
    await waitFor(v => v.corrections.length === 2 && v.corrections.every(c => c.status === 'in_use'))
    await shot('#/talk/talk-demo/outline', 'After the decisions: nothing unresolved; the outline uses 30 and the fixed wording', 1500)
    const outline = (await view()).prep!.sections.flatMap(x => x.points).map(x => x.summary)
    const browser = [
      ['browser-1-readback-conflict.jpg', 'Read-back before saving: “Use 30 for “paying customers this month” in this talk?”'],
      ['browser-2-sent.jpg', 'Saved and sent: “waiting for the assistant to use it”'],
      ['browser-3-in-use.jpg', 'In use'],
      ['browser-4-stale-refused.jpg', 'A choice made on an out-of-date screen is refused; the latest (31) is shown and kept'],
      ['browser-5-readback-point.jpg', 'Fixing a point: read-back of the new wording'],
      ['browser-6-point-in-use.jpg', 'The fixed point is “In use”; its source still shows the original slide text'],
      ['browser-7-live.jpg', 'Start from the outline → Live, with End'],
    ]
    writeFileSync(
      `${OUT}README.md`,
      [
        `# P4–P5: What the AI knows, and fixing conflicting facts (${new Date().toISOString()})`,
        '',
        'In Even’s simulator WebView (`npm run phone-shots -- p45`): the sample deck and script, the simulated assistant’s',
        'outline and the 13 vs 30 conflict, decided through the same API the screens call.',
        '',
        '| Screen | What it shows |',
        '|---|---|',
        ...shots.map(x => `| [${x.route}](${x.file}) | ${x.what} |`),
        '',
        'The taps themselves (read-backs, the refused stale choice, Start) were done by hand in a 375 px browser against',
        'a sandbox service (`npm run phone-sandbox`), since the simulator can’t tap the phone screen:',
        '',
        '| Screenshot | What it shows |',
        '|---|---|',
        ...browser.map(([f, w]) => `| [${f}](${f}) | ${w} |`),
        '',
        'Checked by this run:',
        `- the decision went Saved → Sent → **In use** (${(first as Record<string, string>).status} at once, in use after the assistant’s next result)`,
        `- a decision made against version 0 after version 1 existed was refused: HTTP ${stale.status}`,
        `- the outline now reads: ${outline.filter(x => /paying customers this month|schools in the pilot/.test(x)).map(x => `“${x}”`).join(', ')}`,
        '',
      ].join('\n'),
    )
    code = stale.status === 409 ? 0 : 1
    say(`${shots.length} screens → evidence/p45/README.md`)
  } catch (err) {
    say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    await harness.stop()
    await svc.stop()
    await tg.stop()
    rmSync(dbDir, { recursive: true, force: true })
  }
  process.exit(code)
}

if (SET === 'p2') {
  try {
    await shot('#/talk/talk-demo/material', 'No material yet: add a PDF, paste text, or a note; “What can I add?” lists the formats', 1500)
    await shot('#/talk/talk-demo/add/sample-deck', 'The sample PDF read by pdf.js inside the simulator’s WebView, then saved', 8000)
    const deck = (await sourcesNow()).find(s => s.name === 'Sample pitch deck')
    if (!deck) throw new Error('the sample deck was not saved')
    await shot(`#/talk/talk-demo/source/${deck.source_id}?at=slide%205`, 'Slide 5 is a picture (“image only · can’t read”); slide 6 is “empty”', 1500)
    await shot('#/talk/talk-demo/add/sample-script', 'The sample script, pasted text: paragraphs, and “Notes:” kept as the speaker’s notes', 3000)
    await shot('#/talk/talk-demo/paste', 'Paste text: name, text, a live count', 1500)
    await shot(`#/talk/talk-demo/add/sample-deck/${deck.source_id}`, 'Replacing the deck makes version 2 of the same source', 8000)
    await shot('#/talk/talk-demo/material', 'Both sources: format, parts, version, what can’t be read, a preview', 1500)
    for (let i = 0; i < 100 && ((await api('GET', '/talks/talk-demo/prep'))!.pending || !(await api('GET', '/talks/talk-demo/prep'))!.conflicts.length); i++) await sleep(100)
    await shot('#/talk/talk-demo/conflicts', 'From this material, the (simulated) assistant finds 13 on slide 3 vs 30 in the script', 1500)
    const list = await sourcesNow()
    const prep = (await api('GET', '/talks/talk-demo/prep'))!
    writeFileSync(
      `${OUT}README.md`,
      [
        `# P2: paste text and PDF upload, in Even’s simulator (${new Date().toISOString()})`,
        '',
        'Material added **through the app**, inside the official simulator’s WebView (`/api/screenshot/webview`): the sample PDF',
        '(`public/fixtures/pitch-deck.pdf`, synthetic) is read on the device by pdf.js and only its text goes to the service.',
        'The simulator can’t drive a file picker, so the app’s own “sample deck” link feeds the same reader the picker does.',
        '`npm run phone-shots -- p2` in `glasses-app/`.',
        '',
        '| Screen | What it shows |',
        '|---|---|',
        ...shots.map(s => `| [${s.route.replace(/src-[0-9a-f]+/, '<source>')}](${s.file}) | ${s.what} |`),
        '',
        'What the service stored:',
        ...list.map(s => `- **${s.name}**: version ${s.revision}, ${s.units} parts, ${s.unreadable} unreadable`),
        `- Assistant (simulated): ${prep.prep ? `${prep.prep.sections.length} sections` : 'no result'}, ${prep.conflicts.length} conflict(s): ${prep.conflicts.map((c: { subject: string; options: Array<{ value: string; source: { ref: string } }> }) => `${c.subject} (${c.options.map(o => `${o.value} · ${o.source.ref}`).join(' vs ')})`).join('; ')}`,
        '',
        'Typing into the paste box, renaming, and the two-tap Remove were checked by hand in a 375 px browser.',
        '',
      ].join('\n'),
    )
    code = list.length === 2 && list.find(s => s.name === 'Sample pitch deck')?.revision === 2 && prep.conflicts.length === 1 ? 0 : 1
    say(`${shots.length} screens → evidence/p2/README.md`)
  } catch (err) {
    say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    await harness.stop()
    await svc.stop()
    await tg.stop()
    rmSync(dbDir, { recursive: true, force: true })
  }
  process.exit(code)
}

try {
  for (let i = 0; i < 100 && (await api('GET', '/talks/talk-demo/prep'))!.pending; i++) await sleep(100)
  const routes: Array<[string, string, number]> = [
    ['#/', 'Talk list (the glasses’ talk is marked)', 1500],
    ['#/talk/talk-demo/material', 'Material: two sources, one unreadable slide, previews', 1500],
    ['#/talk/talk-demo/outline', 'What the AI knows: sections from the simulated assistant', 1500],
    ['#/talk/talk-demo/conflicts', 'Conflicts: 13 (slide 3) vs 30 (script ¶6)', 1500],
    ['#/talk/talk-demo/team', 'Team: who wears the glasses, no time limit', 1500],
    ['#/probe', 'Phone check, run inside the simulator’s WebView', 5000],
  ]
  for (const [route, what, wait] of routes) await shot(route, what, wait)
  const probe = (await api('GET', '/probe')) as { env: Record<string, string>; checks: Array<{ name: string; result: string; detail: string }> } | null
  writeFileSync(`${OUT}probe-simulator.json`, JSON.stringify(probe, null, 2))
  writeFileSync(
    `${OUT}README.md`,
    [
      `# P0: the phone shell in Even’s simulator (${new Date().toISOString()})`,
      '',
      'The phone screens are the same page as the glasses app. These are screenshots of the simulator’s own WebView',
      '(`/api/screenshot/webview`), with a notes-service on a fake Telegram, and the fake gateway standing in for',
      'Adhvik’s prep (every result it sends is marked simulated, and the screens say so). `npm run phone-shots` in `glasses-app/`.',
      '',
      '| Screen | What it shows |',
      '|---|---|',
      ...shots.map(s => `| [${s.route}](${s.file}) | ${s.what} |`),
      '',
      '## WebView probe, inside the simulator',
      probe ? `${probe.env.user_agent} · origin ${probe.env.origin} · ${probe.env.viewport}` : 'No report arrived.',
      '',
      '| Check | Result | Detail |',
      '|---|---|---|',
      ...(probe?.checks ?? []).map(c => `| ${c.name} | ${c.result} | ${c.detail} |`),
      '',
      'Not checked here: whether the Even app on a real phone opens a file picker. The simulator is a desktop WebView, so',
      'run the phone check on a real phone (setup: `npm run phone-setup` in notes-service, then Phone check) before',
      'relying on PDF upload inside the Even app. Pasted text works everywhere.',
      '',
    ].join('\n'),
  )
  code = probe && shots.length === routes.length ? 0 : 1
  say(`${shots.length} screens → evidence/p0/README.md`)
} catch (err) {
  say(`ERROR ${err instanceof Error ? err.message : String(err)}`)
} finally {
  await harness.stop()
  await svc.stop()
  await tg.stop()
  rmSync(dbDir, { recursive: true, force: true })
}
process.exit(code)
