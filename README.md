# Speaking cues for Even G2

A private memory jog for prepared speakers. After about a second of silence, the G2 glasses show a few
words grounded in the speaker's own material, plus an optional line from a teammate via Telegram.
Built for the DoraHacks Heads Up hackathon (Nov 2026).

## Try it (about 5 minutes)
**You need:**
- **Node 22 or newer.**
- **macOS, Linux or Windows.** Even's simulator installs with the packages; tested on macOS.
- **No accounts or keys, to start.**

```
git clone <this repo> && cd <it>
npm run setup      # installs the three packages
npm run demo:up    # starts everything and opens Even's simulator
```
**Then, in the simulator's phone screen** (or the phone link `demo:up` prints, in a browser):
1. **+ New pitch** → your first name → **Upload your pitch deck** (a PDF from Slides, Keynote or Canva, or a
   PowerPoint), or **Try the sample pitch** (Campus Crate, a made-up demo-day deck). The deck is read and you
   land on **What it learned**.
2. **What it learned:** your points and their numbers, each linked to its slide. **Fix** or **Don't use**
   anything it got wrong, then **Looks right: go to Start**.
3. **Start.** Speak and pause about a second: cues appear on the lens.
4. **End** → **Review**, in the order pitch judges care about: time per section, questions you answered and
   left open, numbers you got wrong, points you missed, then what went well and the transcript.
5. Off the main path, under each pitch's tabs: **Team, timing and teammate notes** (presenters, a time limit,
   Telegram notes; with no bot, `npm run note -- "Mention the pilot"` sends one), and **Facts that disagree**
   when your files give two values for one fact. The older "Speaking cues · pitch" sample still has a
   deliberate conflict (13 vs 30 customers) for trying that screen.

**Keys add the real assistant.** Each package's `.env.example` explains them:
- `speech-service/.env`: `DEEPGRAM_API_KEY` (live transcript) and `OPENAI_API_KEY` (paraphrase
  matching and reading the material).
- `notes-service/.env`: `TELEGRAM_BOT_TOKEN` (a real bot for teammates), and optionally `NOTION_TOKEN`
  plus `NOTION_PARENT_PAGE_ID` for "Save to Notion".

Without them, cues come from pauses and section order. The phone and the lens say so ("Cues limited",
"no keys"). Telegram runs offline.

**Seen working without hardware?** These were recorded in Even's simulator through the real stack:
- [`evidence/s2/`](evidence/s2/README.md): speech → cue → cleared by "two days"
- [`evidence/s3/`](evidence/s3/README.md): the PRD's runs A, B and C
- [`evidence/s4/`](evidence/s4/README.md): Q&A, timing and handoff
- [`evidence/s5/`](evidence/s5/README.md): the review on the phone
- [`evidence/s6/`](evidence/s6/README.md): latency and failure runs

## Known limits
- **No G2 hardware was used.** Everything is in Even's official simulator. Its mic is this computer's,
  and it can't tell who is speaking, so transcript lines say "Not sure who". On the glasses, the
  speaker role labels them.
- **Numbers are from one MacBook** (see Measured, below), not a phone over Wi-Fi or a noisy room.
- **The phone screens** are the same web app the Even app shows. Here they're tried in the simulator
  and a desktop browser, not on a phone.
- **Telegram:**
  - A real bot needs your own token.
  - Offline mode simulates one teammate.
  - The speaker's conflict cards (section 4) were tested on the fake Telegram only.
- **Recognition is real Deepgram output,** so it can mishear: "two introductions" became "to
  introductions" in one run. The review then says the figure wasn't said.
- **The packaged app** (`npm run pack` in `glasses-app/` → `out.ehpk`, about 620 KB) allows only
  `localhost` addresses in `app.json`. On a real phone, the laptop's Wi-Fi address has to be added to
  that list before packing.
- **Not tried on real accounts:** "Save to Notion" (needs your integration) and Telegram group chats.
  Both are tested against fakes of the real APIs.
- **Everything in this repo was written during the hackathon** (first commit Nov 24, 2026). Nothing
  predates Nov 23.

## Layout
| Path | What |
|---|---|
| `glasses-app/` | Even Hub web app: lens, gestures, mic capture, gateway client (Abhi). See its README. |
| `notes-service/` | Telegram bot, talks and material, the phone's API, and the prep link (Abhi, sections 2–4). See its README. |
| `scripts/` | `npm run setup`, `demo:up` and `note` (F0). |
| `speech-service/` | Listening, pause detection, coverage, cues, prep extraction and the review (Adhvik, handed to Abhi Nov 28). See its README. |
| `docs/phase-cards/` | Build plan for each section. |
| `docs/contract.md` | Event contract between the glasses app and the speech service. |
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

Options:
- `--fresh` starts on a new, empty database with just the default talk, which is good for recording. The old database is kept, and running without `--fresh` goes back to it. Telegram links start over.
- `--blank` is like `--fresh` but with no talks at all: the app as someone opening it for the first time (a welcome, then **Create your first talk**).
- Add `?dev=1` to the phone link to show the developer controls; they're hidden by default.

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
| Live audio from the glasses mic, and a spoken correction's few seconds (P13) | **Deepgram** (speech-to-text) | the transcript; the value you said | Every request sends `mip_opt_out=true`: "retained only for the duration necessary to process the request", and not used for model improvement ([Deepgram](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)). `DEEPGRAM_MIP_OPT_OUT=false` turns that off. |
| Transcript lines; your material's text and the outline | **OpenAI** (default) | following the talk; reading the material | Calls use `store: false`, and API data isn't used for training. OpenAI keeps abuse-monitoring logs for up to 30 days ([OpenAI](https://developers.openai.com/api/docs/guides/your-data)). |
| The same, if `AI_PROVIDER=anthropic` | **Anthropic** | the same | API inputs and outputs are deleted within 30 days, and aren't used for training without permission ([Anthropic](https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention)). |
| The debrief, or the decided facts, **only when you press "Save to Notion"** (P12) | **Notion** (your workspace, under the page you shared with your integration) | keeping it with your work | As long as you keep the page: it's yours, in your workspace. |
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
