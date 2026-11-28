// Real-audio plumbing that needs no network: WAV reading and Deepgram's timestamp mapping.
import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readWav } from '../src/replay/wav'
import { DeepgramTranscriber, type TranscriptEvent } from '../src/live/transcriber'

function wav(rate: number, channels: number, samples: number[][]): string {
  const frames = samples[0].length
  const data = Buffer.alloc(frames * channels * 2)
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) data.writeInt16LE(samples[c][i], (i * channels + c) * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8)
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22)
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * channels * 2, 28); head.writeUInt16LE(channels * 2, 32); head.writeUInt16LE(16, 34)
  head.write('data', 36); head.writeUInt32LE(data.length, 40)
  const path = join(mkdtempSync(join(tmpdir(), 'wav-')), 'a.wav')
  writeFileSync(path, Buffer.concat([head, data]))
  return path
}

describe('readWav', () => {
  it('passes 16 kHz mono through unchanged', () => {
    const w = readWav(wav(16000, 1, [[0, 100, -100, 32767]]))
    expect([...w.pcm16k]).toEqual([0, 100, -100, 32767])
  })
  it('downmixes stereo and resamples 48 kHz to 16 kHz', () => {
    const left = Array.from({ length: 4800 }, () => 1000)
    const right = Array.from({ length: 4800 }, () => 3000)
    const w = readWav(wav(48000, 2, [left, right]))
    expect(w.pcm16k.length).toBe(1600) // 100 ms
    expect(w.pcm16k.every(v => v === 2000)).toBe(true)
    expect(w.seconds).toBeCloseTo(0.1)
  })
})

describe('Deepgram timestamps map back to the session clock across a gap', () => {
  it('words after a mic gap land at their real session time', () => {
    const dg = new DeepgramTranscriber('test-key')
    const events: TranscriptEvent[] = []
    dg.onEvent = e => events.push(e)
    const second = new Uint8Array(32000) // 1 s of 16 kHz s16le
    dg.push(second, 0) // stream 0–1 s = session 0–1 s
    dg.gap(1000)
    dg.push(second, 5000) // stream 1–2 s = session 5–6 s (4 s of audio never arrived)
    const receive = (msg: unknown) => (dg as unknown as { receive(raw: string): void }).receive(JSON.stringify(msg))
    const words = (w: Array<[string, number, number]>) => w.map(([word, start, end]) => ({ word, start, end }))
    receive({ type: 'Results', start: 0, duration: 1, is_final: true, speech_final: true, channel: { alternatives: [{ transcript: 'before the gap', words: words([['before', 0.2, 0.4], ['gap', 0.6, 0.9]]) }] } })
    receive({ type: 'Results', start: 1, duration: 1, is_final: false, speech_final: false, channel: { alternatives: [{ transcript: 'after', words: words([['after', 1.2, 1.5]]) }] } })
    receive({ type: 'Results', start: 1, duration: 1, is_final: true, speech_final: true, channel: { alternatives: [{ transcript: 'after it', words: words([['after', 1.2, 1.5], ['it', 1.6, 1.8]]) }] } })
    expect(events.map(e => [e.utterance_id, e.text, e.final, e.start_ms, e.end_ms])).toEqual([
      ['u-1', 'before the gap', true, 200, 900],
      ['u-2', 'after', false, 5200, 5500],
      ['u-2', 'after it', true, 5200, 5800],
    ])
  })

  it('joins several finals into one utterance until speech ends', () => {
    const dg = new DeepgramTranscriber('test-key')
    const events: TranscriptEvent[] = []
    dg.onEvent = e => events.push(e)
    dg.push(new Uint8Array(96000), 0)
    const receive = (msg: unknown) => (dg as unknown as { receive(raw: string): void }).receive(JSON.stringify(msg))
    receive({ type: 'Results', start: 0, duration: 1, is_final: true, speech_final: false, channel: { alternatives: [{ transcript: 'We signed', words: [{ word: 'we', start: 0.1, end: 0.3 }, { word: 'signed', start: 0.3, end: 0.7 }] }] } })
    receive({ type: 'Results', start: 1, duration: 1, is_final: true, speech_final: false, channel: { alternatives: [{ transcript: 'our first customer in', words: [{ word: 'our', start: 1.0, end: 1.2 }, { word: 'in', start: 1.8, end: 1.9 }] }] } })
    receive({ type: 'UtteranceEnd', last_word_end: 1.9 })
    const final = events.filter(e => e.final)
    expect(final).toHaveLength(1)
    expect(final[0]).toMatchObject({ utterance_id: 'u-1', text: 'We signed our first customer in', start_ms: 100, end_ms: 1900 })
  })
})
