// Streams a real recording through the live pipeline, paced like a microphone,
// with a real transcriber (Deepgram). Measures how far transcripts trail the audio.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import type { AdhvikToAbhi, SessionReview, SessionStart } from '../contract'
import { CONTRACT_VERSION, SAMPLE_RATE, decodeAudioFrame, encodeAudioFrame, msToSamples } from '../contract'
import { LiveSession, type SemanticMatcher } from '../live/session'
import type { Transcriber } from '../live/transcriber'
import { TalkStore, type PrepMessage } from '../prep/talk-store'
import { describe } from './run'

export interface Wav {
  sampleRate: number
  channels: number
  /** Mono s16le at 16 kHz, converted if needed. */
  pcm16k: Int16Array
  seconds: number
}

/** Any audio file → a 16 kHz mono 16-bit WAV path. Non-WAV files (QuickTime .m4a, .mp3, .aiff…)
 *  are converted with macOS's built-in afconvert. */
export function toWav(path: string): string {
  if (!existsSync(path)) throw new Error(`${path} not found`)
  if (extname(path).toLowerCase() === '.wav') return path
  const out = join(mkdtempSync(join(tmpdir(), 'listen-')), `${basename(path, extname(path))}.wav`)
  try {
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', path, out], { stdio: 'pipe' })
  } catch (err) {
    throw new Error(`could not convert ${path} to WAV (afconvert is macOS-only): ${String(err).slice(0, 200)}`)
  }
  return out
}

/** Reads PCM WAV (8/16-bit, any rate, mono or stereo) and converts it to 16 kHz mono. */
export function readWav(path: string): Wav {
  const buf = readFileSync(path)
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${path} is not a WAV file`)
  let offset = 12
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null
  let data: Buffer | null = null
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4)
    const size = buf.readUInt32LE(offset + 4)
    const body = buf.subarray(offset + 8, offset + 8 + size)
    if (id === 'fmt ') fmt = { format: body.readUInt16LE(0), channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) }
    if (id === 'data') data = body
    offset += 8 + size + (size % 2)
  }
  if (!fmt || !data) throw new Error(`${path}: missing fmt or data chunk`)
  if (fmt.format !== 1 && fmt.format !== 0xfffe) throw new Error(`${path}: only PCM WAV is supported (format ${fmt.format})`)
  if (fmt.bits !== 16 && fmt.bits !== 8) throw new Error(`${path}: ${fmt.bits}-bit audio is not supported`)
  const bytes = fmt.bits / 8
  const frames = Math.floor(data.length / (bytes * fmt.channels))
  const mono = new Float64Array(frames)
  for (let i = 0; i < frames; i++) {
    let sum = 0
    for (let c = 0; c < fmt.channels; c++) {
      const at = (i * fmt.channels + c) * bytes
      sum += fmt.bits === 16 ? data.readInt16LE(at) : (data.readUInt8(at) - 128) * 256
    }
    mono[i] = sum / fmt.channels
  }
  // Linear resampling to 16 kHz (speech-grade; the glasses already deliver 16 kHz).
  const outLen = Math.floor((frames * SAMPLE_RATE) / fmt.rate)
  const pcm16k = new Int16Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const src = (i * fmt.rate) / SAMPLE_RATE
    const a = Math.floor(src)
    const b = Math.min(frames - 1, a + 1)
    const v = mono[a] + (mono[b] - mono[a]) * (src - a)
    pcm16k[i] = Math.max(-32768, Math.min(32767, Math.round(v)))
  }
  return { sampleRate: fmt.rate, channels: fmt.channels, pcm16k, seconds: outLen / SAMPLE_RATE }
}

export interface WavRunResult {
  out: Array<{ t_ms: number; wall_ms: number; msg: AdhvikToAbhi }>
  review: SessionReview
  /** Wall-clock delay from the end of the words to the final transcript arriving. */
  finalLagMs: number[]
  /** Delay from the start of the words to the first partial for that utterance. */
  firstPartialMs: number[]
  session: LiveSession
}

export async function runWav(opts: {
  wavPath: string
  talkPath: string
  transcriber: Transcriber
  semantic?: SemanticMatcher | null
  /** 1 = real time (needed for faithful timing). */
  speed?: number
  /** Silence appended so the last words can finalize and a final pause can fire. */
  tailMs?: number
  print?: (line: string) => void
}): Promise<WavRunResult> {
  const print = opts.print ?? (() => {})
  const wav = readWav(opts.wavPath)
  const store = new TalkStore('wav')
  for (const m of (JSON.parse(readFileSync(opts.talkPath, 'utf8')) as { messages: PrepMessage[] }).messages) store.apply(m)
  const start: SessionStart = {
    v: CONTRACT_VERSION,
    type: 'session_start',
    msg_id: 'wav-start',
    talk_id: store.prepared.talk_id,
    session_id: `wav-${Date.now().toString(36)}`,
    started_wall: new Date().toISOString(),
    audio: { encoding: 's16le', sample_rate: 16000, channels: 1 },
    mic_source: 'glasses',
  }
  const out: WavRunResult['out'] = []
  const finalLagMs: number[] = []
  const firstPartialMs: number[] = []
  const seenPartial = new Set<string>()
  let wallStart = 0
  let session!: LiveSession
  session = new LiveSession({
    start,
    store,
    transcriber: opts.transcriber,
    semantic: opts.semantic ?? null,
    log: l => (l.includes('[service]') || l.includes('[semantic]') ? print(`         ${l}`) : undefined),
    send: msg => {
      const wall = Date.now() - wallStart
      out.push({ t_ms: Math.round(session?.audioMs ?? 0), wall_ms: wall, msg })
      if (msg.type === 'transcript_update') {
        if (msg.final) finalLagMs.push(wall - msg.end_ms)
        else if (!seenPartial.has(msg.utterance_id)) {
          seenPartial.add(msg.utterance_id)
          firstPartialMs.push(wall - msg.start_ms)
        }
        if (!msg.final) return // keep the timeline readable
      }
      print(describe(wall, msg))
    },
  })
  wallStart = Date.now()
  await session.start()

  const speed = opts.speed ?? 1
  const frameSamples = msToSamples(100)
  const tail = new Int16Array(msToSamples(opts.tailMs ?? 2500))
  const all = new Int16Array(wav.pcm16k.length + tail.length)
  all.set(wav.pcm16k)
  wallStart = Date.now() // the audio clock starts with the first frame
  for (let i = 0, seq = 0; i < all.length; i += frameSamples, seq++) {
    const slice = all.subarray(i, Math.min(all.length, i + frameSamples))
    const pcm = new Uint8Array(slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength))
    const t = (i / SAMPLE_RATE) * 1000
    const due = wallStart + t / speed
    const wait = due - Date.now()
    if (wait > 0) await new Promise(r => setTimeout(r, wait))
    session.handleAudio(decodeAudioFrame(encodeAudioFrame({ source: 'glasses', speakerRole: 'unknown', direction: null, segmentId: 0, seq, sampleOffset: i, capturedMs: t }, pcm)))
  }
  const review = await session.end()
  return { out, review, finalLagMs, firstPartialMs, session }
}

export function summarize(ms: number[]): string {
  if (!ms.length) return 'n/a'
  const s = [...ms].sort((a, b) => a - b)
  const median = s[Math.floor(s.length / 2)]
  return `median ${Math.round(median)} ms, max ${Math.round(s[s.length - 1])} ms (n=${s.length})`
}
