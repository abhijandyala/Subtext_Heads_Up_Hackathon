// Prints the glasses-app URL that connects to this service's notes relay.
//   npm run app-url -- [--talk talk-demo] [--wearer talk-demo:abhi] [--vite http://localhost:5173]
// The URL carries the relay token: share it only with your own simulator or
// phone (section 3 hands it over instead).
import { parseArgs } from 'node:util'
import { loadConfig, loadEnvFile } from '../src/config.ts'
import { Store } from '../src/store.ts'

const { values: a } = parseArgs({
  options: {
    talk: { type: 'string', default: 'talk-demo' },
    wearer: { type: 'string' },
    vite: { type: 'string', default: 'http://localhost:5173' },
    gateway: { type: 'string' },
  },
})
loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
const config = loadConfig()
const store = new Store(config.dbPath)
try {
  const token = config.appToken ?? store.getKv('app_token')
  if (!token) throw new Error(`no relay token yet in ${config.dbPath}: run \`npm run dev\` once first`)
  if (!store.getTalk(a.talk)) console.warn(`(talk ${a.talk} doesn't exist yet: \`npm run invite -- --talk ${a.talk}\` creates it)`)
  const params = new URLSearchParams({ notes: `ws://localhost:${config.port}/relay`, notes_token: token, talk: a.talk })
  if (a.wearer) params.set('wearer', a.wearer)
  if (a.gateway) params.set('gateway', a.gateway)
  console.log(`${a.vite}/?${params}`)
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
} finally {
  store.close()
}
