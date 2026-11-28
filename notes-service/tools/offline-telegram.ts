// F0/F3: Telegram without a bot token. A local fake Bot API (the same one the tests use) for
// notes-service, plus a scripted teammate you drive from the command line, so a judge can see
// teammate notes reach the lens without creating a Telegram bot.
//   started by `npm run demo:up` (repo root) when notes-service/.env has no TELEGRAM_BOT_TOKEN
//   npm run note -- "Mention the clinic pilot"     (repo root) sends a note as "Adhvik"
// Fake Bot API on :8795. Control on :8794: POST /note {text, talk?} pairs the teammate on first use
// (through the phone API's invite link, then Join, as T2) and sends the note.
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { FakeTelegram } from './fake-telegram/server.ts'
import { Teammate } from './fake-telegram/teammate.ts'

export const OFFLINE_TOKEN = '123456789:offline-demo-token'
const API_PORT = Number(process.env.OFFLINE_TG_PORT ?? 8795)
const CONTROL_PORT = Number(process.env.OFFLINE_TG_CONTROL_PORT ?? 8794)
const NOTES = process.env.NOTES_URL ?? 'http://127.0.0.1:8790'
const DB = process.env.NOTES_DB ?? 'data/offline.db'
const MATE = { id: 501, first_name: 'Adhvik' }

const tg = await new FakeTelegram(OFFLINE_TOKEN).start(API_PORT)
const mate = new Teammate(tg, MATE)
let pairedTalk: string | null = null

/** The owner token lives in notes-service's database (read-only here). */
function ownerToken(): string {
  const db = new DatabaseSync(DB, { readOnly: true })
  try {
    return (db.prepare("SELECT value FROM kv WHERE key = 'owner_token'").get() as { value: string } | undefined)?.value ?? ''
  } finally {
    db.close()
  }
}
const phone = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`${NOTES}${path}`, { method, headers: { authorization: `Bearer ${ownerToken()}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const json = (await res.json().catch(() => null)) as Record<string, any> | null
  if (!res.ok) throw new Error(`${method} ${path}: ${json?.error ?? res.status}`)
  return json!
}
const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 5000) => {
  const t0 = Date.now()
  while (!(await ok())) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, 100))
  }
}

async function pair(talk: string) {
  const t = await phone('GET', `/talks/${encodeURIComponent(talk)}`)
  const recipient = t.wearer_presenter_id ?? t.presenters?.[0]?.presenter_id
  const invite = await phone('POST', `/talks/${encodeURIComponent(talk)}/invites`, { recipient })
  mate.open(invite.token)
  await until('the invite card', () => mate.inbox().some(m => tg.buttons(MATE.id, m.message_id).some(b => b.startsWith('join:'))))
  mate.join()
  await until('pairing', async () => ((await phone('GET', `/talks/${encodeURIComponent(talk)}/teammates`)) as unknown as Array<{ user: number; status: string }>).some(x => x.user === MATE.id && x.status === 'active'))
  pairedTalk = talk
}

createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', async () => {
    const reply = (status: number, json: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
    try {
      if (req.method !== 'POST' || req.url !== '/note') return reply(404, { error: 'POST /note {text, talk?}' })
      const { text, talk = 'talk-demo' } = JSON.parse(body || '{}') as { text?: string; talk?: string }
      if (!text?.trim()) return reply(400, { error: 'text is required' })
      if (pairedTalk !== talk) await pair(talk)
      const sent = mate.say(text.trim())
      // The bot answers with a status card (T6); show the teammate what Telegram would show them.
      await new Promise(r => setTimeout(r, 600))
      const card = [...tg.sent].reverse().find(m => m.chat_id === MATE.id)
      reply(200, { ok: true, from: MATE.first_name, note_id: sent.note_id, bot_reply: card ? tg.textOf(MATE.id, card.message_id) : null })
    } catch (err) {
      reply(500, { error: err instanceof Error ? err.message : String(err) })
    }
  })
}).listen(CONTROL_PORT, '127.0.0.1')

console.log(`[offline-telegram] fake Bot API on http://127.0.0.1:${API_PORT} · teammate control on http://127.0.0.1:${CONTROL_PORT}/note`)
process.on('SIGINT', () => void tg.stop().then(() => process.exit(0)))
process.on('SIGTERM', () => void tg.stop().then(() => process.exit(0)))
