// Rokid Step 3, card 08: check a deployed speech-service from the laptop, without the glasses.
//   SUBTEXT_TOKEN_FILE=~/.subtext-token npm run remote-check -- <domain or URL> [--audio file.wav] [--talk fixtures/subtext-pitch.json]
//   (or SUBTEXT_TOKEN=… in the environment; the token is never printed)
// 1. GET /health (open). 2. A WebSocket with no token and one with a wrong token must be refused (401).
// 3. With the token: send the talk's outline (POST /v0/messages?wait=model), open /session, start a session,
//    stream the recording in real time as 100 ms frames of 16 kHz mono PCM s16le with the contract's 32-byte
//    header, print every message that comes back with its time, End, and wait for the review.
// 4. Report how long after each pause each cue arrived.
// It spends a little Deepgram and OpenAI credit on the deployed service: one short run.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { readWav, toWav } from '../src/replay/wav'
import { audioFrames, cueDelays, endpoints, stats, type Timed } from './remote-check-lib'

const args = process.argv.slice(2)
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined)
const target = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!target) {
  console.error('usage: npm run remote-check -- <domain or URL> [--audio file.wav] [--talk fixture.json]')
  process.exit(2)
}
const tokenFile = process.env.SUBTEXT_TOKEN_FILE?.replace(/^~(?=\/)/, homedir())
const token = (process.env.SUBTEXT_TOKEN ?? (tokenFile ? readFileSync(tokenFile, 'utf8') : '')).trim()
if (!token) {
  console.error('Set SUBTEXT_TOKEN or SUBTEXT_TOKEN_FILE (for example SUBTEXT_TOKEN_FILE=~/.subtext-token).')
  process.exit(2)
}
const audioPath = opt('audio') ?? fileURLToPath(new URL('../../glasses-app/tools/rehearse-run-out/talk.wav', import.meta.url))
const talkPath = opt('talk') ?? fileURLToPath(new URL('../fixtures/subtext-pitch.json', import.meta.url))
const { ws: wsUrl, health } = endpoints(target)
const hide = (s: string) => s.split(token).join('***')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
let failed = 0
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`)
  if (!ok) failed++
}

/** Opens a WebSocket; resolves 'open' (and the socket) or the HTTP status it was refused with. */
function open(headers: Record<string, string>): Promise<{ status: 'open' | number; ws?: WebSocket }> {
  return new Promise(done => {
    let settled = false
    const resolve = (v: { status: 'open' | number; ws?: WebSocket }) => {
      if (!settled) done(v)
      settled = true
    }
    const ws = new WebSocket(wsUrl, { headers })
    ws.once('open', () => resolve({ status: 'open', ws }))
    ws.once('unexpected-response', (_q, res) => {
      resolve({ status: res.statusCode ?? 0 })
      ws.terminate()
    })
    // After a refusal, ws also reports "closed before the connection was established": already answered, so quiet.
    ws.once('error', err => {
      if (!settled) console.log(`      socket error: ${hide(err.message)}`)
      resolve({ status: -1 })
    })
    ws.on('error', () => {})
  })
}

console.log(`target: ${wsUrl}`)

// 1. Health, open without a token.
const h = await fetch(health).then(async r => ({ status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> })).catch(e => ({ status: 0, body: { error: String(e) } as Record<string, unknown> }))
console.log(`      /health ${h.status} ${JSON.stringify(h.body)}`)
check(h.status === 200 && h.body.ok === true, '/health answers without a token')
check(h.body.auth === 'token', '/health says a token is required')
check(h.body.talks === undefined, '/health lists no talk ids')

// 2. Refusals.
const none = await open({})
check(none.status === 401, `a WebSocket with no token is refused (got ${none.status})`)
const wrong = await open({ authorization: 'Bearer not-the-token' })
check(wrong.status === 401, `a WebSocket with a wrong token is refused (got ${wrong.status})`)

// 3. The outline, then a live session.
const fixture = JSON.parse(readFileSync(talkPath, 'utf8')) as { messages: Array<Record<string, unknown>> }
const talkId = String(fixture.messages[0].talk_id)
const t0prep = Date.now()
const prep = await fetch(health.replace(/\/health$/, '/v0/messages?wait=model'), { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(fixture.messages) })
const prepOut = (await prep.json().catch(() => [])) as Array<{ type: string; sections?: Array<{ points: unknown[] }> }>
const result = prepOut.find(m => m.type === 'prep_result')
check(prep.status === 200 && !!result, `outline accepted for ${talkId} (${prep.status}, ${result?.sections?.length ?? 0} sections, ${result?.sections?.reduce((n, s) => n + s.points.length, 0) ?? 0} points, ${Date.now() - t0prep} ms)`)

const wav = readWav(toWav(audioPath))
console.log(`      audio: ${audioPath} (${wav.seconds.toFixed(1)} s, ${wav.sampleRate} Hz → 16 kHz mono)`)
const live = await open({ authorization: `Bearer ${token}` })
check(live.status === 'open', 'a WebSocket with the token opens')
if (!live.ws) process.exit(1)
const ws = live.ws
const log: Timed[] = []
let t0 = 0
const sessionId = `remote-check-${Date.now().toString(36)}`
let n = 0
const send = (m: Record<string, unknown>) => ws.send(JSON.stringify({ v: 0, msg_id: `${sessionId}-${++n}`, ...m }))
ws.on('message', (data, isBinary) => {
  if (isBinary) return
  const msg = JSON.parse(String(data)) as Timed['msg']
  const arrivedMs = t0 ? Date.now() - t0 : 0
  log.push({ arrivedMs, msg })
  const at = `${(arrivedMs / 1000).toFixed(2).padStart(6)} s`
  if (msg.type === 'cue_show' || msg.type === 'cue_update') console.log(`${at}  ${msg.type === 'cue_show' ? 'CUE  ' : 'UPDT '} ${msg.label} · ${msg.text}  (${msg.kind}${msg.pause_id ? `, ${msg.pause_id}` : ''})`)
  else if (msg.type === 'cue_clear') console.log(`${at}  clear ${msg.cue_id} (${msg.reason})`)
  else if (msg.type === 'pause_start') console.log(`${at}  pause ${msg.pause_id} at ${(Number(msg.at_ms) / 1000).toFixed(2)} s`)
  else if (msg.type === 'pause_end') console.log(`${at}  pause end at ${(Number(msg.at_ms) / 1000).toFixed(2)} s`)
  else if (msg.type === 'service_status') console.log(`${at}  service ${msg.state}${msg.reason ? `: ${msg.reason}` : ''}`)
  else if (msg.type === 'prep_result' || msg.type === 'conflicts') return
  else console.log(`${at}  ${msg.type}`)
})
send({ type: 'session_start', talk_id: talkId, session_id: sessionId, started_wall: new Date().toISOString(), audio: { encoding: 's16le', sample_rate: 16000, channels: 1 }, mic_source: 'glasses' })
await sleep(300)

// Real time: each 100 ms frame goes out when its last sample would have been captured, as a microphone does.
t0 = Date.now()
let endMs = 0
for (const f of audioFrames(wav.pcm16k)) {
  const wait = t0 + f.endMs - Date.now()
  if (wait > 0) await sleep(wait)
  ws.send(f.bytes)
  endMs = f.endMs
}
send({ type: 'session_end', session_id: sessionId, ended_wall: new Date().toISOString(), at_ms: Math.round(endMs) })
for (let i = 0; i < 150 && !log.some(l => l.msg.type === 'session_review'); i++) await sleep(100)
ws.close()

// 4. Report.
const cues = log.filter(l => l.msg.type === 'cue_show' || l.msg.type === 'cue_update')
const delays = cueDelays(log)
console.log('\n--- cues answering a pause (arrival on this laptop) ---')
for (const d of delays) console.log(`pause at ${(d.pauseAtMs / 1000).toFixed(2)} s → +${d.afterPauseMs} ms after the pause began (+${d.afterSilenceMs} ms after the silence began)  ${d.cue}`)
console.log(`after the pause began:   ${stats(delays.map(d => d.afterPauseMs))}`)
console.log(`after the silence began: ${stats(delays.map(d => d.afterSilenceMs))}`)
const statuses = log.filter(l => l.msg.type === 'service_status').map(l => `${l.msg.state}${l.msg.reason ? ` (${l.msg.reason})` : ''}`)
console.log(`service status: ${statuses.join(', ') || 'no change reported'}`)
check(cues.length > 0, `cues came back (${cues.length})`)
check(log.some(l => l.msg.type === 'session_review'), 'the session review came back after End')
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed')
process.exit(failed ? 1 : 0)
