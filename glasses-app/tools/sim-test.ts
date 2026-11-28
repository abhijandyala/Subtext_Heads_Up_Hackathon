// G18: one command, unattended, produces evidence a judge can inspect.
//   npm run sim-test
// 1. Uses the Vite dev server on :5173 (starts one if none is running).
// 2. Starts its own fake gateway (:8797) and its own Even simulator
//    (automation :9899), so it never collides with a dev setup (speech service :8787, fake gateway :8786, simulator :9898).
// 3. Waits until the app's lens page exists and the app is connected
//    (input sent earlier is dropped by the simulator).
// 4. Runs the gesture audit (G13), every cue/gesture/network scenario
//    (G12, G14, G17) and the lifecycle check (G16), with a glasses
//    screenshot after every step and the session log per scenario.
// 5. Section 2 (T11): stops that harness, then runs the Telegram notes check
//    (notes-e2e: real notes-service, fake Telegram, its own simulator on
//    :9900) into evidence/sim-test/telegram-notes/.
// 6. P9: the phone screens driven by taps in the simulator's WebView (phone-stage: its own
//    notes-service, gateway :8799 and simulator :9902) into evidence/sim-test/phone/.
// 7. Writes evidence/sim-test/README.md and exits non-zero on any failure.
import { spawn, execSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startHarness, ROOT, type Harness } from './harness'

const EVIDENCE = fileURLToPath(new URL('../../evidence/sim-test/', import.meta.url))
const REPO = fileURLToPath(new URL('../../', import.meta.url))
const say = (line: string) => console.log(`[sim-test] ${line}`)

rmSync(EVIDENCE, { recursive: true, force: true }) // this tool's own output from the last run
mkdirSync(EVIDENCE, { recursive: true })
const started = new Date()
/** Runs one check tool against this harness's gateway and simulator. */
function runTool(name: string, script: string, out: string, args: string[] = []): Promise<{ code: number; summary: string }> {
  mkdirSync(out, { recursive: true })
  return new Promise(resolve => {
    const child = spawn('npx', ['tsx', script, ...args], {
      cwd: ROOT,
      env: { ...process.env, ...(harness ? { GATEWAY_HTTP: harness.gwHttp, SIM_URL: harness.simUrl } : {}), EVIDENCE_DIR: out },
    })
    let text = ''
    const take = (d: Buffer) => {
      text += d
      process.stdout.write(d)
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    child.on('close', code => {
      writeFileSync(`${out}/output.txt`, text)
      const summary = text.trim().split('\n').filter(l => /pass|checks/.test(l)).at(-1) ?? '(no summary line)'
      say(`${name}: exit ${code}`)
      resolve({ code: code ?? 1, summary: summary.replace(/^\[[a-z0-9-]+\]\s*/, '').replace(/ (·|→) .*$/, '') })
    })
  })
}

let exitCode = 1
const results: Array<{ name: string; folder: string; code: number; summary: string }> = []
let harness: Harness | null = null
try {
  harness = await startHarness({ logDir: EVIDENCE, audioDir: `${EVIDENCE}audio`, say })
  // 4. checks
  for (const [name, script, folder, args] of [
    ['Gestures (G13)', 'tools/fake-gateway/check-gestures.ts', 'gestures', []],
    ['Scenarios (G12, G14, G17)', 'tools/fake-gateway/check-scenarios.ts', 'scenarios', []],
    ['Lifecycle (G16)', 'tools/fake-gateway/check-lifecycle.ts', 'lifecycle', []],
  ] as const) {
    say(`▶ ${name}`)
    const r = await runTool(name, script, `${EVIDENCE}${folder}`, [...args])
    results.push({ name, folder, ...r })
  }
} catch (err) {
  say(`ERROR ${(err as Error).message}`)
  results.push({ name: 'Harness', folder: '', code: 1, summary: (err as Error).message })
} finally {
  await harness?.stop()
  harness = null
}
// 5. Section 2: the Telegram notes route. It brings its own notes-service,
// fake Telegram, gateway and simulator (different ports), so it runs after.
{
  const name = 'Telegram notes (section 2, T5–T11)'
  say(`▶ ${name}`)
  const r = await runTool(name, 'tools/notes-e2e.ts', `${EVIDENCE}telegram-notes`)
  results.push({ name, folder: 'telegram-notes', ...r })
}
// 6. Section 3 (P9): the phone screens, by taps in the simulator's WebView.
{
  const name = 'Phone screens (section 3, P9)'
  say(`▶ ${name}`)
  const r = await runTool(name, 'tools/phone-stage.ts', `${EVIDENCE}phone`)
  results.push({ name, folder: 'phone', ...r })
}
exitCode = results.length > 0 && results.every(r => r.code === 0) ? 0 : 1

// 6. summary for judges
const commit = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim()
  } catch {
    return 'unknown'
  }
})()
const installed = (name: string) => {
  try {
    return (JSON.parse(readFileSync(`${ROOT}node_modules/${name}/package.json`, 'utf8')) as { version: string }).version
  } catch {
    return '?'
  }
}
writeFileSync(
  `${EVIDENCE}README.md`,
  [
    '# Simulator evidence (`npm run sim-test`)',
    '',
    `Run ${started.toISOString()} · commit \`${commit}\` · Even Hub SDK ${installed('@evenrealities/even_hub_sdk')} · simulator ${installed('@evenrealities/evenhub-simulator')} · ${((Date.now() - started.getTime()) / 1000).toFixed(0)} s, unattended.`,
    '',
    "The real app runs in Even's official simulator. A fake gateway stands in for the AI service and plays",
    'scripted messages; every message it sends is marked simulated, and the lens shows `SIM`. Gestures are',
    "real simulator input (`/api/input`). Lens text is checked through the app's own report of what it",
    'wrote, and every step has a screenshot of the glasses.',
    '',
    '| Check | Result | Evidence |',
    '|---|---|---|',
    ...results.map(r => `| ${r.name} | ${r.code === 0 ? 'PASS' : '**FAIL**'}: ${r.summary} | ${r.folder ? `[${r.folder}/](${r.folder}/)` : ''} |`),
    '',
    '`phone/README.md` is section 3: the phone screens driven by taps in the simulator’s WebView (talks, the sample deck read',
    'by pdf.js in the WebView, the outline, a conflict decided with Use and Confirm, the team, Start, Live, End twice, the review),',
    'each step checked against what the screen says, with a WebView screenshot.',
    '',
    '`telegram-notes/report.md` is section 2: a scripted teammate on the fake Telegram pairs through the invite link, and',
    'their notes reach the lens through the real notes-service (shown at a pause with and without an AI cue, tap and recall,',
    'an edit, Withdraw, note_spoken, expiry at End), with a redelivered update and a 429 storm that send nothing twice.',
    '',
    'Inside `scenarios/`, each scenario folder has `NN-tTTTTT-<step>.png` after every step and `log.txt`',
    '(messages sent, gestures, what the lens showed, expectations). `scenarios/report.md` has the',
    'expectation table. `gateway.log` and `simulator.log` hold the raw logs. Each session\'s WAV is',
    'written to `audio/` locally but not committed: in the simulator it is the Mac microphone.',
    '',
    '**Not covered here** (simulator limits; see `docs/sdk-notes.md`):',
    '- real G2 hardware: font, brightness, BLE timing, a click before a double tap',
    '- the exit dialog and real foreground/system-exit events',
    '- ring input',
    '',
  ].join('\n'),
)
// The evidence is meant to be published: no absolute paths from this machine.
function scrub(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) scrub(path)
    else if (/\.(md|txt|log)$/.test(entry.name)) {
      const text = readFileSync(path, 'utf8')
      const clean = text.replaceAll(REPO, '').replaceAll(REPO.replace(/\/$/, ''), '.').replaceAll(homedir(), '~')
      if (clean !== text) writeFileSync(path, clean)
    }
  }
}
scrub(EVIDENCE)
say(`${exitCode === 0 ? 'ALL PASS' : 'FAILED'} · evidence/sim-test/README.md`)
process.exit(exitCode)
