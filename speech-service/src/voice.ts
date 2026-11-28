// P13: a spoken correction for a conflict ("use thirty", "the script's number", "don't use it").
// A short clip from the phone is transcribed by Deepgram (pre-recorded, with the same model
// improvement opt-out as live audio), then matched to the conflict's options in code. Nothing is
// saved here: the phone reads the proposal back and the speaker confirms (PRD p.8).
import { extractQuantities, wordsToDigits } from './text/normalize'

export type VoiceProposal =
  | { resolution: 'use_option'; option_index: number }
  | { resolution: 'custom_value'; value: string }
  | { resolution: 'exclude' }

const EXCLUDE = /\b(don'?t|do not|never) use\b|\bneither\b|\bskip (it|this|that)\b|\bleave (it|this|that) out\b|\bexclude\b/i

/** What the speaker means, given the conflict's option values ("13 customers", "30 customers"). */
export function interpretCorrection(transcript: string, options: string[]): VoiceProposal | null {
  const said = transcript.trim()
  if (!said) return null
  if (EXCLUDE.test(said)) return { resolution: 'exclude' }
  const heard = extractQuantities(said)
  const optionValues = options.map(o => extractQuantities(o)[0]?.value ?? null)
  // A number they said that is one of the options (by value; units are the option's).
  for (const q of heard) {
    const i = optionValues.findIndex(v => v !== null && v === q.value)
    if (i >= 0) return { resolution: 'use_option', option_index: i }
  }
  // "the first one", "the second one", "the deck's" / "the script's" are left to the buttons:
  // a spoken value is the point here.
  if (heard.length) {
    // A different value: keep the speaker's own words for it (digits, as the outline shows them).
    const value = wordsToDigits(said)
      .replace(/^(use|it'?s|it is|make it|say|the right (number|value|figure) is|that should be|should be)\s+/i, '')
      .replace(/[.!?]+$/, '')
      .trim()
    return value ? { resolution: 'custom_value', value: value.slice(0, 200) } : null
  }
  return null
}

/** One short clip → text, with Deepgram's pre-recorded API. */
export async function transcribeClip(audio: Uint8Array, mime: string, apiKey: string): Promise<string> {
  const params = new URLSearchParams({ model: process.env.DEEPGRAM_MODEL ?? 'nova-3', smart_format: 'true', punctuate: 'true', ...(process.env.DEEPGRAM_MIP_OPT_OUT === 'false' ? {} : { mip_opt_out: 'true' }) })
  const res = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': mime || 'application/octet-stream' },
    body: audio,
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`deepgram ${res.status}`)
  const json = (await res.json()) as { results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> } }
  return json.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? ''
}
