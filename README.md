# Speaking cues for Even G2

A private memory jog for prepared speakers. After about a second of silence, the G2 glasses show a few
words grounded in the speaker's own material, plus an optional line from a teammate via Telegram.
Built for the DoraHacks Heads Up hackathon (Nov 2026).

## Layout
| Path | What |
|---|---|
| `glasses-app/` | Even Hub web app: lens, gestures, mic capture, gateway client (Abhi). See its README. |
| `notes-service/` | Telegram bot, talks and material, the phone's API, and the prep link (Abhi, sections 2–4). See its README. |
| `speech-service/` | Listening, pause detection, coverage, cues, prep extraction and the review (Adhvik, handed to Abhi Nov 28). See its README. |
| `docs/phase-cards/` | Build plan for each section. |
| `docs/contract.md` | Event contract between the app and the AI/speech service (draft, pending review). |
| `docs/notes-relay.md` | Notes relay between our notes-service and the glasses app (section 2). |
| `docs/sdk-notes.md` | Verified Even Hub SDK and simulator behaviour. |
| `evidence/g21/demo.mp4` | **45 s section demo** of the glasses half in Even's simulator (AI cues simulated, labelled). |
| `evidence/t13/demo.mp4` | **27 s section 2 demo**: a real Telegram message reaches the lens, then tap, double tap, edit and Withdraw, with the real status card beside the lens. |
| `evidence/` | Simulator screenshots that back up each phase. **Start with [`evidence/sim-test/`](evidence/sim-test/README.md)**: one unattended run of every check, with a screenshot after every step. |

The speech service talks to the app through `docs/contract.md`.

## Run everything (real stack)
Four terminals. Each `.env.example` explains its keys; the `.env` files are git-ignored.
```
cd speech-service && npm install && npm start     # ws://localhost:8787: the real assistant
cd notes-service  && npm install && npm run dev   # the bot and the phone API on :8790, prep link to :8787
cd glasses-app    && npm install && npm run dev   # Vite on :5173
cd notes-service  && npm run phone-setup -- --local   # prints the phone's setup link
```
Then open the simulator on `http://localhost:5173/` (`npm run sim:auto` in `glasses-app/`). The phone's
header says **assistant** for the real service and **assistant (simulated)** for the stand-in.
Without AI or Deepgram keys the speech service still runs, with heuristics, and says so.

The fake gateway (`npm run gateway` in `glasses-app/`, port **8786**) is the simulated stand-in used by
the tests and `sim-test`.

## Measured (one MacBook, Even's simulator, no hardware)
From `npm run s6-check` (`glasses-app/`), real speech service (OpenAI and Deepgram), Nov 28.
Details and failure runs: [`evidence/s6/`](evidence/s6/README.md).

| Measure | Median | Slowest |
|---|---|---|
| Last word → pause detected (includes the required 1 s of silence) | 1,250 ms | 1,338 ms |
| Pause → cue on the lens | 2 ms | 3 ms |
| End of a spoken line → its final transcript | 830 ms | 1,342 ms |
| Telegram note sent in a pause → on the lens (real Telegram, T12; see [`evidence/t12/`](evidence/t12/)) | 159 ms | 719 ms |

## Quick start (glasses app)
```
cd glasses-app
npm install
npm run dev
npm run sim:auto
npm run gateway -- --sim http://127.0.0.1:9898   # the stand-in on :8786; open the app with ?gateway=ws://localhost:8786/session
npm test
npm run sim-test   # all simulator checks, unattended → evidence/sim-test/
```
