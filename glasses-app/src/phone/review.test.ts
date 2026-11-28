import { describe, expect, it } from 'vitest'
import { clock } from './live'
import { transcriptText } from './review'

describe('P8 review text', () => {
  it('puts transcript lines and gaps in time order; a gap stays “audio missing”, never filled', () => {
    const text = transcriptText({
      session_id: 's',
      transcript: [
        { utterance_id: 'u2', start_ms: 65_000, end_ms: 67_000, speaker: 'other', text: 'Does anyone pay?' },
        { utterance_id: 'u1', start_ms: 1_000, end_ms: 3_000, speaker: 'wearer', text: 'We signed our first customer in two days.' },
      ],
      gaps: [{ from_ms: 41_000, to_ms: 47_000, reason: 'network' }],
      review: { strengths: [], pacing: [], answered_questions: [], open_questions: [], missed_points: [] },
    })
    expect(text).toBe(['00:01 You: We signed our first customer in two days.', '00:41–00:47 [audio missing]', '01:05 Someone else: Does anyone pay?'].join('\n'))
  })

  it('formats the clock', () => {
    expect([clock(0), clock(59_999), clock(61_000), clock(-5)]).toEqual(['00:00', '00:59', '01:01', '00:00'])
  })
})
