# Speech service (Adhvik)

Listening, pause detection, coverage, cue choice and the debrief for **Speaking cues for Even G2**.
It talks to the glasses app only through `docs/contract.md`. Answers to Abhi's contract questions are in `CONTRACT-NOTES.md`.

## Run
```
cd speech-service
npm install
npm test                                         # 33 tests: prep, pause rule, PRD runs A/B/C, end-to-end socket
npm run replay -- fixtures/runs/run-a.json       # prints timestamp, event, cue text and source
npm start -- --talk fixtures/demo-talk.json      # ws://localhost:8787, the URL the glasses app already uses
```
Keys go in `speech-service/.env`. Copy `.env.example`; the file is git-ignored.
- `OPENAI_API_KEY`: extraction and live matching. OpenAI is used whenever this key is set.
- `DEEPGRAM_API_KEY`: live transcription (Deepgram nova-3 streaming).
- `OPENAI_MODEL_PREP` / `OPENAI_MODEL_LIVE`: model overrides (defaults `gpt-5.5` / `gpt-5.4-mini`).
- `AI_PROVIDER=openai|anthropic|off` forces a provider, and `SEMANTIC=off` turns off only the live matching. Claude remains available as an alternative via `ANTHROPIC_API_KEY`.

`npm run check-ai` makes two small real calls, one extraction and one live match. It shows what the model returned and what the code checks rejected.

Without keys the service still runs. Pauses, section cues and the review work from the audio alone, and the app gets `service_status: degraded` with the reason.

## How it works
| Stage | Where | What |
|---|---|---|
| Prep | `src/prep/` | Turns each source unit into points (a lens label plus exact details) with page or slide references. Finds conflicts on the same measure and period (13 vs 30) and applies the speaker's latest correction. A new revision or a removed source retires everything built from the old one. |
| Values | `src/text/normalize.ts` | Number words, units, rates, bounds and negation, all handled in code. "two days" = "48 hours"; a bare "forty-eight" doesn't count; "did not take 48 hours" doesn't count. |
| Pause | `src/live/pause.ts` | Energy VAD on 20 ms slices. A pause is 1000 ms after the last speech frame. 0.8 s breaths don't trigger. A mic gap is a fault, never a pause. |
| Turns and coverage | `src/live/session.ts` | Questions open a turn and the reply opens the next. A question never counts as coverage. "I'll come back to that" defers the question. Coverage applies to the whole team. |
| Cues | `src/live/session.ts` | In priority order: contradiction (deck says…) → answer → finish the thought → missing detail → back to the interrupted section → skipped point → next point. Timing and handoff go on the status line. Each cue is prepared during speech, so no network call sits between the pause and the lens. |
| AI (OpenAI, or Claude) | `src/ai/`, `prep/extract-model.ts`, `live/semantic.ts` | Extracts claims and matches paraphrases using strict structured outputs (OpenAI requests use `store: false`). Code checks every excerpt against the source and every ID against the talk. The model can add coverage but can't invent values. Every call has a deterministic fallback. |
| Review | `src/review/review.ts` | Strengths, pacing, answered and open questions, and missed points, each tied to an utterance and/or a source. Gaps stay marked as gaps. |

## What has and hasn't been verified
- **Verified offline:** everything in `npm test`. That includes runs A, B and C on synthetic audio through the real VAD, and an end-to-end socket session driven by the glasses app's own `GatewayClient`.
- **Not verified yet:**
  - live Deepgram transcription and its latency
  - OpenAI extraction and matching quality on real decks
  - VAD thresholds on the G2 mic or with a noisy room
  - any hardware behaviour

  The `minRms` setting in `EnergyVad` will probably need tuning on the simulator mic.
