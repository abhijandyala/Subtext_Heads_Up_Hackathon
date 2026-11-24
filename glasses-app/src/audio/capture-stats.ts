// Measures what the mic really delivers: frame sizes, arrival intervals,
// levels, and whether frames keep coming during silence (G4).
import { SILENCE_DBFS, frameMs, rmsDbfs } from './pcm'

export interface CaptureSnapshot {
  frames: number
  bytes: number
  /** Distinct frame sizes seen, with counts, e.g. { 3200: 412 } */
  sizes: Record<number, number>
  /** Arrival intervals in ms (p50/p95/max) over the recent window. */
  intervalP50: number
  intervalP95: number
  intervalMax: number
  framesPerSecond: number
  /** Audio received per wall second (1.0 = real time). */
  realtimeRatio: number
  levelDbfs: number
  peakDbfs: number
  silentFrames: number
  /** Silent frames in the current run of silence (frames still arriving = mic alive). */
  silentRun: number
  sources: Record<string, number>
  speakerRoles: Record<string, number>
}

const WINDOW = 200 // recent intervals kept (~20 s at 10 frames/s)

export class CaptureStats {
  private frames = 0
  private bytes = 0
  private audioMs = 0
  private sizes: Record<number, number> = {}
  private intervals: number[] = []
  private lastAt: number | null = null
  private firstAt: number | null = null
  private level = -120
  private peak = -120
  private silentFrames = 0
  private silentRun = 0
  private sources: Record<string, number> = {}
  private roles: Record<string, number> = {}

  add(f: { pcm: Uint8Array; receivedAt: number; source?: string; speakerRole?: string }) {
    this.frames += 1
    this.bytes += f.pcm.length
    this.audioMs += frameMs(f.pcm)
    this.sizes[f.pcm.length] = (this.sizes[f.pcm.length] ?? 0) + 1
    if (this.lastAt !== null) {
      this.intervals.push(f.receivedAt - this.lastAt)
      if (this.intervals.length > WINDOW) this.intervals.shift()
    }
    this.firstAt ??= f.receivedAt
    this.lastAt = f.receivedAt

    this.level = rmsDbfs(f.pcm)
    this.peak = Math.max(this.peak, this.level)
    if (this.level < SILENCE_DBFS) {
      this.silentFrames += 1
      this.silentRun += 1
    } else {
      this.silentRun = 0
    }
    if (f.source) this.sources[f.source] = (this.sources[f.source] ?? 0) + 1
    if (f.speakerRole) this.roles[f.speakerRole] = (this.roles[f.speakerRole] ?? 0) + 1
  }

  snapshot(): CaptureSnapshot {
    const sorted = [...this.intervals].sort((a, b) => a - b)
    const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0)
    const spanMs = this.firstAt !== null && this.lastAt !== null ? this.lastAt - this.firstAt : 0
    return {
      frames: this.frames,
      bytes: this.bytes,
      sizes: { ...this.sizes },
      intervalP50: round(pct(0.5)),
      intervalP95: round(pct(0.95)),
      intervalMax: round(sorted.at(-1) ?? 0),
      framesPerSecond: spanMs > 0 ? round(((this.frames - 1) * 1000) / spanMs) : 0,
      realtimeRatio: spanMs > 0 ? round(this.audioMs / (spanMs + frameMsOfLast(this.sizes))) : 0,
      levelDbfs: round(this.level),
      peakDbfs: round(this.peak),
      silentFrames: this.silentFrames,
      silentRun: this.silentRun,
      sources: { ...this.sources },
      speakerRoles: { ...this.roles },
    }
  }

  summary(): string {
    const s = this.snapshot()
    const sizes = Object.entries(s.sizes)
      .map(([b, n]) => `${b}B×${n}`)
      .join(',')
    return `frames=${s.frames} fps=${s.framesPerSecond} sizes=${sizes} interval p50=${s.intervalP50} p95=${s.intervalP95} max=${s.intervalMax}ms realtime=${s.realtimeRatio} level=${s.levelDbfs}dBFS peak=${s.peakDbfs} silent=${s.silentFrames} run=${s.silentRun} roles=${JSON.stringify(s.speakerRoles)}`
  }
}

const round = (n: number) => Math.round(n * 100) / 100

/** Duration of the most common frame size, to cover the last frame's own length. */
function frameMsOfLast(sizes: Record<number, number>): number {
  const common = Object.entries(sizes).sort((a, b) => b[1] - a[1])[0]
  return common ? (Number(common[0]) / 2 / 16000) * 1000 : 0
}
