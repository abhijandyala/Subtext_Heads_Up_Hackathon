// P13: a spoken correction for a conflict, interpreted in code and only proposed (the phone reads
// it back; nothing is saved here).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../src/server'
import { interpretCorrection } from '../src/voice'

const OPTIONS = ['13 customers', '30 customers']

describe('P13 interpreting a spoken correction', () => {
  it('a value that is one of the options picks it, in words or digits', () => {
    expect(interpretCorrection('Use thirty.', OPTIONS)).toEqual({ resolution: 'use_option', option_index: 1 })
    expect(interpretCorrection('It’s 13 paying customers', OPTIONS)).toEqual({ resolution: 'use_option', option_index: 0 })
  })
  it('another value is the speaker’s own', () => {
    expect(interpretCorrection('Use thirty one.', OPTIONS)).toEqual({ resolution: 'custom_value', value: '31' })
    expect(interpretCorrection('make it 31 customers', OPTIONS)).toEqual({ resolution: 'custom_value', value: '31 customers' })
  })
  it('“don’t use it” excludes; no value and no exclusion is nothing', () => {
    expect(interpretCorrection("Don't use it.", OPTIONS)).toEqual({ resolution: 'exclude' })
    expect(interpretCorrection('Neither of those', OPTIONS)).toEqual({ resolution: 'exclude' })
    expect(interpretCorrection('um, hang on', OPTIONS)).toBeNull()
    expect(interpretCorrection('', OPTIONS)).toBeNull()
  })
})

describe('POST /v0/voice-correction', () => {
  let server: Awaited<ReturnType<typeof startServer>>
  let heard = ''
  beforeAll(async () => {
    server = await startServer({ port: 0, ai: false, log: () => {}, transcribeClip: async () => heard })
  })
  afterAll(async () => server.close())
  const post = async (body: unknown) => {
    const res = await fetch(`http://localhost:${server.port}/v0/voice-correction`, { method: 'POST', body: JSON.stringify(body) })
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }
  it('returns what was heard and the proposal; refuses a request without audio or options', async () => {
    heard = 'Use thirty.'
    expect(await post({ audio_base64: Buffer.from('x').toString('base64'), mime: 'audio/webm', options: OPTIONS })).toEqual({ status: 200, json: { transcript: 'Use thirty.', proposal: { resolution: 'use_option', option_index: 1 } } })
    expect((await post({ options: OPTIONS })).status).toBe(400)
  })
})
