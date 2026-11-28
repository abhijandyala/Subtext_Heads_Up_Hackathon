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
Needs Node 22 or newer. Even's simulator comes with the glasses app's packages.
```
npm run setup      # npm install in glasses-app, notes-service and speech-service
npm run demo:up    # starts everything below and prints where it all is; Ctrl+C stops it
```
`demo:up` starts four things, reusing any that are already running:

| What | Where |
|---|---|
| the speech service | `:8787` |
| notes-service (the bot and the phone's API) | `:8790` |
| Vite | `:5173` |
| Even's simulator, with the glasses app set up like a phone, on this Mac's microphone | |

It prints a link that opens the phone screens in a browser. Logs go to `.demo-logs/`. Use `--no-sim` to skip the simulator.

**Keys are optional.** Each package's `.env.example` explains its keys; the `.env` files are git-ignored.

| Missing | What you get instead |
|---|---|
| `speech-service/.env` keys | pauses and section cues only, with a note saying so |
| `DEEPGRAM_API_KEY` | no transcript |
| `OPENAI_API_KEY` | exact-word matching only |
| `TELEGRAM_BOT_TOKEN` in `notes-service/.env` | an **offline Telegram**. A pretend teammate sends notes from the command line: `npm run note -- "Mention the clinic pilot"`. Use `--offline` to choose this even with a token. |

A phone on the same Wi-Fi: `cd notes-service && npm run phone-setup` prints a QR.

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

## Privacy: what goes where (checked Nov 28)
**Leaves the laptop:**

| What | To | Why | How long they keep it |
|---|---|---|---|
| Live audio from the glasses mic | **Deepgram** (streaming speech-to-text) | the transcript | Every request sends `mip_opt_out=true`: "retained only for the duration necessary to process the request", and not used for model improvement ([Deepgram](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)). `DEEPGRAM_MIP_OPT_OUT=false` turns that off. |
| Transcript lines; your material's text and the outline | **OpenAI** (default) | following the talk; reading the material | Calls use `store: false`, and API data isn't used for training. OpenAI keeps abuse-monitoring logs for up to 30 days ([OpenAI](https://developers.openai.com/api/docs/guides/your-data)). |
| The same, if `AI_PROVIDER=anthropic` | **Anthropic** | the same | API inputs and outputs are deleted within 30 days, and aren't used for training without permission ([Anthropic](https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention)). |
| Teammates' notes and the bot's replies | **Telegram** | they are Telegram messages | Telegram's own terms. The speaker's conflict cards go there too (section 4). |

**Stays on the laptop:**
- **Audio is never saved,** by the glasses app or either service.
  - During a network drop, the app holds up to 10 s of audio in memory, and sends it on reconnect.
  - Exception, the dev tools only: the fake gateway writes session WAVs to
    `glasses-app/tools/fake-gateway/out/` (git-ignored).
- **notes-service** (`notes-service/data/*.db`, SQLite) keeps:
  - talks, material text (every revision; removing a source stops its use but keeps the text for
    tracing), decisions
  - teammates' notes, with their edits and delivery times
  - each session's review, including the transcript

  **Delete this talk's record** on the phone's Review screen deletes that session's notes, delivery
  times and review. Logs keep IDs and lengths, never note text (T9).
- **speech-service** keeps:
  - a live session in memory, forgotten 10 minutes after End
  - in `speech-service/.state/` (git-ignored), the outline it extracted from your material and the
    point IDs. Delete the folder to clear it.

  It prints what it hears to its own terminal while running.
- **Keys** live only in each service's git-ignored `.env`. `npm run secret-scan` (notes-service) fails
  if a key or bot token appears anywhere git would see.

The phone's before-Start screen says the same, in short, and asks the speaker to tell the people they're
speaking with that a transcript is made.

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
