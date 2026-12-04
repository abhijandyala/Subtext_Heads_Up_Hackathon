// Rokid Step 3, card 08: the remote check's pure parts (URLs, frames, delays).
import { describe, expect, it } from 'vitest'
import { AUDIO_HEADER_BYTES, decodeAudioFrame } from '../src/contract'
import { audioFrames, cueDelays, endpoints, stats } from '../tools/remote-check-lib'

describe('remote-check helpers', () => {
  it('turns a domain or URL into wss/https for Railway and ws/http for local', () => {
    expect(endpoints('speech-service-x.up.railway.app')).toEqual({ ws: 'wss://speech-service-x.up.railway.app/session', health: 'https://speech-service-x.up.railway.app/health' })
    expect(endpoints('https://a.up.railway.app/')).toEqual({ ws: 'wss://a.up.railway.app/session', health: 'https://a.up.railway.app/health' })
    expect(endpoints('localhost:8787')).toEqual({ ws: 'ws://localhost:8787/session', health: 'http://localhost:8787/health' })
    expect(endpoints('ws://127.0.0.1:8787/session')).toEqual({ ws: 'ws://127.0.0.1:8787/session', health: 'http://127.0.0.1:8787/health' })
  })

  it('cuts 16 kHz PCM into 100 ms frames with the contract header, offsets and seq in order', () => {
    const pcm = new Int16Array(16000 * 0.25) // 250 ms
    for (let i = 0; i < pcm.length; i++) pcm[i] = i % 100
    const frames = [...audioFrames(pcm)]
    expect(frames.map(f => [f.startMs, f.endMs])).toEqual([[0, 100], [100, 200], [200, 250]])
    const decoded = frames.map(f => decodeAudioFrame(f.bytes))
    expect(decoded.map(d => [d.seq, d.sampleOffset, d.pcm.length])).toEqual([[0, 0, 3200], [1, 1600, 3200], [2, 3200, 1600]])
    expect(decoded[0].source).toBe('glasses')
    expect(frames[0].bytes.length).toBe(AUDIO_HEADER_BYTES + 3200)
    expect(new Int16Array(decoded[1].pcm.slice().buffer)[0]).toBe(1600 % 100)
  })

  it('measures each cue from its pause and from the start of the silence', () => {
    const log = [
      { arrivedMs: 4050, msg: { type: 'pause_start', pause_id: 'p1', at_ms: 4000 } },
      { arrivedMs: 4120, msg: { type: 'cue_show', pause_id: 'p1', label: 'NEXT · SLIDE 5', text: 'The ask' } },
      { arrivedMs: 5000, msg: { type: 'cue_show', label: 'no pause', text: 'ignored' } },
    ]
    expect(cueDelays(log)).toEqual([{ cue: 'NEXT · SLIDE 5 · The ask', pauseAtMs: 4000, afterPauseMs: 120, afterSilenceMs: 1120 }])
    // As the service sends it: the cue first, no pause_id, then its pause_start in the same instant.
    const live = [
      { arrivedMs: 3201, msg: { type: 'cue_show', label: 'NEXT · SLIDE 1', text: 'Intro' } },
      { arrivedMs: 3202, msg: { type: 'pause_start', pause_id: 'pz-1', at_ms: 3200 } },
      { arrivedMs: 9800, msg: { type: 'pause_start', pause_id: 'pz-2', at_ms: 9800 } },
      { arrivedMs: 52010, msg: { type: 'cue_update', label: 'NEXT · SLIDE 5', text: 'The ask' } },
      { arrivedMs: 52000, msg: { type: 'pause_start', pause_id: 'pz-7', at_ms: 51940 } },
    ]
    expect(cueDelays(live)).toEqual([
      { cue: 'NEXT · SLIDE 1 · Intro', pauseAtMs: 3200, afterPauseMs: 1, afterSilenceMs: 1001 },
      { cue: '(update) NEXT · SLIDE 5 · The ask', pauseAtMs: 51940, afterPauseMs: 70, afterSilenceMs: 1070 },
    ])
    expect(stats([300, 100, 200])).toBe('median 200 ms, min 100 ms, max 300 ms (n=3)')
    expect(stats([])).toBe('none')
  })
})
