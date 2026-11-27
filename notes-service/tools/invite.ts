// Dev stand-in for the phone's "Invite teammate" (T10):
//   npm run invite -- [--talk talk-demo] [--to abhi] [--name Adhvik] [--minutes 15]
// Prints a single-use invite link and a QR code a teammate can scan from the
// laptop screen. --to takes a presenter's id or name in that talk. With
// --title, a missing talk is created (dev only; section 3 creates talks).
// Safe to run while the service is up (SQLite WAL); the service must have run once.
import { parseArgs } from 'node:util'
import QRCode from 'qrcode'
import { loadConfig, loadEnvFile } from '../src/config.ts'
import { createInvite, INVITE_TTL_MS, inviteLink } from '../src/pairing.ts'
import { Store } from '../src/store.ts'

const { values: a } = parseArgs({
  options: {
    talk: { type: 'string', default: 'talk-demo' },
    to: { type: 'string', default: 'abhi' },
    name: { type: 'string' },
    title: { type: 'string' },
    minutes: { type: 'string', default: String(INVITE_TTL_MS / 60_000) },
    'no-qr': { type: 'boolean', default: false },
  },
})
loadEnvFile(process.env.NOTES_ENV_FILE ?? '.env')
const config = loadConfig()
const store = new Store(config.dbPath)
try {
  const bot = store.getKv('bot_username')
  if (!bot) throw new Error(`no bot recorded in ${config.dbPath}: run \`npm run dev\` once first`)
  if (!store.getTalk(a.talk)) {
    if (!a.title) throw new Error(`talk ${a.talk} doesn't exist (pass --title to create it)`)
    store.upsertTalk(a.talk, a.title)
  }
  const talk = store.getTalk(a.talk)!
  const want = a.to.toLowerCase()
  let presenter = store.listPresenters(talk.talk_id).find(p => p.presenter_id.toLowerCase() === want || p.name.toLowerCase() === want)
  if (!presenter && a.title) presenter = store.upsertPresenter({ presenter_id: `${talk.talk_id}:${want.replace(/[^a-z0-9]+/g, '-')}`, talk_id: talk.talk_id, name: a.to, wears_glasses: true })
  if (!presenter) throw new Error(`no presenter "${a.to}" in ${talk.talk_id} (have: ${store.listPresenters(talk.talk_id).map(p => `${p.name} [${p.presenter_id}]`).join(', ')})`)
  const invite = createInvite(store, { talk_id: talk.talk_id, recipient_presenter_id: presenter.presenter_id, display_name: a.name ?? null, ttlMs: Number(a.minutes) * 60_000 })
  const link = inviteLink(bot, invite.token)
  console.log(`Invite for “${talk.title}” → notes go to ${presenter.name}${a.name ? `, shown as “${a.name}”` : ''}`)
  console.log(`Single use, expires ${new Date(invite.expires_at).toLocaleTimeString()}:\n\n  ${link}\n`)
  if (!a['no-qr']) console.log(await QRCode.toString(link, { type: 'terminal', small: true }))
  console.log(`No Telegram app on this computer? In Telegram Web, send the bot:  /start ${invite.token}`)
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
} finally {
  store.close()
}
