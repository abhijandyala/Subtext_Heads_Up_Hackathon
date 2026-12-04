# Step 3 plan: the backend on Railway "subtext"

Written December 4, 2026 (Step 3, card 01), from reading `speech-service/`, `notes-service/` and `glasses-app/src/main.ts`. No code was changed and no Railway command was run for this document. Key **names** only: values live in `speech-service/.env` and `notes-service/.env` and are never printed or committed.

**Target:** Railway project **subtext** (`5eeff2c5-139a-45ce-a301-df9eababe595`), environment **production**. **Never** the project "speaknow", which this folder's Railway CLI is still linked to until card 05.

## What runs where

| Piece | Today | After Step 3 | Talks to |
|---|---|---|---|
| **speech-service** | the laptop, `npm start` in `speech-service/` (port 8787) | **a Railway service in subtext**, public `https://…up.railway.app` | Deepgram (live speech-to-text), OpenAI (prep extraction and live matching) |
| **notes-service** | the laptop (`npm run dev`, port 8790) | decision 4: the laptop, or a second Railway service | Telegram (long-polling the bot), speech-service (`/prep` WebSocket and `/v0/voice-correction`) |
| **glasses-app** (phone web app, G2 and Rehearse mode) | the laptop's Vite dev server or a static build | unchanged; pointed at the Railway URLs | speech-service `/session`, notes-service `/relay` |
| **glasses-rokid** (AIUI agent) | Studio's simulator, later the glasses | Step 4 wires it to speech-service | speech-service `/session` over `wss://` through the phone |

### speech-service in detail

- **Start:** `npm start` = `tsx --env-file-if-exists=.env src/main.ts`. Options are `--port` (or the `PORT` env) and `--talk <fixture>` to preload a talk (`src/main.ts`).
- **One HTTP server and one WebSocket server on the same port** (`src/server.ts`).
  - **The WebSocket accepts any path** (`/session` and `/prep` are conventions, not routes: CONTRACT-NOTES.md, question 1).
  - JSON text frames go both ways; binary audio frames come in, each a 32-byte header plus 16 kHz mono PCM s16le (`glasses-app/src/contract/audio-frame.ts`).
  - The inbound message types are `talk_upsert`, `source_upsert`, `source_remove`, `correction_confirmed`, `session_start`, `capture_gap`, `capture_status`, `ui_feedback`, `teammate_note`, `teammate_note_withdrawn`, `teammate_handoff` and `session_end`.
- **HTTP routes:**
  - `GET /health`: `ok`, **the list of loaded talk ids**, the session count, the AI provider and the speech-to-text provider.
  - `GET /v0/talks/:id`: a talk's prepared outline.
  - `POST /v0/messages`: prep messages, which run model extraction.
  - `POST /v0/voice-correction`: transcribes a clip up to 3 MB with Deepgram.
- **State (`.state/`):** with `STATE_DIR` unset it's `.state` in the working directory; with `STATE_DIR=off`, everything stays in memory. It holds two things (`src/prep/talk-store.ts`):
  - `point-ids-<talk>.json`: stable point ids, so cues keep their identity across re-extraction and restarts.
  - `extractions/`: a cache of model extractions, keyed by content, so re-preparing the same deck doesn't spend OpenAI credit again.
  - It holds no audio and no transcripts. An ended session is dropped from memory after 10 minutes.
- **It loads three files from outside its folder at runtime:** `src/contract.ts` re-exports `../../glasses-app/src/contract/events`, `audio-frame` and `validate`. Those use only Node built-ins and each other. **So a Railway deploy must include the repository root (at least `glasses-app/src/contract/`), not just `speech-service/`.** Only `speech-service/`'s dependencies need installing. Card 04 settles the exact build and start commands.

### Environment variables (names only)

**speech-service** (all from `process.env`, loaded from `speech-service/.env` locally, set in Railway's Variables tab in production):

| Name | Required? | What it does |
|---|---|---|
| `PORT` | Railway sets it | Port to listen on (default 8787) |
| `DEEPGRAM_API_KEY` | **yes**, for live cues | Deepgram streaming speech-to-text. Without it the service runs with no transcriber |
| `OPENAI_API_KEY` | **yes**, for AI prep and matching | OpenAI. Without it (or the Anthropic keys) AI is off and heuristics are used |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | optional | Alternative AI provider |
| `AI_PROVIDER` | optional | Force `openai`, `anthropic` or `off` |
| `OPENAI_MODEL`, `OPENAI_MODEL_PREP`, `OPENAI_MODEL_LIVE`, `OPENAI_REASONING`, `CLAUDE_MODEL` | optional | Model overrides |
| `SEMANTIC` | optional | `off` disables live semantic matching (fewer model calls) |
| `DEEPGRAM_MODEL` | optional | Default `nova-3` |
| `DEEPGRAM_MIP_OPT_OUT` | optional | Default opts out of Deepgram's Model Improvement Program |
| `VAD_MIN_RMS`, `VAD_NOISE_RATIO` | optional | Pause-detection tuning |
| `STATE_DIR` | optional | Where `.state` goes; `off` keeps it in memory (decision 3) |
| **`SUBTEXT_TOKEN`** | **new in card 02** | Shared access token (decision 1). Abhi adds it in Railway |

**notes-service** (`src/config.ts`):

| Name | Required? | What it does |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | **yes** | The Telegram bot it long-polls |
| `NOTES_PREP_URL` | yes, to reach speech-service | Default `ws://localhost:8787/prep`; `off` disables it. Also used to derive the HTTP URL for `/v0/voice-correction` |
| `NOTES_PORT` | optional | Default 8790. On Railway this would have to follow `PORT` (card 09) |
| `NOTES_DB` | optional | SQLite file, default `data/bot-<id>.db`. **Needs a volume on Railway** |
| `NOTES_APP_TOKEN`, `NOTES_OWNER_TOKEN` | optional | Its own tokens: the phone app's relay token and the owner API token (`Authorization: Bearer`) |
| `NOTES_HOST`, `NOTES_CORS_ORIGINS`, `NOTES_EXPIRE_MIN`, `NOTES_POLL_TIMEOUT_S`, `NOTES_SEED_DEMO`, `NOTES_ENV_FILE`, `TELEGRAM_API_ROOT` | optional | Host, CORS, note expiry, polling, demo seeding, env file, Telegram API root |
| `NOTION_TOKEN`, `NOTION_PARENT_PAGE_ID`, `NOTION_API_ROOT` | optional | Notion export |

**glasses-app** (Vite build-time `import.meta.env`, or URL parameters):
- `VITE_GATEWAY_URL` (default `ws://localhost:8787/session`; the URL parameter `gateway` can override it).
- `VITE_NOTES_URL` (default `ws://localhost:8790/relay`) and `VITE_NOTES_TOKEN` (or the URL parameter `notes_token`).
- `VITE_TALK_ID` and `VITE_WEARER_ID`.

## What a public URL would expose today (no auth)

If speech-service went on a public Railway URL as it is, anyone who finds the address could:
1. **Spend our Deepgram credit:** open a WebSocket, send `session_start` and stream audio, for as long as they like. Every session opens a Deepgram stream.
2. **Spend our OpenAI credit:** `POST /v0/messages` or `talk_upsert` / `source_upsert` over the socket trigger model extraction on any text they send.
3. **Spend Deepgram on demand:** `POST /v0/voice-correction` transcribes up to 3 MB per request, with no rate limit.
4. **Read our talks:** `GET /health` lists every loaded talk id, and `GET /v0/talks/:id` returns its prepared outline (the student's pitch content). `talk-demo` is preloaded if `--talk` is used.
5. **Join a live session:** a `session_start` with an existing `session_id` re-attaches that session to the new socket ("Reconnect: same session, new socket"). Anyone who learns or guesses a session id could take over its cue stream.
6. **Exhaust the server:** there's no cap on connections or sessions, no idle timeout, and no maximum session length. The `ws` library's default maximum message size (100 MB) applies.

Railway URLs aren't secret (they're guessable, and they show up in logs and browser history), so the access token (decision 1) is needed **before** the first deploy.

## The exact Railway setup the later cards will do

All of this runs only after card 05 relinks the CLI and `railway status` shows **subtext / production**. Creating anything, or deploying, also waits for Abhi's explicit OK (card 06).

1. **Card 05, relink:** `railway link` to project `5eeff2c5-139a-45ce-a301-df9eababe595`, environment `production`; check with `railway status`. List the existing services and **variable names**. Today the project shows **3 variables**, from when they were added on December 4.
2. **Abhi adds the variables** in the Railway dashboard: `SUBTEXT_TOKEN` (a strong random value made on Abhi's own machine), and checks `DEEPGRAM_API_KEY` and `OPENAI_API_KEY`. Plus `STATE_DIR=/data` if decision 3 is the volume.
3. **Card 07, the `speech-service` service:**
   - Source: the repository root (because of the `glasses-app/src/contract` import). Uploaded with `railway up` from the repo root; tracked files only (git's ignore rules apply, so no `node_modules` or `.env`).
   - Build: install `speech-service`'s dependencies only.
   - Start: run `npm start` inside `speech-service/`.
   - Node: 22 or newer.
   - Healthcheck: `/health`.
   - Card 04 writes the exact commands and any `railway.json`.
4. **Volume** (decision 3): one volume mounted at `/data`, with `STATE_DIR=/data`.
5. **Public domain:** generate a `*.up.railway.app` domain. Glasses and phones use `wss://<domain>/session`.
6. **Card 08, remote check:**
   - `/health` answers over HTTPS.
   - A WebSocket without the token is refused.
   - With the token, a recorded talk streamed in real time gets cues back. Measure pause → cue.
7. **Card 09, notes-service:** per decision 4.
8. **Card 11, limits:** per decision 5, then a redeploy with OK.

Undo: a deploy can be rolled back in Railway's deployments list; a service, volume or domain can be deleted from its settings. Deleting a volume deletes its data.

## Decisions for Abhi

1. **Access token design.**
   - (a) **Recommended:** one shared secret, `SUBTEXT_TOKEN`.
     - Required on every WebSocket connection as `Authorization: Bearer <token>`, or `?token=<token>` for browsers, which can't set WebSocket headers.
     - Required on `/v0/*` (401 without it).
     - `/health` stays open but **stops listing talk ids** (it reports only ok, the counts and the providers).
     - Unset means today's behaviour, so local development keeps working.
     - Compared in constant time and never logged.
   - (b) A token per talk or per device, issued by notes-service. Safer, but more work than the hackathon needs.
2. **Small changes outside speech-service to send the token.**
   - (a) **Recommended: yes.**
     - glasses-app gets an optional `VITE_GATEWAY_TOKEN` (or `gateway_token` URL parameter), appended as `?token=` to its gateway URL.
     - notes-service gets an optional `NOTES_PREP_TOKEN`, sent on its `/prep` socket and on its `/v0/voice-correction` call.
     - With them unset, both behave exactly as today. The G2 app's behaviour doesn't change.
   - (b) No: keep those apps off the public backend, test only with the new remote-check tool and, in Step 4, the Rokid agent.
3. **State storage.**
   - (a) **Recommended: a Railway volume at `/data` with `STATE_DIR=/data`.**
     - Point ids and the extraction cache survive redeploys, so a re-deploy mid-week doesn't re-spend OpenAI credit on the same deck or shift cue identities.
     - Small cost; card 06 reads Railway's pricing page first.
   - (b) `STATE_DIR=off`: nothing on disk, simplest and free, but every redeploy or restart forgets point ids and re-extracts.
4. **notes-service.**
   - (a) **Recommended: a second Railway service in subtext**, so the demo and the judges' setup don't depend on the laptop being awake.
     - It needs its own volume for the SQLite database (`NOTES_DB` under `/data`).
     - `NOTES_PREP_URL` points at speech-service's private Railway address (or its `wss://` URL plus the token).
     - Abhi adds `TELEGRAM_BOT_TOKEN` there.
     - **Only one copy may poll the bot at a time.** Telegram allows a single `getUpdates` consumer, so the laptop's notes-service must not run with the same bot token while the Railway one is up.
   - (b) Keep it on the laptop, pointed at the Railway speech-service. Simplest now, but the laptop must stay on during demos.
5. **Limits before going public.** (a) **Recommended:** add these, each an environment variable with a safe default, in card 02 or 11:
   - **Maximum session length:** 30 minutes. A pitch is 3–10 minutes.
   - **Idle timeout:** close a socket that sends no audio and no messages for 2 minutes.
   - **Caps:** at most 5 live sessions and 20 open sockets at once.
   - **Message sizes:** at most 1 MB per WebSocket message, and the existing 3 MB for voice corrections.
   - **Rate limit:** at most 10 `/v0/voice-correction` calls a minute.
   - Plus spending alerts set by Abhi in the Railway, Deepgram and OpenAI dashboards (card 11).

   (b) Token only, no limits: less code, but one stuck client could still run Deepgram for hours.

## Decisions taken (Dec 4, 2026)

Abhi chose all five recommended options ("Yes, all recommended"):

1. **Token:** one shared `SUBTEXT_TOKEN`, as a Bearer header or `?token=`, required on every WebSocket and on `/v0/*`. `/health` stays open without talk ids. Unset keeps today's local behaviour. (Card 02.)
2. **Clients send it:** optional `VITE_GATEWAY_TOKEN` / `gateway_token` in glasses-app and `NOTES_PREP_TOKEN` in notes-service; unset, both behave as today, and the G2 app's behaviour doesn't change. (Card 03.)
3. **State:** a Railway volume at `/data` with `STATE_DIR=/data`, created only after card 06 checks the price and Abhi OKs it.
4. **notes-service:** a second Railway service in subtext with its own `/data` volume; Abhi adds `TELEGRAM_BOT_TOKEN`, and the laptop copy stays off while it runs. (Card 09.)
5. **Limits:** 30-minute sessions, 2-minute idle close, 5 sessions and 20 sockets at once, 1 MB per WebSocket message, 10 voice corrections a minute, each overridable by an environment variable; plus spending alerts Abhi sets in the Railway, Deepgram and OpenAI dashboards. (Card 02 for the server side, card 11 for the alerts.)

## Card 02 result (Dec 4, 2026)

- `speech-service/src/auth.ts`: the optional `SUBTEXT_TOKEN` (Bearer header or `?token=`), compared in constant time; refused WebSockets get HTTP 401, refused `/v0/*` calls get 401; `/health` stays open and drops the talk ids when a token is set; tokens never reach the log.
- `speech-service/src/limits.ts`: the decision-5 limits, on by default only when a token is set, each overridable by a `LIMIT_*` variable (0 = off). Two changes from the wording above:
  - **Idle** ends a *live session* that gets no audio for 2 minutes, rather than closing any quiet socket. notes-service's `/prep` socket and the phone app sitting at Ready are quiet for long stretches and shouldn't be cut off; what costs money is a session holding Deepgram open.
  - **Dead sockets** are instead found by a ping every 30 s.
- Found and fixed along the way: a WebSocket error (such as a message over the size limit) had no listener, which would have crashed the whole process.
- Tests: 85 (60 before), including `tests/auth.test.ts` and `tests/limits.test.ts`. `npm run typecheck` is clean.

## Card 03 result (Dec 4, 2026)

- glasses-app: optional `VITE_GATEWAY_TOKEN` (or `?gateway_token=`), appended to the gateway URL as `?token=` by `src/transport/gateway-url.ts`; the gateway client's "cannot reach" error hides it. Unset, the URL is unchanged. 4 new tests (279 total pass).
- notes-service: optional `NOTES_PREP_TOKEN`, sent as `Authorization: Bearer` on the `/prep` socket and on `/v0/voice-correction`. Unset, no header. 3 new tests (141 total pass).
- glasses-app's `npm run typecheck` still reports two unused variables in `tools/lens-probe/glyph-atlas.ts` and `pair-table.ts`. They were there before this card (same errors with the change stashed) and aren't touched here.
- **Local check** with a throwaway token in the shell (deleted afterwards), the fake Telegram, and notes-service on a scratch database (its real `.env` not loaded):
  - `/health` answered `{"ok":true,"sessions":0,"ai":"off","stt":"none","auth":"token"}`, with no talk ids.
  - `/v0/talks/talk-demo`: 401 without the token, 200 with the Bearer header.
  - WebSocket `/session`: refused with 401 and the "missing or wrong token" body without a token and with a wrong one; opened with the Bearer header and with `?token=`.
  - notes-service connected its `/prep` socket with `NOTES_PREP_TOKEN` and exchanged prep.
  - The phone app in Rehearse mode (plain browser tab, built with `VITE_GATEWAY_TOKEN`) connected and, with `?autostart=1`, started a live session in speech-service. The browser pane blocks the microphone, so no audio went through.
  - The token didn't appear in any of the four logs; speech-service showed it as `token=***`.
