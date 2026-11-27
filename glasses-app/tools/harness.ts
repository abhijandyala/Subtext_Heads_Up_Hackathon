// Shared by npm run sim-test (G18) and npm run demo (G21): Vite (reused or
// started), an in-process fake gateway and a dedicated Even simulator on
// their own ports, ready once the app's lens page exists and it is connected.
import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { startGateway, type Gateway } from './fake-gateway/server'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
const VITE = 'http://localhost:5173'
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export interface Harness {
  gw: Gateway
  gwHttp: string
  simUrl: string
  stop(): Promise<void>
}

export async function reachable(url: string) {
  try {
    return (await fetch(url)).ok
  } catch {
    return false
  }
}

export async function waitFor(what: string, check: () => Promise<boolean>, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await sleep(300)
  }
  throw new Error(`timed out waiting for ${what}`)
}

export async function startHarness(opts: {
  logDir: string
  gwPort?: number
  simPort?: number
  /** Where session WAVs go (the simulator mic: keep out of git). */
  audioDir?: string
  say?: (line: string) => void
  /** Extra app URL parameters (e.g. the notes relay for section 2). */
  appParams?: Record<string, string>
}): Promise<Harness> {
  const say = opts.say ?? (() => {})
  const gwPort = opts.gwPort ?? 8797
  const simPort = opts.simPort ?? 9899
  const simUrl = `http://127.0.0.1:${simPort}`
  const children: ChildProcess[] = []
  const background = (cmd: string, args: string[], logFile: string) => {
    const child = spawn(cmd, args, { cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout?.on('data', d => appendFileSync(logFile, d))
    child.stderr?.on('data', d => appendFileSync(logFile, d))
    children.push(child)
  }
  const killAll = () => {
    for (const c of children) {
      try {
        if (c.pid) process.kill(-c.pid, 'SIGTERM') // the whole group: npx + the real binary
      } catch {
        /* already gone */
      }
    }
  }
  process.on('SIGINT', () => {
    killAll()
    process.exit(130)
  })

  try {
    if (!(await reachable(VITE))) {
      say('starting Vite on :5173')
      background('npx', ['vite', '--port', '5173', '--strictPort'], `${opts.logDir}vite.log`)
      await waitFor('Vite', () => reachable(VITE), 30_000)
    } else say('using the Vite dev server already on :5173')

    const gw = await startGateway({ port: gwPort, simUrl, outDir: opts.audioDir, log: l => appendFileSync(`${opts.logDir}gateway.log`, `${l}\n`) })
    say(`fake gateway on :${gwPort}`)
    const extra = new URLSearchParams(opts.appParams ?? {}).toString()
    const appUrl = `${VITE}/?autostart=0&gateway=ws://localhost:${gwPort}/session${extra ? `&${extra}` : ''}`
    background('npx', ['evenhub-simulator', appUrl, '--automation-port', String(simPort)], `${opts.logDir}simulator.log`)
    say(`simulator → ${appUrl}`)

    // Input sent before the lens page exists is dropped, so wait for both.
    await waitFor(
      'the app page and its gateway connection',
      async () => {
        try {
          const consoleText = await (await fetch(`${simUrl}/api/console`)).text()
          const status = (await (await fetch(`http://localhost:${gwPort}/status`)).json()) as { apps: number }
          return consoleText.includes('[app] page created') && status.apps > 0
        } catch {
          return false
        }
      },
      60_000,
    )
    say('app ready')
    await sleep(1000)
    return {
      gw,
      gwHttp: `http://localhost:${gwPort}`,
      simUrl,
      async stop() {
        await gw.close().catch(() => {})
        killAll()
      },
    }
  } catch (err) {
    killAll()
    throw err
  }
}
