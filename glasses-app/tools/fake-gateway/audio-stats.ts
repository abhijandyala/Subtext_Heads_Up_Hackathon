// Tracks the audio stream of one session and writes it to a WAV file, so we
// can listen to exactly what Adhvik's service would receive (G5 check).
import { writeFileSync } from 'node:fs'
import { SAMPLE_RATE, samplesIn, type DecodedAudioFrame } from '../../src/contract/audio-frame'

export interface AudioIssue {
  kind: 'seq_gap' | 'seq_repeat' | 'offset_jump' | 'offset_overlap'
  atSeq: number
  detail: string
}

export class AudioStats {
  frames = 0
  bytes = 0
  segments = new Set<number>()
  issues: AudioIssue[] = []
  lastFrameAt: number | null = null
  /** Frames whose seq we already had (the app resends ~2 s after a reconnect). Ignored. */
  duplicates = 0
  /** seq numbers skipped on purpose after an app restart (allowJump). */
  seqSkipped = 0
  private jumpAllowed = false
  private lastSeq: number | null = null
  private expectedOffset: number | null = null
  private lastSegment: number | null = null
  /** sample offset → PCM chunk, for gap-aware WAV output */
  private chunks: Array<{ offset: number; pcm: Uint8Array }> = []

  /** After an app restart the app continues seq with a safety margin. */
  allowJump() {
    this.jumpAllowed = true
  }

  add(frame: DecodedAudioFrame, now = Date.now()) {
    this.lastFrameAt = now
    // Contract: receivers ignore audio frames whose seq they already have.
    if (this.lastSeq !== null && frame.seq <= this.lastSeq) {
      this.duplicates += 1
      return
    }
    this.frames += 1
    this.bytes += frame.pcm.length
    this.segments.add(frame.segmentId)

    if (this.lastSeq !== null) {
      if (frame.seq !== this.lastSeq + 1) {
        if (this.jumpAllowed) this.seqSkipped += frame.seq - this.lastSeq - 1
        else this.issues.push({ kind: 'seq_gap', atSeq: frame.seq, detail: `expected ${this.lastSeq + 1}` })
      }
    }
    this.jumpAllowed = false
    // Offset jumps are only legitimate when a new segment starts (after a reported gap).
    if (this.expectedOffset !== null && frame.segmentId === this.lastSegment) {
      if (frame.sampleOffset > this.expectedOffset)
        this.issues.push({ kind: 'offset_jump', atSeq: frame.seq, detail: `+${frame.sampleOffset - this.expectedOffset} samples inside a segment` })
      else if (frame.sampleOffset < this.expectedOffset)
        this.issues.push({ kind: 'offset_overlap', atSeq: frame.seq, detail: `${this.expectedOffset - frame.sampleOffset} samples overlap` })
    }

    this.lastSeq = frame.seq
    this.lastSegment = frame.segmentId
    this.expectedOffset = frame.sampleOffset + samplesIn(frame.pcm)
    this.chunks.push({ offset: frame.sampleOffset, pcm: frame.pcm.slice() })
  }

  /** Total timeline covered, including gaps, in ms. */
  get timelineMs(): number {
    if (this.expectedOffset === null) return 0
    return (this.expectedOffset / SAMPLE_RATE) * 1000
  }

  get audioMs(): number {
    return (this.bytes / 2 / SAMPLE_RATE) * 1000
  }

  /** ms of the timeline before the first frame (mic start-up after Start). */
  get leadInMs(): number {
    const first = this.chunks[0]
    return first ? (first.offset / SAMPLE_RATE) * 1000 : 0
  }

  summary(): string {
    const missingMs = Math.round(this.timelineMs - this.audioMs - this.leadInMs)
    return `frames=${this.frames} audio=${(this.audioMs / 1000).toFixed(1)}s timeline=${(this.timelineMs / 1000).toFixed(1)}s lead-in=${Math.round(this.leadInMs)}ms gaps=${missingMs}ms segments=${this.segments.size} issues=${this.issues.length}${this.duplicates ? ` resent-dupes=${this.duplicates}` : ''}${this.seqSkipped ? ` seq-skipped=${this.seqSkipped}` : ''}`
  }

  /** Mono s16le WAV on the session timeline; gaps are written as silence. */
  toWav(): Uint8Array {
    const totalSamples = this.expectedOffset ?? 0
    const data = new Uint8Array(totalSamples * 2)
    for (const c of this.chunks) data.set(c.pcm.subarray(0, Math.max(0, data.length - c.offset * 2)), c.offset * 2)
    return wav(data)
  }

  writeWav(path: string) {
    writeFileSync(path, this.toWav())
  }
}

export function wav(pcm: Uint8Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length)
  const v = new DataView(out.buffer)
  const ascii = (off: number, s: string) => [...s].forEach((ch, i) => v.setUint8(off + i, ch.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true) // PCM chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true) // byte rate
  v.setUint16(32, 2, true) // block align
  v.setUint16(34, 16, true) // bits
  ascii(36, 'data')
  v.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}
