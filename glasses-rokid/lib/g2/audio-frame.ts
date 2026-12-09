// GENERATED from glasses-app/src/contract/audio-frame.ts by glasses-rokid/tools/g2-copy.mjs. Don't edit: change the
// original, then run `npm run sync-g2`. lib/g2-sync.test.ts checks the copy still matches.
// Binary audio frame, Abhi → Adhvik, sent on the session WebSocket after
// `session_start`. DRAFT v0, pending Adhvik's review.
//
// Layout (little-endian), 32-byte header followed by PCM s16le 16 kHz mono:
//   off  size  field
//   0    u8    version            (= 0)
//   1    u8    frame_type         (= 1 audio)
//   2    u8    source             0 glasses · 1 phone
//   3    u8    speaker_role       0 unknown · 1 self · 2 other   (Even app's hint)
//   4    i16   direction          glasses direction tag, -1 = none
//   6    u16   reserved           (= 0)
//   8    u32   segment_id         increments after every gap / mic restart
//   12   u32   seq                increments by 1 per frame for the whole session
//   16   u32   sample_offset      samples since session start (16 per ms)
//   20   u32   pcm_bytes          length of the PCM payload
//   24   f64   captured_ms        ms since session start when the app received it
//   32   ...   PCM
//
// Timeline rule: inside a segment, sample_offset advances by exactly the number
// of samples sent. A new segment (after a gap) starts at the offset matching
// the elapsed time since session start, so gaps show up as jumps in the offset.

export const AUDIO_HEADER_BYTES = 32
export const AUDIO_FRAME_VERSION = 0
export const AUDIO_FRAME_TYPE = 1
export const SAMPLE_RATE = 16000
export const BYTES_PER_SAMPLE = 2

export type AudioSource = 'glasses' | 'phone'
export type AudioSpeakerRole = 'unknown' | 'self' | 'other'

export interface AudioFrameHeader {
  source: AudioSource
  speakerRole: AudioSpeakerRole
  /** null when the host gives no direction tag */
  direction: number | null
  segmentId: number
  seq: number
  sampleOffset: number
  capturedMs: number
}

export interface DecodedAudioFrame extends AudioFrameHeader {
  pcm: Uint8Array
}

const SOURCES: AudioSource[] = ['glasses', 'phone']
const ROLES: AudioSpeakerRole[] = ['unknown', 'self', 'other']

export function encodeAudioFrame(h: AudioFrameHeader, pcm: Uint8Array): Uint8Array {
  if (pcm.length % BYTES_PER_SAMPLE !== 0) throw new Error('PCM length must be whole 16-bit samples')
  const out = new Uint8Array(AUDIO_HEADER_BYTES + pcm.length)
  const view = new DataView(out.buffer)
  view.setUint8(0, AUDIO_FRAME_VERSION)
  view.setUint8(1, AUDIO_FRAME_TYPE)
  view.setUint8(2, SOURCES.indexOf(h.source))
  view.setUint8(3, Math.max(0, ROLES.indexOf(h.speakerRole)))
  view.setInt16(4, h.direction ?? -1, true)
  view.setUint16(6, 0, true)
  view.setUint32(8, h.segmentId, true)
  view.setUint32(12, h.seq, true)
  view.setUint32(16, h.sampleOffset, true)
  view.setUint32(20, pcm.length, true)
  view.setFloat64(24, h.capturedMs, true)
  out.set(pcm, AUDIO_HEADER_BYTES)
  return out
}

export function decodeAudioFrame(data: Uint8Array): DecodedAudioFrame {
  if (data.length < AUDIO_HEADER_BYTES) throw new Error('audio frame shorter than header')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const version = view.getUint8(0)
  const frameType = view.getUint8(1)
  if (version !== AUDIO_FRAME_VERSION) throw new Error(`unsupported audio frame version ${version}`)
  if (frameType !== AUDIO_FRAME_TYPE) throw new Error(`unexpected frame type ${frameType}`)
  const pcmBytes = view.getUint32(20, true)
  if (data.length !== AUDIO_HEADER_BYTES + pcmBytes) throw new Error('audio frame length mismatch')
  const direction = view.getInt16(4, true)
  return {
    source: SOURCES[view.getUint8(2)] ?? 'glasses',
    speakerRole: ROLES[view.getUint8(3)] ?? 'unknown',
    direction: direction === -1 ? null : direction,
    segmentId: view.getUint32(8, true),
    seq: view.getUint32(12, true),
    sampleOffset: view.getUint32(16, true),
    capturedMs: view.getFloat64(24, true),
    pcm: data.subarray(AUDIO_HEADER_BYTES),
  }
}

export const samplesIn = (pcm: Uint8Array) => pcm.length / BYTES_PER_SAMPLE
export const samplesToMs = (samples: number) => (samples * 1000) / SAMPLE_RATE
export const msToSamples = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000)
