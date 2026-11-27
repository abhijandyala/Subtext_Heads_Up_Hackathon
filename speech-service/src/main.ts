// npm start -- [--port 8787] [--talk fixtures/demo-talk.json]
// Env: DEEPGRAM_API_KEY (speech-to-text), ANTHROPIC_API_KEY (Claude), CLAUDE=off, SEMANTIC=off, CLAUDE_MODEL.
import { startServer } from './server'

const args = process.argv.slice(2)
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined)
const preload = args.flatMap((a, i) => (a === '--talk' ? [args[i + 1]] : []))

const server = await startServer({ port: Number(opt('port') ?? process.env.PORT ?? 8787), preload })
const stop = async () => {
  await server.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
