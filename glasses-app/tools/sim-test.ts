// G18: one command, unattended, produces evidence a judge can inspect.
//   npm run sim-test
// 1. Uses the Vite dev server on :5173 (starts one if none is running).
// 2. Starts its own fake gateway (:8797) and its own Even simulator
//    (automation :9899), so it never collides with a dev setup on :8787/:9898.
// 3. Waits until the app's lens page exists and the app is connected
//    (input sent earlier is dropped by the simulator).
// 4. Runs the gesture audit (G13), every cue/gesture/network scenario
//    (G12, G14, G17) and the lifecycle check (G16), with a glasses
//    screenshot after every step and the session log per scenario.
// 5. Writes evidence/sim-test/README.md and exits non-zero on any failure.
import { spawn, execSync, type ChildProcess } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startGateway } from './fake-gateway/server'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const EVIDENCE = fileURLToPath(new URL('../../evidence/sim-test/', import.meta.url))
const REPO = fileURLToPath(new URL('../../', import.meta.url))
const VITE = 'http://localhost:5173'
const GW_PORT = 8797
const SIM_PORT = 9899
const SIM = `http://127.0.0.1:${SIM_PORT}`
const APP_URL = `${VITE}/?autostart=0&gateway=ws://localhost:${GW_PORT}/session`
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (line: string) => console.log(`[sim-test] ${line}`)

rmSync(EVIDENCE, { recursive: true, force: true }) // this tool's own output from the last run
mkdirSync(EVIDENCE, { recursive: true })
const started = new Date()
const children: ChildProcess[] = []

async function reachable(url: string) {
  try {
    return (await fetch(url)).ok
  } catch {
    return false
  }
}

async function waitFor(what: string, check: () => Promise<boolean>, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await sleep(300)
  }
  throw new Error(`timed out waiting for ${what}`)
}

function background(cmd: string, args: string[], logFile: string) {
  const child = spawn(cmd, args, { cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout?.on('data', d => appendFileSync(logFile, d))
  child.stderr?.on('data', d => appendFileSync(logFile, d))
  children.push(child)
  return child
}

function cleanup() {
  for (const c of children) {
    try {
      if (c.pid) process.kill(-c.pid, 'SIGTERM') // the whole group: npx + the real binary
    } catch {
      /* already gone */
    }
  }
}
process.on('SIGINT', () => {
  cleanup()
  process.exit(130)
})

/** Runs one check tool against this harness's gateway and simulator. */
function runTool(name: string, script: string, out: string, args: string[] = []): Promise<{ code: number; summary: string }> {
  mkdirSync(out, { recursive: true })
  return new Promise(resolve => {
    const child = spawn('npx', ['tsx', script, ...args], {
      cwd: ROOT,
      env: { ...process.env, GATEWAY_HTTP: `http://localhost:${GW_PORT}`, SIM_URL: SIM, EVIDENCE_DIR: out },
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
      resolve({ code: code ?? 1, summary: summary.replace(/^\[[a-z-]+\]\s*/, '').replace(/ · wrote .*$/, '') })
    })
  })
}

let exitCode = 1
const results: Array<{ name: string; folder: string; code: number; summary: string }> = []
try {
  // 1. app server
  if (!(await reachable(VITE))) {
    say('starting Vite on :5173')
    background('npx', ['vite', '--port', '5173', '--strictPort'], `${EVIDENCE}vite.log`)
    await waitFor('Vite', () => reachable(VITE), 30_000)
  } else say('using the Vite dev server already on :5173')

  // 2. gateway (in process) and simulator
  const gwLog = `${EVIDENCE}gateway.log`
  const gw = await startGateway({ port: GW_PORT, simUrl: SIM, outDir: `${EVIDENCE}audio`, log: l => appendFileSync(gwLog, `${l}\n`) })
  say(`fake gateway on :${GW_PORT}`)
  background('npx', ['evenhub-simulator', APP_URL, '--automation-port', String(SIM_PORT)], `${EVIDENCE}simulator.log`)
  say(`simulator → ${APP_URL}`)

  // 3. ready = the lens page exists and the app is connected
  await waitFor(
    'the app page and its gateway connection',
    async () => {
      try {
        const consoleText = await (await fetch(`${SIM}/api/console`)).text()
        const status = (await (await fetch(`http://localhost:${GW_PORT}/status`)).json()) as { apps: number }
        return consoleText.includes('[app] page created') && status.apps > 0
      } catch {
        return false
      }
    },
    60_000,
  )
  say('app ready')
  await sleep(1000)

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
  await gw.close()
  exitCode = results.every(r => r.code === 0) ? 0 : 1
} catch (err) {
  say(`ERROR ${(err as Error).message}`)
  results.push({ name: 'Harness', folder: '', code: 1, summary: (err as Error).message })
} finally {
  cleanup()
}

// 5. summary for judges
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
