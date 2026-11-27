// Dev stand-in for the phone (T10 replaces it with the phone's API and a QR):
//   npm run invite -- --to Abhi [--title "Pitch · Speaking cues"] [--talk talk-demo] [--name Adhvik] [--minutes 15]
// Creates the talk and presenter if needed, then prints a single-use invite link.
// Safe to run while the service is up (SQLite WAL); the service must have run once.
import { parseArgs } from 'node:util'
import { loadConfig, loadEnvFile } from '../src/config.ts'
import { createInvite, INVITE_TTL_MS, inviteLink } from '../src/pairing.ts'
import { Store } from '../src/store.ts'

const { values: a } = parseArgs({
  options: {
    to: { type: 'string', default: 'Abhi' },
    title: { type: 'string', default: 'Pitch · Speaking cues' },
    talk: { type: 'string', default: 'talk-demo' }, // the glasses app's default talk
    name: { type: 'string' },
    minutes: { type: 'string', default: String(INVITE_TTL_MS / 60_000) },
  },
})
loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
const config = loadConfig()
const store = new Store(config.dbPath)
try {
  const bot = store.getKv('bot_username')
  if (!bot) throw new Error(`no bot recorded in ${config.dbPath}: run \`npm run dev\` once first`)
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'presenter'
  store.upsertTalk(a.talk, a.title)
  const presenterId = `${a.talk}:${slug(a.to)}`
  store.upsertPresenter({ presenter_id: presenterId, talk_id: a.talk, name: a.to, wears_glasses: true })
  const invite = createInvite(store, { talk_id: a.talk, recipient_presenter_id: presenterId, display_name: a.name ?? null, ttlMs: Number(a.minutes) * 60_000 })
  console.log(`Invite for “${a.title}” → notes go to ${a.to}${a.name ? `, shown as “${a.name}”` : ''}`)
  console.log(`Single use, expires ${new Date(invite.expires_at).toLocaleTimeString()}:\n\n  ${inviteLink(bot, invite.token)}\n`)
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
} finally {
  store.close()
}
