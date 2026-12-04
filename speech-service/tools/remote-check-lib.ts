// Pure helpers for tools/remote-check.ts (tested in tests/remote-check.test.ts).
import { encodeAudioFrame, SAMPLE_RATE } from '../src/contract'

/** https://x or wss://x or a bare host → the WebSocket and health URLs. Local hosts stay unencrypted. */
export function endpoints(raw: string): { ws: string; health: string } {
  const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : `${/^(localhost|127\.0\.0\.1)(:|$)/.test(raw) ? 'http' : 'https'}://${raw}`
  const u = new URL(withScheme)
  const secure = u.protocol === 'https:' || u.protocol === 'wss:'
  const host = u.host
  return { ws: `${secure ? 'wss' : 'ws'}://${host}/session`, health: `${secure ? 'https' : 'http'}://${host}/health` }
}

/** 16 kHz mono PCM split into `frameMs` frames, each with the contract's 32-byte header. */
export function* audioFrames(pcm16k: Int16Array, frameMs = 100): Generator<{ startMs: number; endMs: number; bytes: Uint8Array }> {
  const per = (SAMPLE_RATE / 1000) * frameMs
  for (let seq = 0, at = 0; at < pcm16k.length; seq++, at += per) {
    const chunk = pcm16k.subarray(at, Math.min(pcm16k.length, at + per))
    const pcm = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
    const startMs = (at / SAMPLE_RATE) * 1000
    const endMs = ((at + chunk.length) / SAMPLE_RATE) * 1000
    yield { startMs, endMs, bytes: encodeAudioFrame({ source: 'glasses', speakerRole: 'self', direction: null, segmentId: 0, seq, sampleOffset: at, capturedMs: endMs }, pcm) }
  }
}

export interface Timed {
  /** ms since the first audio frame was due (the audio clock, as the service counts it). */
  arrivedMs: number
  msg: { type: string; [k: string]: unknown }
}

/** For each cue shown at a pause: how long after the pause began (1 s of silence, pause_start.at_ms) and
 *  after the silence began (at_ms − 1000) it reached this laptop. The service sends a cue at the moment of
 *  the pause, usually just before its pause_start and without a pause_id, so a cue (cue_show or cue_update)
 *  belongs to the pause named by its pause_id, else to the pause_start that arrives within `windowMs` of it. */
export function cueDelays(log: Timed[], pauseRuleMs = 1000, windowMs = 250) {
  const pauses = log.filter(l => l.msg.type === 'pause_start')
  const out: Array<{ cue: string; pauseAtMs: number; afterPauseMs: number; afterSilenceMs: number }> = []
  const used = new Set<Timed>()
  for (const l of log) {
    if (l.msg.type !== 'cue_show' && l.msg.type !== 'cue_update') continue
    const byId = typeof l.msg.pause_id === 'string' ? pauses.find(p => p.msg.pause_id === l.msg.pause_id) : undefined
    const near = byId ?? pauses.find(p => !used.has(p) && Math.abs(p.arrivedMs - l.arrivedMs) <= windowMs)
    if (!near) continue
    used.add(near)
    const at = Number(near.msg.at_ms)
    const text = `${l.msg.type === 'cue_update' ? '(update) ' : ''}${l.msg.label} · ${l.msg.text}`
    out.push({ cue: text, pauseAtMs: at, afterPauseMs: Math.round(l.arrivedMs - at), afterSilenceMs: Math.round(l.arrivedMs - (at - pauseRuleMs)) })
  }
  return out
}

export function stats(ms: number[]): string {
  if (!ms.length) return 'none'
  const s = [...ms].sort((a, b) => a - b)
  const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
  return `median ${Math.round(med)} ms, min ${s[0]} ms, max ${s[s.length - 1]} ms (n=${s.length})`
}
