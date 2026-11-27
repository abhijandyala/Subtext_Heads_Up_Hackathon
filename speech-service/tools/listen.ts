// npm run listen -- <recording.wav> [--talk fixtures/demo-talk.json] [--semantic]
// Streams a recording in real time through the live pipeline with Deepgram, prints
// the timeline, and reports how far transcripts trail the audio.
import { fileURLToPath } from 'node:url'
import { aiEnabled, describeProvider } from '../src/ai/provider'
import { modelSemanticMatcher } from '../src/live/semantic'
import { DeepgramTranscriber } from '../src/live/transcriber'
import { readWav, runWav, summarize } from '../src/replay/wav'

const args = process.argv.slice(2)
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined)
const wavPath = args.find((a, i) => a.endsWith('.wav') && !args[i - 1]?.startsWith('--'))
if (!wavPath) {
  console.error('usage: npm run listen -- <recording.wav> [--talk fixtures/demo-talk.json] [--semantic]')
  process.exit(1)
}
const key = process.env.DEEPGRAM_API_KEY
if (!key) {
  console.error('DEEPGRAM_API_KEY is not set (add it to speech-service/.env).')
  process.exit(1)
}
const talkPath = opt('talk') ?? fileURLToPath(new URL('../fixtures/demo-talk.json', import.meta.url))
const semantic = args.includes('--semantic') && aiEnabled() ? modelSemanticMatcher(l => console.log(`         ${l}`)) : null
const wav = readWav(wavPath)
console.log(`recording: ${wavPath} (${wav.seconds.toFixed(1)} s, ${wav.sampleRate} Hz, ${wav.channels} ch → 16 kHz mono)`)
console.log(`transcriber: deepgram ${process.env.DEEPGRAM_MODEL ?? 'nova-3'} · live matching: ${semantic ? describeProvider() : 'off'}`)
console.log('streaming in real time…\n')

const result = await runWav({ wavPath, talkPath, transcriber: new DeepgramTranscriber(key, l => console.log(`         ${l}`)), semantic, print: l => console.log(l) })
const finals = result.review.transcript
console.log('\n--- transcript ---')
for (const u of finals) console.log(`${(u.start_ms / 1000).toFixed(1).padStart(5)}–${(u.end_ms / 1000).toFixed(1).padEnd(5)} s  ${u.text}`)
console.log('\n--- latency (wall clock vs audio clock) ---')
console.log(`first partial after words start: ${summarize(result.firstPartialMs)}`)
console.log(`final transcript after words end: ${summarize(result.finalLagMs)}`)
const pauses = result.out.filter(o => o.msg.type === 'pause_start').length
console.log(`pauses detected: ${pauses}`)
process.exit(0)
