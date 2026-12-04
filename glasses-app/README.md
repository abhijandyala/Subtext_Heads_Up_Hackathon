# Speaking Cues — glasses app (Abhi's side)

Even Hub web app: runs in the Even phone app's WebView and drives the G2 lens.

## Commands
```
npm run dev        # vite on :5173
npm run sim:auto   # Even simulator + automation HTTP server on :9898
npm test           # unit + architecture tests (no simulator needed)
npm run typecheck  # app code (browser types) + tests (node types)
npm run sim-test   # G18: everything below, unattended, in its own simulator → ../evidence/sim-test/
npm run demo       # G21: record the 45 s section demo → ../evidence/g21/demo.mp4 (needs python3 + Pillow, ffmpeg)
```
`sim-test` needs only `npm run dev` (it starts Vite itself if it isn't running). It runs its own fake
gateway (:8797) and simulator (automation :9899), so it doesn't disturb a dev setup on :8786/:8787/:9898.
It runs the gesture audit, every scenario with a screenshot after every step, and the lifecycle
check. Then it runs section 2's **Telegram notes** stage (`notes-e2e`, below) in a second simulator
(automation :9900, gateway :8798) into `evidence/sim-test/telegram-notes/`. Last, it writes
`evidence/sim-test/README.md` (with no absolute paths) and exits non-zero on any failure. It takes
about 3 minutes.
### Live check through the real stack (S2)
```
npm run live-check              # unattended: a spoken recording into the simulator's mic (BlackHole) → evidence/s2/recording/
npm run live-check -- --live    # your voice on the Mac mic: read the five lines it prints → evidence/s2/live/
```
It starts its own speech service (`../speech-service` with your keys, on :8789) and notes-service (the
fake Telegram, a scripted teammate, the sample deck and script, on :8796), plus the simulator. A small
recording proxy (:8788) sits between the app and the speech service. The check:
1. speak, pause → a real cue
2. "…signed up within", pause → "48 hours"
3. "two days" → it clears as spoken
4. a Telegram note sent during speech shows at the next pause

It saves lens frames, every contract message with its time, the transcript and the review, and exits
non-zero on a failure.

`npm run runs-check [-- a b c]` (S3) plays the PRD's runs A, B and C the same way, with two voices
(the speaker and the judge). It checks each run, writes the A/B/C comparison to `evidence/s3/`, and
takes about 4 minutes.

`npm run s4-check` (S4) records four sessions:
- grounded Q&A ("What was the margin?" → "no figure in materials")
- a handoff, then timing warnings, from the phone's plan
- coverage for the whole team: the same point with and without a teammate giving the price

It writes the results to `evidence/s4/`.

`npm run review-check` (S5) records a session with a 3 s mic drop:
- The app is set up like a real phone, so it forwards the review to notes-service.
- The check confirms the stored review's time links, source links and gaps.
- It then stays up so you can open the review on the phone screen (touch
  `tools/review-check-out/stop` to finish).

`npm run s6-check [-- numbers outage ai]` (S6) measures latency over three recorded sessions. It
then runs two failure cases:
- **network off during a question:** the proxy stops listening for 7 s
- **AI timeout:** a second speech service whose OpenAI address goes nowhere

Results go to `evidence/s6/`; it takes about 8 minutes.

All five checks share `tools/live-stack.ts`.

`npm run phone-stage` (P9, also part of `sim-test`) drives the phone screens by taps in the
simulator's WebView. Each step is checked against the screen's text. Results go to `evidence/p9/`. `LIVE_CHECK_AID` picks another mic for `--live`. Your dev bot and the speech
service on :8787 are untouched.

### Fake gateway (the simulated stand-in for the speech service)
The real speech service (`../speech-service`, `npm start`) is on **:8787**, the app's default. The fake
gateway moved to **:8786** on Nov 28, so both can run at once. Point the app at it with
`?gateway=ws://localhost:8786/session` (or `VITE_GATEWAY_URL`).
```
npm run gateway -- --sim http://127.0.0.1:9898   # ws://localhost:8786/session; --sim lets scenarios tap the simulator
npm run replay -- 1                               # play scenario 1 into the app's open session now
npm run replay -- --default 3                     # auto-play scenario 3 whenever a session starts
npm run replay -- --list
npm run replay -- --dev start                     # remote-control the app: start | start_phone | end |
                                                  #   mic_fault_on | mic_fault_off | mic_hard_stop | mic_restart | stats |
                                                  #   reload | sim_fg_exit | sim_fg_enter
curl -X POST 'localhost:8786/outage?ms=4000'      # drop the app's socket and refuse connections (G17)
curl localhost:8786/status                        # sessions, audio stats, gaps, length check
```
Other flags: `--scenario N` (auto-play), `--speed 2`, `--port`. The app connects to `?gateway=`, else
`VITE_GATEWAY_URL`, else `ws://localhost:8787/session` (the real speech service). Session audio is written to
`tools/fake-gateway/out/<session>.wav` on End.

If the speech service has an access token (`SUBTEXT_TOKEN`, Rokid Step 3), give the app the same value as
`VITE_GATEWAY_TOKEN` (or `?gateway_token=`). A browser WebSocket can't send headers, so it's appended to the
gateway URL as `?token=`, and hidden (`token=…`) in anything the app logs or shows. Unset, nothing changes.

Scenarios live in `tools/fake-gateway/scenarios/NN-name.jsonl`. Each line has a `t_ms` (from session
start) and one of:
- `from: "adhvik"` + `msg`: a contract message sent to the app
- `from: "telegram"` + `msg`: a fake teammate note
- `gesture`: performed on the simulator when `--sim` is set
- `outage_ms`: the gateway drops the app for that long; messages due meanwhile are sent late
- `expect`: the lens state required at that moment (checked live by the gateway and by
  `tests/scenarios.test.ts`)

`$SESSION` and `$NOW` are filled in at play time, and `msg_id`s get a per-run prefix so replays aren't
deduplicated away. Everything sent is marked `simulated`.

### Repeatable audio (BlackHole)
```
npx evenhub-simulator 'http://localhost:5173/?autostart=0' --automation-port 9898 --aid coreaudio:BlackHole2ch_UID
ffmpeg -re -i track.wav -f audiotoolbox -audio_device_index 0 -    # plays into BlackHole = the simulator's mic
```
`?autostart=0` waits for Start (panel button or `--dev start`), and `?audiolog=1` logs every frame.

Without the parameter, a session starts on load only when no phone is set up (glasses-only dev
runs). With a phone, the talk starts from its Start button. `?autostart=1` forces it.
Restart the simulator after code changes before audio runs (see `docs/sdk-notes.md`).

### Lens measurement tools (simulator on `probe.html`)
```
npx evenhub-simulator 'http://localhost:5173/probe.html' --automation-port 9898
npm run lens:glyphs        # G7: advances, line pitch, brightness, overflow → src/lens/glyphs.json
npm run lens:pairs-audit   # G9: pair table for 72 common chars (~3 min) → glyphs.json
npm run lens:sheet         # G7: render a sheet of risky glyphs
npm run lens:shots [-- g8] # G8: render all LensView fixtures, pixel-check every slot
npm run lens:fit-check     # G9: 51 fitted lines must render on one line within 552 px
npm run lens:measure -- "text"   # real vs predicted width in every band
npm run lens:bench         # G10: scheduler bursts + latency, plain and at 83 ms/write
```
### Cue rules in the simulator (G12)
```
npm run gateway -- --sim http://127.0.0.1:9898
npx evenhub-simulator 'http://localhost:5173/?autostart=0' --automation-port 9898
npm run lens:scenarios [-- 1 4]   # scenarios 1–6, 9, 10: every `expect` checked against the real lens → evidence/g12/
npm run lens:gestures            # G13: every simulator gesture → exactly one intent → evidence/g13/
npm run lens:lifecycle           # G16: reload mid-session → same session + reported gap; End ×2 → one end
npm run lens:shots -- g19 glance  # G19: render the glance-test frames → readability/frames/ (simulator on probe.html)
```
With a dev gateway the app reports what the glasses show (`dev_lens`), and `/status` lists each
scenario run's expect results. `?wearer=p-abhi` (or `VITE_WEARER_ID`) limits cues to one presenter.
Restart the simulator between heavy runs (long-lived pages slow down; see `docs/sdk-notes.md`).

Plain browser without the simulator: open `http://localhost:5173/?bridge=fake`, then drive it from
the devtools console, e.g. `__lens.emitInput({ sysEvent: { eventSource: 1 } })` for a tap.

## Structure
| Folder | Responsibility | Phase |
|---|---|---|
| `src/bridge/` | `LensBridge` interface (`types.ts`), the real SDK implementation (`real.ts`), and an in-memory fake (`fake.ts`). | G1 |
| `src/input/` | `normalize.ts` raw SDK envelopes → intents; `adapter.ts` duplicate drop + double-after-tap rollback flag. | G1, G13 |
| `src/contract/` | Event types, binary audio codec, inbound validator, and the sample exchange shared with Adhvik's service (`docs/contract.md`). | G2 |
| `src/audio/` | `MicCapture` + `CaptureStats` (G4), `AudioTimeline` + `AudioUplink` (G5), `CaptureHealth` (G6), wired by `AudioSession`. | G4–G6 |
| `src/app/`, `src/dev/` | Phone dev panel; `FaultInjectingBridge` for mic-loss tests. | G4, G6 |
| `src/lens/` | `text.ts` sanitize + measure (G7/G9), `layout.ts` 4 slots (G8), `renderer.ts` LensView → frame, `fit.ts` meaning-preserving one-line fit (G9), `scheduler.ts` + `lens.ts` writes (G10). | G7–G10 |
| `tools/lens-probe/` | Simulator measurement tools driving `probe.html` (PNG decoder, audits, checks, bench). | G7–G10 |
| `src/session/` | `state.ts` plain session data, `derive.ts` state → `LensView`, `model.ts` the cue rules (hold until pause, stale guard, dismiss/recall, cooldown, notes, status line, late pauses, restore), `exit.ts` double tap / exit dialog, `persist.ts` resumable sessions. | G11–G17 |
| `src/phone/` | Phone DOM screens. | section 3 |
| `src/transport/` | `GatewayClient`: session handshake, inbound validation, msg_id dedupe, reconnect with backoff + session resume. `NotesClient`: the notes relay to our notes-service (real Telegram notes, acks, state reports). | G3, G5, G17, section 2 T5 |
| `tools/fake-gateway/` | Stand-in for Adhvik's service: scenarios, audio stats + WAV, stall detection, HTTP control. | G3 |
| `tests/` | Cross-cutting tests (architecture rules). | G1 |

Folders are created when their phase starts.

## Phone screens (section 3)
The phone screens are part of this same page (`src/phone/`). There's no framework: a small `h()` helper
and hash routes.
- **Screens:** talks → a talk (Material · What the AI knows · Conflicts · Team), Live, Review, and a Phone
  check.
- **Developer controls:** the old dev panel now sits under **Developer** at the bottom.
- **Connecting:** a setup link (`npm run phone-setup` in notes-service) carries `service=` and
  `phone_token=`. They're saved in the host's storage and browser storage, then removed from the
  address bar.
- **Phone check** (`#/probe`): what this WebView can do (a file picker, paste, workers, the JavaScript
  pdf.js needs, storage, reaching the laptop). The report is sent to the laptop (`GET /probe`).
- **Evidence:** `npm run phone-shots` captures every screen inside Even's simulator WebView, plus the
  probe there, into `../evidence/p0/`.
- **`app.json`** now has a `network` permission with the localhost origins. For a real phone, add the
  laptop's LAN origins (for example `http://192.168.1.20:8790`) before packaging.
- **Material (P2):**
  - **What you can add:** "Upload a PDF", "Paste text" and "Add a note in my own words". The screen
    shows which formats work.
  - **Reading happens on the phone** (`src/phone/extract.ts`). Only the text goes to the service, never
    the file.
    - pdf.js 6.5 reads a PDF in a worker. It's loaded only when needed (a separate ~450 KB chunk).
    - Each page becomes one part. Landscape documents are decks, so their pages are called slides.
    - A page that is only a picture shows as **"image only · can't read"**, and a blank page as
      **"empty"**.
    - In pasted text, blank lines separate paragraphs, and a paragraph starting `Notes:` counts as the
      speaker's own notes.
  - **Each source** has its own screen: every part as it was read, plus Rename, Replace or Edit as a new
    version, and a two-tap Remove.
  - **Sample material:** a synthetic deck and script in `public/fixtures/`, made by
    `npx tsx tools/fixtures/make-fixtures.ts`. They're one tap away ("sample deck", "sample script") and
    use the same reader as a picked file.
  - **Evidence:** `npm run phone-shots -- p2` writes `../evidence/p2/`.
- **What the AI knows (P4)** (`src/phone/prep-screens.ts`):
  - **The outline:** sections, points and details. Every point links to its source and the exact
    slide or paragraph, with the original text quoted.
  - **Edits:** **Fix** (new wording) or **Don't use** for any point. Each shows a read-back first, then
    Saved → Sent → **In use**.
  - **Unreadable pages** are listed.
  - **Quick start:** one **Start** for the talk the glasses are set up for. Unresolved facts are left
    out of live prompts, and the screen says so.
- **Conflicts (P5):**
  - Both values, each with its source and excerpt.
  - **Use either**, **Other value…**, or **Don't use this fact**, always with a read-back.
  - A choice made on an out-of-date screen is refused (409). The latest decision is shown and kept
    (PRD p.8).
  - Decided conflicts stay listed with their status and a **Change** button.
  - The screen refreshes itself while waiting for the assistant.
- **Before Start, Live, End (P7)** (`src/phone/live.ts`):
  - **Before Start:** the first Start of a talk shows what is recorded, where it goes, and that a
    transcript is made. "What's recorded?" stays linked.
  - **Live:** the clock, time left (only with a limit), mic, the assistant link, Telegram notes, what the
    lens shows now, and the last note.
  - **Mic disconnected** gets a **Reconnect mic** button.
  - **End:** two taps, then straight to the review. A second End returns the same session.
  - **Past talks** are listed when nothing is running.
  - **Telegram notes need no separate setup.** With the phone set up, the glasses fetch their notes-relay
    token from the phone service at Start (T10's app token).
  - **The review is forwarded too.** If Adhvik's review arrives on the session socket, the app passes it
    to the service for the phone.
- **Review (P8)** (`src/phone/review.ts`):
  - **Overview:** strengths, pacing, answered and open questions, missed points. Each item links to its
    moment, and to its source where it has one.
  - **Transcript:** each line with its speaker. Gaps show as **"audio missing … not filled in from your
    script"**.
  - **Teammates' notes:** each with its final state.
  - **Actions:** **Copy transcript** (with a fallback for WebViews that block the clipboard), **Share…**
    where the phone has a share sheet, and a two-tap **Delete**.
  - Evidence: `npm run phone-shots -- p78` writes `../evidence/p78/`.
- **Trying it without your real bot:** `npm run phone-sandbox` starts a throwaway service (fake
  Telegram, temporary database, port 8796) with the sample material, linked to the fake gateway.
  Evidence: `npm run phone-shots -- p45` writes `../evidence/p45/`.
- **The fake gateway** also answers prep on `/prep`, as a simulated stand-in for Adhvik
  (`tools/fake-gateway/prep.ts`). At End it sends a simulated `session_review`.
  - Each prep connection gets its own stand-in, so two services with a `talk-demo` never mix material.
  - Decided conflicts stay listed, because the sources still disagree.

## Telegram notes (section 2)
Real teammate notes come from our own `notes-service/` over a second socket, the
[notes relay](../docs/notes-relay.md). It doesn't come through Adhvik's gateway.
- The relay opens at Start and closes at End.
- Each note goes into `SessionModel.receiveNote`, so G12's rules apply unchanged. A copy goes to
  Adhvik as the contract's `teammate_note`, so he can report `note_spoken`.
- Each model change goes back to the service through `src/session/note-report.ts`:

  | Model change | Reported as |
  |---|---|
  | shown, or recalled | `shown` |
  | a tap | `hidden` |
  | Adhvik's `note_spoken` | `spoken` |
  | a correction while showing (or hidden in this pause) | `shown` (or `hidden`) for the new revision |

  The bot tells the sender from these (T6).
- Notes from the fake gateway's scenarios still work, through `acceptTeammateNotes`.

App URL parameters:
- `notes=ws://localhost:8790/relay` (localhost only)
- `notes_token=…`: without it the relay is off.
- `talk=talk-demo`
- `wearer=<presenter_id>`

`npm run app-url` in `notes-service/` prints the whole URL. Relay trouble shows on the phone dev
panel header, never on the lens. A note with no characters the lens can draw (emoji only, say)
shows as "Name · see phone" (`UNSHOWABLE_NOTE` in `src/lens/renderer.ts`).

```
npm run notes-e2e   # simulator + real notes-service + fake Telegram → evidence/t5/ (22 checks)
npm run phone-shots # section 3: the phone screens in the simulator's WebView → evidence/p0/
```
`npm run rehearsal` (T12) is the same route with **real** Telegram: the dev bot's token and database,
a real account sending notes, and every stage timed into `../evidence/t12/`. Stop the dev bot first.

`npm run demo:telegram` (T13) records the section demo with real Telegram. Stop the dev bot first. The lens is
captured from the simulator, the teammate's Telegram Web screenshots go in `tools/demo/out-telegram/phone.json`,
and `npm run demo:telegram:compose` then writes `../evidence/t13/demo.mp4`.

A scripted teammate on the fake Telegram pairs through an invite from the phone API (`/start
<token>`, Join). The check covers a note at a pause with and without an AI cue, tap and recall, an
edit, Withdraw, `note_spoken`, hostile text, two notes during one stretch of speech (the older one
still gets a pause), the same update delivered twice, a 429 storm on every
Telegram method with zero repeated sends, expiry at End and a log scan. `npm run sim-test` runs it
too.

## Readability glance test (G19)
Open `http://localhost:5173/readability/` (needs only `npm run dev`). It shows 8 lens frames for 1 s
each, in random order. They are real simulator renders (`readability/frames/`) of the cases in
`src/lens/glance.ts`: the PRD example, the PRD p.11 worst case, a negation, "up to", fact plus timer,
note only, over-long text after fitting, and "no figure". For each frame, the tester says the main
line and the teammate's name, and the operator types it in. Scores are automatic by key words, and
the operator can correct them. Save each tester; the page builds the Markdown table below. Results
stay in that browser only.

Pass condition: 3 people who haven't seen the frames each repeat every main fact and teammate name.
If anyone misses, fix line breaks and wording first, then spacing, then brightness (PRD p.11), and
re-render with `npm run lens:shots -- g19 glance` (simulator on `probe.html`).

**Results: not run yet.** The test needs three real people. Paste the page's Markdown here once
done. It is a laptop approximation (576 × 288 at 1×, green on black), not the glasses.

## Section demo (G21)
`npm run demo` plays `tools/fake-gateway/scenarios/11-demo.jsonl` in its own simulator with the live Mac
mic. It captures the glasses about 10 times a second through the automation API: lens pixels only,
with no desktop and no room audio in the clip. It checks 10 expectations along the way. Then
`tools/demo/compose.py` adds step captions, an "AI cues: simulated" tag and a macOS `say` narration.
The five steps follow the phase card:
1. a cue and a teammate note, both visible
2. tap hides the cue, double tap brings it back
3. a pause with no AI cue, where the teammate note still shows
4. the mic disconnect notice
5. a clean End

The AI cues come from the fake gateway and are labelled as simulated on screen and in the
narration. The teammate notes are replayed; live Telegram replaces them once section 2 lands.
Replace the narration with a human voice for the final submission if you prefer.

## Not tested on hardware (G20 skipped: no G2 available)
Everything here was verified in Even's simulator 0.9.5 only. These are assumptions until checked on a G2:
- which envelope carries taps on hardware; ring vs temple source values; a click sent before a double tap
- the font (glyph set, advances and pair widths measured in the simulator), brightness levels, readability through the lens
- `textContainerUpgrade` latency (we assume about 83 ms from community reports; the simulator takes 1–4 ms)
- mic frame cadence, mic quality across a room, `speakerRole`/`direction` values, the phone-mic path
- the exit dialog, foreground/background and system-exit events, Android WebView suspension, the host storage surviving a restart
- behaviour with the phone locked, and LAN sideloading (`evenhub qr`), which also needs the `network` permission in `app.json` (for both the gateway and the notes-service host)

## Known limits
- **Double tap (G15, option a, decided Nov 26):** during a session (after Start, before End) a
  double tap brings back the last hidden cue, as the PRD asks. Before Start and after End it opens
  Even's exit dialog (`shutDownPageContainer(1)`), as Even's QA rule requires on the root page. To
  leave during a session, use the system menu's Close or End on the phone. This departs from the
  store rule while a session runs; option (b) (recall on swipe up) would be needed for store review.
- **Exit in the simulator:** `shutDownPageContainer(1)` closes the lens page at once, with no dialog
  and no foreground/system-exit events, and later input no longer reaches the app. The dialog's
  inverted foreground events ("No" = foreground exit, "Yes" = system exit) are handled and
  unit-tested, but only hardware can confirm them (G20).
- **Lifecycle events** (foreground enter/exit, system exit) can't be sent from the simulator's
  automation API. A system exit mid-session ends the session, stops the mic and closes the socket;
  this path is unit-tested only. The app's reactions can be exercised with `--dev sim_fg_exit` /
  `sim_fg_enter`.
- **Recovery:** a session is resumed after a reload or restart within 15 minutes. Cues from before
  the restart are dropped (a clear may have been missed); teammate notes are kept.
- **Contract additions** (`resumed` on `session_start`, `app_restarted` gaps, dedupe by `seq`, late
  pauses dropped) still need Adhvik's agreement: `docs/contract.md` §4b, questions 8–9.

## Rules
1. **Only `src/bridge/real.ts` imports `@evenrealities/even_hub_sdk`.** `tests/architecture.test.ts`
   fails otherwise. Everything else uses `LensBridge`, so it runs under Vitest and in a plain browser.
2. Callers address lens slots **by name**. The bridge assigns container IDs, so the SDK's silent
   no-op on an ID/name mismatch can't happen.
3. Input handlers never `await`. The host drops input while a handler is busy.
4. SDK enum values used by the pure code are mirrored in `src/input/normalize.ts`. A test compares
   them with the installed SDK, so an SDK upgrade that changes them fails loudly.
5. Swapping the real bridge for the fake bridge is one argument to `createLensBridge('real' | 'fake')`.

See `../docs/sdk-notes.md` for verified SDK and simulator behaviour.
