// npm start -- [--port 8787] [--talk fixtures/demo-talk.json]
// Env (see .env.example): DEEPGRAM_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY, AI_PROVIDER, SEMANTIC=off,
// SUBTEXT_TOKEN (public deployment: token required, limits on) and the LIMIT_* overrides.
// PORT (default 8787) and HOST (default: every IPv4 and IPv6 address, which Railway needs) set where it listens.
import { startServer } from './server'

const args = process.argv.slice(2)
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined)
const preload = args.flatMap((a, i) => (a === '--talk' ? [args[i + 1]] : []))

// Point IDs and model extractions survive a restart (git-ignored). STATE_DIR=off keeps them in memory.
// An absolute path (Railway: STATE_DIR=/data, a volume) works the same way.
const stateDir = process.env.STATE_DIR === 'off' ? undefined : (process.env.STATE_DIR ?? '.state')
const host = process.env.HOST?.trim() || undefined
const server = await startServer({ port: Number(opt('port') ?? process.env.PORT ?? 8787), host, preload, stateDir })

/** SIGTERM (Railway stopping or replacing the deployment) or Ctrl+C: close sockets and the port, then exit.
 *  If closing hangs, exit anyway after 5 s so the platform never has to kill it. */
let stopping = false
const stop = async (signal: string) => {
  if (stopping) return
  stopping = true
  console.log(`[server] ${signal}: shutting down`)
  setTimeout(() => process.exit(0), 5000).unref()
  await server.close()
  process.exit(0)
}
process.on('SIGINT', () => void stop('SIGINT'))
process.on('SIGTERM', () => void stop('SIGTERM'))
