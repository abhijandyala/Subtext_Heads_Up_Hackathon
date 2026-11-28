#!/usr/bin/env node
// Offline Telegram only (no bot token): send a teammate note, as "Adhvik", to the talk.
//   npm run note -- "Mention the clinic pilot"   [--talk talk-demo]
// With a real bot, teammates message the bot in Telegram instead.
const args = process.argv.slice(2)
const ti = args.indexOf('--talk')
const talk = ti >= 0 ? args.splice(ti, 2)[1] : 'talk-demo'
const text = args.join(' ').trim()
if (!text) {
  console.error('Usage: npm run note -- "Mention the clinic pilot"')
  process.exit(1)
}
try {
  const res = await fetch('http://127.0.0.1:8794/note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, talk }) })
  const out = await res.json()
  if (!res.ok) throw new Error(out.error ?? res.status)
  console.log(`Sent as ${out.from} (${out.note_id}). The bot replied: “${out.bot_reply ?? '—'}”`)
  if (/hasn.t started|has ended/i.test(out.bot_reply ?? '')) console.log('No talk is running: press Start (phone screen or simulator), then send it again.')
  else console.log('It shows on the lens at the next pause.')
} catch (err) {
  console.error(`Couldn't send it: ${err instanceof Error ? err.message : String(err)}`)
  console.error('This works when `npm run demo:up` runs without a Telegram bot token (offline Telegram). With a real bot, send the note in Telegram.')
  process.exit(1)
}
