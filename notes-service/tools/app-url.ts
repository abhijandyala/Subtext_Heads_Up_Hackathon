// Prints the glasses-app URL that connects to this service's notes relay, with
// a fresh per-talk relay token (T9; valid 12 h).
//   npm run app-url -- [--talk talk-demo] [--wearer p-abhi] [--vite http://localhost:5173] [--gateway ws://localhost:8787/session]
// The URL carries the token: use it only in your own simulator or phone.
import { randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { APP_TOKEN_TTL_MS } from '../src/api.ts'
import { loadConfig, loadEnvFile } from '../src/config.ts'
import { Store } from '../src/store.ts'

const { values: a } = parseArgs({
  options: {
    talk: { type: 'string', default: 'talk-demo' },
    wearer: { type: 'string', default: 'p-abhi' },
    vite: { type: 'string', default: 'http://localhost:5173' },
    gateway: { type: 'string' },
  },
})
loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
const config = loadConfig()
const store = new Store(config.dbPath)
try {
  if (!store.getTalk(a.talk)) throw new Error(`talk ${a.talk} doesn't exist: run \`npm run dev\` once (it seeds talk-demo)`)
  const token = randomBytes(24).toString('base64url')
  const expires = store.issueAppToken(token, a.talk, APP_TOKEN_TTL_MS)
  // Section 3: the phone screen in the same page connects to this service too (owner token).
  const owner = config.ownerToken ?? store.getKv('owner_token')
  const params = new URLSearchParams({ notes: `ws://localhost:${config.port}/relay`, notes_token: token, talk: a.talk, wearer: a.wearer })
  if (owner) {
    params.set('service', `http://localhost:${config.port}`)
    params.set('phone_token', owner)
  }
  if (a.gateway) params.set('gateway', a.gateway)
  console.log(`${a.vite}/?${params}`)
  console.error(`(relay token for ${a.talk}, valid until ${new Date(expires).toLocaleTimeString()})`)
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
} finally {
  store.close()
}
