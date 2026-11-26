// npm run dev   → the dev bot (.env)
// npm run demo  → the demo bot (.env.demo)
import { loadConfig, loadEnvFile } from './config.ts'
import { startService } from './service.ts'

loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
let service: Awaited<ReturnType<typeof startService>>
try {
  service = await startService(loadConfig(), {
    onFatal: () => {
      void service?.stop().finally(() => process.exit(1))
    },
  })
} catch (err) {
  console.error(`[service] ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}

const shutdown = (signal: string) => {
  console.log(`[service] ${signal}: stopping`)
  void service.stop().finally(() => process.exit(0))
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
