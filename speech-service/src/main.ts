// npm start -- [--port 8787] [--talk fixtures/demo-talk.json]
// Env (see .env.example): DEEPGRAM_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY, AI_PROVIDER, SEMANTIC=off,
// SUBTEXT_TOKEN (public deployment: token required, limits on) and the LIMIT_* overrides.
import { startServer } from './server'

const args = process.argv.slice(2)
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined)
const preload = args.flatMap((a, i) => (a === '--talk' ? [args[i + 1]] : []))

// Point IDs and model extractions survive a restart (git-ignored). STATE_DIR=off keeps them in memory.
const stateDir = process.env.STATE_DIR === 'off' ? undefined : (process.env.STATE_DIR ?? '.state')
const server = await startServer({ port: Number(opt('port') ?? process.env.PORT ?? 8787), preload, stateDir })
const stop = async () => {
  await server.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
