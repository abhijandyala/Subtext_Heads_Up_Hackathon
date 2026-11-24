import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeAudioFrame, encodeAudioFrame, AUDIO_HEADER_BYTES, msToSamples, samplesToMs } from './audio-frame'
import type { CueShow, ContractMessage } from './events'
import { validateInbound, validateMessage } from './validate'

interface SampleLine {
  phase: 'prep' | 'live' | 'review'
  from: 'abhi' | 'adhvik'
  t_ms?: number
  note?: string
  msg: unknown
}

const sample: SampleLine[] = readFileSync(join(__dirname, 'samples', 'first-customer-48h.jsonl'), 'utf8')
  .split('\n')
  .filter(line => line.trim() !== '')
  .map(line => JSON.parse(line))

describe('sample exchange: first customer · 48 hours', () => {
  it('every message is valid', () => {
    for (const line of sample) {
      const r = validateMessage(line.msg)
      expect(r.ok ? 'ok' : r.error).toBe('ok')
    }
  })

  it("Adhvik's messages pass the inbound check and Abhi's do not", () => {
    for (const line of sample) {
      expect(validateInbound(line.msg).ok).toBe(line.from === 'adhvik')
    }
  })

  it('msg_ids are unique and live timestamps never go backwards', () => {
    const ids = sample.map(l => (l.msg as ContractMessage).msg_id)
    expect(new Set(ids).size).toBe(ids.length)
    const times = sample.filter(l => l.phase === 'live').map(l => l.t_ms ?? -1)
    expect(times).toEqual([...times].sort((a, b) => a - b))
  })

  it('covers the integration check from both briefs', () => {
    const types = sample.map(l => (l.msg as ContractMessage).type)
    // cue prepared during speech, shown at a pause, cleared after "two days"
    expect(types.indexOf('cue_show')).toBeLessThan(types.indexOf('pause_start'))
    expect(types).toContain('cue_clear')
    // a pause with no AI cue still happens, and the teammate note clears when spoken
    expect(types.filter(t => t === 'pause_start')).toHaveLength(2)
    expect(types).toContain('note_spoken')
  })
})

describe('validator', () => {
  const good: CueShow = {
    v: 0,
    type: 'cue_show',
    msg_id: 'x',
    session_id: 's',
    cue_id: 'c',
    kind: 'finish',
    label: 'DECK · SLIDE 4',
    text: 'First customer · 48 hours',
    sources: [],
    turn_id: 1,
    recipient_presenter_id: 'p',
    priority: 1,
  }

  it('accepts a well-formed cue', () => {
    expect(validateInbound(good).ok).toBe(true)
  })

  it('rejects wrong version, unknown type, missing fields and outbound types', () => {
    const errorOf = (m: unknown) => {
      const r = validateInbound(m)
      return r.ok ? null : r.error
    }
    expect(errorOf({ ...good, v: 1 })).toMatch(/version/)
    expect(errorOf({ ...good, type: 'cue_explode' })).toMatch(/unknown type/)
    expect(errorOf({ ...good, text: undefined })).toMatch(/cue_show.text/)
    expect(errorOf({ ...good, turn_id: '1' })).toMatch(/turn_id: expected number/)
    expect(errorOf({ ...good, msg_id: '' })).toMatch(/msg_id/)
    expect(errorOf({ v: 0, type: 'teammate_note_withdrawn', msg_id: 'y', session_id: 's', note_id: 'n' })).toMatch(
      /not an inbound/,
    )
    expect(errorOf('hello')).toMatch(/not a JSON object/)
  })
})

describe('audio frame codec', () => {
  const pcm = new Uint8Array(3200).map((_, i) => i % 256)

  it('round-trips header and PCM', () => {
    const header = {
      source: 'glasses' as const,
      speakerRole: 'self' as const,
      direction: 7,
      segmentId: 2,
      seq: 41,
      sampleOffset: 65600,
      capturedMs: 4100.25,
    }
    const frame = encodeAudioFrame(header, pcm)
    expect(frame.length).toBe(AUDIO_HEADER_BYTES + 3200)
    const decoded = decodeAudioFrame(frame)
    expect({ ...decoded, pcm: undefined }).toEqual({ ...header, pcm: undefined })
    expect(Array.from(decoded.pcm)).toEqual(Array.from(pcm))
  })

  it('encodes a missing direction as null and phone source', () => {
    const frame = encodeAudioFrame(
      { source: 'phone', speakerRole: 'unknown', direction: null, segmentId: 0, seq: 0, sampleOffset: 0, capturedMs: 0 },
      pcm,
    )
    expect(decodeAudioFrame(frame)).toMatchObject({ source: 'phone', direction: null, speakerRole: 'unknown' })
  })

  it('rejects truncated frames and half samples', () => {
    const frame = encodeAudioFrame(
      { source: 'glasses', speakerRole: 'unknown', direction: null, segmentId: 0, seq: 0, sampleOffset: 0, capturedMs: 0 },
      pcm,
    )
    expect(() => decodeAudioFrame(frame.subarray(0, frame.length - 2))).toThrow(/length mismatch/)
    expect(() => decodeAudioFrame(frame.subarray(0, 10))).toThrow(/shorter than header/)
    expect(() =>
      encodeAudioFrame(
        { source: 'glasses', speakerRole: 'unknown', direction: null, segmentId: 0, seq: 0, sampleOffset: 0, capturedMs: 0 },
        new Uint8Array(3),
      ),
    ).toThrow(/whole 16-bit samples/)
  })

  it('converts between ms and samples at 16 kHz', () => {
    expect(msToSamples(100)).toBe(1600)
    expect(samplesToMs(1600)).toBe(100)
  })
})
