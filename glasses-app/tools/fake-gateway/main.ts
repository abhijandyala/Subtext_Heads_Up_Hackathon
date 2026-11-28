// CLI: npm run gateway -- [--scenario 1] [--speed 1] [--sim http://127.0.0.1:9898] [--port 8786]
// 8786: the real speech service (speech-service/, Adhvik's) owns 8787, the app's default.
import { fileURLToPath } from 'node:url'
import { startGateway } from './server'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const gateway = await startGateway({
  port: Number(arg('port') ?? 8786),
  scenario: arg('scenario'),
  speed: Number(arg('speed') ?? 1),
  simUrl: arg('sim'),
  outDir: fileURLToPath(new URL('./out', import.meta.url)),
})

const stop = async () => {
  await gateway.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
