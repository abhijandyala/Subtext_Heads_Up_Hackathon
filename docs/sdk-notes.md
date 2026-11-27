# Even Hub SDK notes (verified)

Values below were read from the installed SDK's `index.d.ts` or measured in the simulator on
**Nov 24, 2026**. Anything not marked "hardware" has only been checked in the simulator.

## Versions in use (`glasses-app/`)
| Package | Version | Note |
|---|---|---|
| `@evenrealities/even_hub_sdk` | 0.0.16 | `minAppVersion` **2.2.10** → app.json `min_app_version` set to 2.2.10 |
| `@evenrealities/evenhub-simulator` | 0.9.5 | installed as a devDependency (no global install) |
| `@evenrealities/evenhub-cli` | 0.2.0 | devDependency; run as `npx evenhub` |
| Node | 25.2.1 | works for vite + simulator |

## Enums (from `index.d.ts`)
`OsEventTypeList`: CLICK_EVENT 0 · SCROLL_TOP_EVENT 1 · SCROLL_BOTTOM_EVENT 2 · DOUBLE_CLICK_EVENT 3 ·
FOREGROUND_ENTER_EVENT 4 · FOREGROUND_EXIT_EVENT 5 · ABNORMAL_EXIT_EVENT 6 · SYSTEM_EXIT_EVENT 7 ·
IMU_DATA_REPORT 8 · LONG_PRESS_EVENT 9 · LONG_PRESS_RELEASE_EVENT 10

`EventSourceType` (on `sysEvent.eventSource`): TOUCH_EVENT_FORM_DUMMY_NULL 0 · TOUCH_EVENT_FROM_GLASSES_R 1 ·
**TOUCH_EVENT_FROM_RING 2** · TOUCH_EVENT_FROM_GLASSES_L 3

`AudioInputSource`: Glasses = "glasses" · Phone = "phone"

`StartUpPageCreateResult`: success 0 · invalid 1 · oversize 2 · outOfMemory 3

`Sys_ItemEvent` also carries `systemExitReasonCode?: number` and `imuData`.

## Audio event shape (relevant to Adhvik)
`AudioEvent { audioPcm: Uint8Array; source: AudioInputSource; direction: number | null; speakerRole: AudioSpeakerRole }`
- `speakerRole`: `"self" | "other" | "unknown"`, computed by the Even app's own algorithm. The SDK
  comment says it is **not** a firmware identity claim, so treat it as a hint.
- `direction`: raw glasses direction tag per frame; `null` for the phone mic or older hosts.
- **Plan:** forward both fields with every audio chunk so Adhvik can use them for "speaker uncertain".

## Key method signatures
- `createStartUpPageContainer(c): Promise<StartUpPageCreateResult>` (call once at start)
- `rebuildPageContainer(c): Promise<boolean>` · `textContainerUpgrade(c): Promise<boolean>`
- `audioControl(isOpen: boolean, source?: AudioInputSource): Promise<boolean>`
- `shutDownPageContainer(exitMode?: number): Promise<boolean>`
- `onEvenHubEvent(cb): () => void` (returns an unsubscribe function)
- `setLocalStorage(key, value): Promise<boolean>` · `getLocalStorage(key): Promise<string>`
- `TextContainerUpgrade` supports `contentOffset` and `textColor`; containers support `zOrderIndex`.

## Simulator input — measured (G0)
Sent through `POST /api/input`; the app logged exactly one event per action:

| Action | Envelope | eventType on the wire | eventSource |
|---|---|---|---|
| click | `sysEvent` | **missing** (= CLICK 0) | 1 (glasses R) |
| double_click | `sysEvent` | 3 | 1 (glasses R) |
| up | `textEvent` | 1 (SCROLL_TOP) | — (containerID/name included) |
| down | `textEvent` | 2 (SCROLL_BOTTOM) | — |
| long_press | `sysEvent` | 9 | missing |
| long_press_release | `sysEvent` | 10 | missing |

- **A double tap is NOT preceded by a separate click in the simulator.** G14 can treat them as
  distinct intents, but hardware may differ (re-check in G20).
- The simulator always reports the right temple as the source; it can't simulate the ring.
- Lens text: `·` (U+00B7) renders. Line height is about 27 px, matching community notes.

## Startup page can only be created once per app session (found in G1)
- After a WebView reload (any Vite hot reload in the simulator), `createStartUpPageContainer`
  returns **1 (invalid)** even for a valid page, because the host still considers the page created.
- **Handling:** `src/bridge/real.ts` validates the page locally first. If the host still says
  `invalid`, it calls `rebuildPageContainer` with the same containers. Verified in the simulator:
  the page rebuilds and input keeps working (`evidence/g1/after-reload.png`).
- This probably also covers an Android WebView cold start mid-session. Unverified on hardware.

## Exit path — decided and checked (G15)
Option (a), decided Nov 26: double tap = recall while a session is armed or live; on idle and ended
it calls `shutDownPageContainer(1)`. `src/session/exit.ts` (`ExitFlow`, pure) arms the `exiting`
flag synchronously before the request and reads foreground events through it (dialog up =
foreground enter, "No" = foreground exit, "Yes" = system exit). A system or abnormal exit runs
`shutdown()`: End (mic off, uplink drained, `session_end`), stop the mic again, close the socket.

Simulator (0.9.5), double tap after End:
- The app logged `exit dialog requested`; `shutDownPageContainer(1)` returned true.
- **No dialog is drawn and no lifecycle event arrives.** The lens goes blank
  (`evidence/g15/after-exit-double-tap.png`), and later clicks and double clicks no longer reach the app.
  The WebView keeps running.
- **No stuck audio:** zero audio events after `session ended` (`evidence/g15/console-after-end.txt`).
- Not testable here: the real dialog, "No"/"Yes" events, system menu Close mid-session. Re-check in G20.

## Focus, dismiss and recall — verified (G14)
- **Focus** is derived, not stored: the AI cue when it is visible, otherwise the teammate line. A tap
  hides the focused line, so focus moves to the other one by itself. **No marker glyph:** `›` renders
  in the simulator but is outside Latin-1, so it may not exist on the hardware font (G7); with both
  lines up, the cue is brightness 4 and the teammate line 3, which is the hint.
- **One intent:** if a double tap follows a tap within 350 ms (`rollbackTap`, G13), the model's
  `undoLastDismiss` restores exactly what that tap hid (state, hidden stack, cooldown time) before
  recalling, so a double tap never hides something first. Unit-tested; the simulator never sends
  the leading click, so this path waits for hardware (G20).
- **Recall** returns the newest version of the cue (updates while hidden are kept), never a cleared,
  older-turn or removed-source cue. Taps and recalls send `ui_feedback`, never "spoken".
- **PRD pass condition** as scenario `09-tap-and-recall` (`npm run lens:scenarios -- 9`), with real
  simulator click/double click: both lines → tap → teammate line remains; double tap → AI cue back
  with its label; `cue_clear spoken` → cleared; tap 1.2 s into a pause + late `cue_update` → still
  hidden at 1.3 s. **6/6**, and scenarios 1–6 still 15/15 (`evidence/g12/`, files `09-*`).

## Input adapter — verified (G13)
`src/input/adapter.ts` (`InputAdapter`, synchronous) sits on top of `normalizeInput`:
- Drops an exact duplicate (same intent and source) within **100 ms**, for the reported firmware
  repeat. A different source (ring vs temple) is never a duplicate.
- A double tap within **350 ms** after a tap is flagged `rollbackTap`, so the app can undo that tap
  (G14). Only matters on hardware that sends a click before the double.
- `npm run lens:gestures`: every automation action, three rounds, during a live session →
  **18/18** produce exactly one correct intent (`evidence/g13/report.md`). Again **no click before a
  double click** in the simulator. Automation POST → app handler: 1–5 ms.
- The simulator can't produce firmware duplicates, a click-before-double, or ring input; those
  paths are unit-tested only (re-check on hardware in G20).

## Session state and cue rules — verified (G11–G12)
`src/session/`: `SessionState` is plain JSON (phase, pauses, cue records, note records, hidden
stack, cooldown times, health). `deriveView(state)` is the only source of the lens view, so the
renderer and scheduler hold no lens logic. `SessionModel` applies every input and returns a change
list (logged on the phone panel; taps become `ui_feedback`, never "spoken").

The PRD rules (G12 card 1–8) are unit-tested one by one (44 tests). Choices the PRD left open:
- **Live:** `armed → live` on the first `transcript_update` *or* `pause_start`, since Adhvik only
  reports a pause after meaningful speech. Nothing is shown before a pause, so nothing shows before live.
- **Turns:** a waiting cue from an older turn is dropped as soon as a newer turn appears. A cue
  already on the lens from an older turn stays during the question (speech never removes a cue)
  and leaves at the next pause.
- **Competition:** a shown cue keeps the main line unless a newcomer has a newer turn or a strictly
  higher priority. A displaced cue waits again (behind the 30 s repeat cooldown).
- **Tap:** hides the cue first, then the teammate line. It does not pull the next waiting cue onto
  the lens in the same pause. A hidden cue never returns by itself; an update after its pause
  offers it again at the next pause. Status-line cues can't be tapped away.
- **Double tap:** recalls the most recently hidden item that is still relevant; whatever it covers
  is hidden, so a second double tap swaps back. Provisional until G14/G15.
- **Teammate line:** the newest waiting note takes the line. A note nobody has seen yet also beats
  one already read in an earlier pause, so a steady stream can't starve an older note (found in
  T12). Timing and handoff cues aren't tied to turns.

Simulator check: `npm run lens:scenarios` plays scenarios 1–6 into the running app (fresh session
each), and the fake gateway compares every `expect` line with what the app reports the glasses
show (`dev_lens`, a dev-only message sent after each lens write). **15/15 pass**, including the
real click and double click from the simulator in scenario 4. Report and screenshots:
`evidence/g12/`.

## Networking in the simulator (found in G3)
- The simulator WebView opened `ws://localhost:8787` with no `network` permission in app.json.
  The simulator does **not** enforce the whitelist.
- On a real phone the Even app enforces it. Before sideloading, add a `network` permission whose
  whitelist has the gateway origin (LAN `ws://<ip>:8787` for dev, the deployed `wss://` origin for
  the demo). Don't assume "works in simulator" means "works on device".

## Lens font — measured (G7)
Tooling: `probe.html` runs in the simulator and renders whatever a script sends. `npm run lens:glyphs`
screenshots the lens, decodes the PNG (decoder checked against Pillow: identical bounding box and
lit-pixel count) and writes `glasses-app/src/lens/glyphs.json`. Report and images:
`evidence/g7/`.

| What | Measured |
|---|---|
| Line pitch | **27 px**. First-line ink 6–21 px below the container top. |
| Usable width | exactly **container width − 2 × padding** (576 px at padding 0, 560 px at padding 8). A line wraps when the sum of advances exceeds it. |
| Overflow | **Clipped silently**: the wrapped part is hidden inside the container, never drawn below it. This holds for the capture container too. Text that doesn't fit is simply lost, so every line must be fitted (G9). |
| Brightness → alpha | 0: 131 · 1: 179 · 2: 197 · 3: 230 · 4: 255. Level 0 is **not** invisible in the simulator. Not photometric. |
| Blank glyphs | `` ` ¨ ¯ ´ µ ¸ ✓ ✗ `` take width but draw nothing. The Latin-1 ones match the community hardware notes exactly. |
| Kerning | Real strings render 2–5 % **narrower** than the sum of advances. Pairs like AV, Ty, Yo and space-letter tighten by 1–2 px, and only a few `s` pairs widen by 1 px. The sum of advances is a safe upper bound in every check. |

- **Measurement method matters.** Measuring a character as "cccccccc" folds its own kerning pair
  into the advance (space read as 5 px instead of 7). Advances are measured between bars
  (`|c|c|c…`) with the bar's own 4 px removed.
- **The simulator font draws more than the hardware notes say the device does** (arrows, ● ■ ▲, €,
  ≈). So `sanitize()` uses a hardware-safe allowlist (printable ASCII + Latin-1 minus the blank
  ones) and maps the rest (`… → ...`, `€ → EUR`, `→ → ->`, `✓ → yes`). Accents outside Latin-1 are
  stripped, and letters like Ł/Œ are transliterated. Digits, currency and letters are never
  dropped (tested over all of Latin Extended-A).
- `·` (U+00B7, Latin-1) is safe and is the separator for every cue.

## Render scheduler — verified (G10)
- **`RenderScheduler`** (`src/lens/scheduler.ts`):
  - **Latest wins:** each slot keeps only its newest desired state.
  - **One write at a time:** a single `textContainerUpgrade` is in flight, chosen by priority
    **cue → label → mate → status**.
  - **No-op writes skipped.**
  - **Failures:** the boolean result is checked; one retry, then a 500 ms back-off and a log.
  - **Latency:** measured from "slot became dirty" (the event's arrival time) to "write resolved".
  - Writes start on the next microtask, so a whole frame set in one tick competes on priority. A
    bug caught by tests: without this, the first slot set (the label) always went first.
- **Simulator benchmark** (`npm run lens:bench`, real Lens → SDK path; `evidence/g10/report.md`):

  | Case | Simulator speed (~2 ms/write) | Hardware speed (+83 ms/write) |
  |---|---|---|
  | 20 updates in 100 ms | 23 writes, 111 ms | **6 writes**, 512 ms |
  | 20 updates in one tick | 1 write | 1 write, 86 ms |
  | 50 updates, 2 ms apart | 51 writes | **5 writes**, 424 ms |
  | Cue change → cue visible | p50 0 ms | **p50 86 ms**, max 91 ms |
  | Whole frame → cue visible | p50 0 ms | **p50 86 ms** (cue written first) |
  | Whole frame → all 4 slots | p50 1 ms | p50 343 ms |

  Every burst ended on the latest text. At simulator speed the lens is idle between updates, so
  writing each one is correct; coalescing only matters when writes are slower than events.
  83 ms is the community-measured hardware cost and has not been measured on glasses yet (G20).
- **Live app:** gateway event → cue on the lens in 2 ms in the simulator (19 of 28 requests
  skipped as no-ops, 0 failures). The app logs this per cue and in the stats line.
- **Long-lived simulator pages slow down.** After ~10k+ bridge calls in one probe page (glyph and
  pair audits), each call took ~500 ms and timers looked broken. On a fresh page, `setTimeout(5)`
  takes 5–7 ms, `setInterval(100)` fires every 100–103 ms, and `setText` takes 1–4 ms. Restart the
  simulator between heavy measurement runs. The cause (possibly the 2,000-entry console buffer
  filling with "Bridge intercepted" lines) is unverified, and so is whether hardware does this. A
  real talk makes ~10 writes a minute, far below this.

## Fitting text to one line — verified (G9)
- **Pair table:** `npm run lens:pairs-audit` measured all **5,183 adjacent pairs** of the 72 common
  characters (letters, digits, space, `. , ' · - $ % / :`) in 159 s.
  - 1,130 deviate from the sum of advances: −1 px (738), +1 px (355), −2 (34), +2 (2), +3 (1).
  - The +1 pairs (as, st, us, i/l runs) are why the plain sum of advances was not a safe bound.
    Adversarial lines like "ustastus…" wrapped in the first check.
  - Advances were measured between bars, so a pair delta is defined against the same bar context.
    With that, `measureText` = advances + pair deltas is **exact except for the kerning at the two
    line ends**. The 8 G7 strings now predict within 2 px of the simulator; "First customer · 48
    hours" predicts 216 and renders 216. Pairs with characters outside the measured set are counted
    +1 px, so the estimate errs wide.
- **`fitLine`** (`src/lens/fit.ts`): shortens in steps, least lossy first.
  1. **Abbreviate:** `per month` → `/month`, `percent` → `%`, `5 thousand` → `5k`, `minutes` → `min`,
     `customers` → `cust.`, `and` → `&`, `PARAGRAPH` → `PARA`. An abbreviation never changes a
     figure or its unit; an early `month` → `mo` rule rewrote "$30/month" and was removed.
  2. **Drop filler words** (the, very, just …).
  3. **Drop unprotected words** from the end of the longest segment, then trim dangling connectives
     ("…quarter after" → "…quarter").
  4. **Drop whole unprotected segments**, e.g. a topic, to keep the value.
  5. **Notes:** excerpt at a word boundary with `...`, unless that would cut a protected token.
  6. **Last resort:** keep whole protected tokens only; never a split figure.
- **Protected words:** numbers, the word after a number, currency, %, negations (not / no / never /
  n't / without / zero), bounds before a number (up to, over, at least, only), and qualifiers
  (paid / projected / recurring) when their segment states a figure. A sender name in a note is
  kept, and is shortened only if it would take >40 % of the line.
- **Unit tests:** 41 lens tests, including the PRD cases ("did not take 48 hours", "up to 30",
  "paid/recurring") and a 2,000-sentence property test (always fits; never silently loses a
  protected token).
- **Statistics (10,000 dense random lines at 552 px):** the last resort is needed in 0.35 %, and it
  then keeps whole tokens. A char-level hard cut never occurs.
- **Simulator (`npm run lens:fit-check`):** 51 fitted lines (real cues/notes/labels, adversarial
  kerning strings, accented text, random dense sentences) drawn in two-line-tall containers.
  **All 51 render on one line inside 552 px**, and the worst ink−prediction is −1 px. An earlier +8
  outlier did not reproduce: `npm run lens:measure` rendered the same string at exactly the predicted
  512 px in every container, so it was a stale frame. Evidence: `evidence/g9/`.

## Lens layout — verified (G8)
- **Slots:** four one-line text containers, each 552 px wide (12 px side margins) and 28 px tall:

  | Slot | y | Brightness | Role |
  |---|---|---|---|
  | `label` | 136 | 2 | where the fact comes from |
  | `cue` | 164 | 4 | the fact |
  | `mate` | 202 | 3 | teammate line |
  | `status` | 248 | 2 | timing / mic / SIM; captures input |

  The top half of the display is kept clear. Code: `glasses-app/src/lens/layout.ts`.
- **Hierarchy without font sizes:** position, brightness and spacing. The cue → teammate gap
  (38 px) is wider than label → cue (28 px), so the two sources read as separate. When both content
  lines are visible, the focused one is brightened to 4 and the other dimmed to 3.
- **Status line priority:** problems (Mic disconnected / Reconnecting) outrank timing advice, which
  outranks idle "Listening". A simulated service adds a `SIM ·` prefix.
- **Pixel check:** `npm run lens:shots` renders 9 fixtures in the simulator and checks the real
  pixels. Ink must stay inside its own container on one line, no ink may appear outside every slot,
  and the predicted width must be ≥ the ink width. **23/23 slot checks pass.** Frames and the table:
  `evidence/g8/`.
- The first run caught a real bug: the label container overlapped the cue by 2 px. `layoutProblems()`
  now guards against overlaps in unit tests.
- **Not yet done:** the one-glance test with real readers (PRD p.11) is scheduled for G19. Brightness
  levels in the simulator aren't photometric, so the dim levels need a check on hardware.

## Mic audio — measured (G4)
Test: a 14.3 s track made with `say` (speech / 0.8 s breath / speech / 1.2 s pause / speech /
5.0 s silence / speech) was played into **BlackHole 2ch**. The simulator ran with
`--aid coreaudio:BlackHole2ch_UID`, and every frame was logged (`?audiolog=1`). Raw log:
`evidence/g4/frame-log.txt`.

| What | Measured in the simulator |
|---|---|
| Frame size | **3,200 bytes every time** (100 ms of s16le 16 kHz mono) |
| Rate | **10.0 frames/s**, realtime ratio 1.00 |
| Arrival pattern | **Bimodal: ~128 ms and ~64 ms intervals alternate** (median 126 ms, max 132 ms). Normal jitter is up to ~130 ms, so the G6 stall threshold (300 ms) leaves margin. |
| Silence | **Frames keep arriving during silence** (50 consecutive silent frames over the 5 s gap, digital zero = −120 dBFS) |
| Content check | Speech/silence runs matched the track (1.8 / 0.8 / 1.5 / 1.1 / 1.5 / 5.0 / 0.6 s) |
| `speakerRole` | always `unknown` |
| `direction` | always `null` |
| Phone source (`audioControl(true, Phone)`) | Accepted; frames still arrive but are labelled `glasses` and come from the same `--aid` device. **The phone mic can only be checked on hardware.** |

- Start order verified: `audioControl` is called only after `createStartUpPageContainer` resolves
  (enforced in `LensBridge`).
- Repeatable audio: generate speech with `say -o x.aiff "…"`, convert with ffmpeg, then play it into
  BlackHole with `ffmpeg -re -i track.wav -f audiotoolbox -audio_device_index 0 -`. No change to
  system audio settings is needed.

## Audio uplink — verified (G5)
- **Pipeline:** mic → `AudioTimeline` (segment + sample offset) → `AudioUplink` (ordered queue,
  backpressure, bounded loss with reporting) → gateway WebSocket. Frames use the 32-byte header from
  `docs/contract.md`.
- **Simulator run (reference track through BlackHole):** 157 frames, one segment, **0 audio issues**
  at the gateway.
  - **Length check:** session 16,011 ms vs audio timeline 16,061 ms, a **−50 ms** difference
    (requirement ≤100 ms).
  - Lead-in: 361 ms from Start until the first frame.
- **Content check:** ffmpeg `silencedetect` (−50 dB, 0.3 s) on the source track and on the
  gateway's WAV. After aligning the start, **all 4 speech onsets match to 0 ms**, and the speech
  segment lengths are identical (1.77 / 1.45 / 1.34 / 0.59 s). WAV: `evidence/g5/session.wav`.
- **End** waits up to 150 ms for the frame in flight before stopping the mic, so audio up to the
  press isn't cut. `session_end.at_ms` is the time of the press.
- **Loss handling:**
  - The queue holds up to 10 s.
  - Beyond that the oldest audio is dropped and reported as `capture_gap` (`network` if the socket
    was closed, otherwise `queue_overflow`). The report goes out before the next frame, which opens
    a new segment.
  - `seq` is contiguous for everything sent.
  - Covered by `src/audio/uplink.test.ts` and `tests/audio-pipeline.test.ts`.
- **Resync:** if the sample clock lags wall-clock by >1 s for 0.5 s (frames lost without a full
  stall), a new segment starts and the lag is reported as `mic_stalled`. A late burst that catches
  up (BLE batching) doesn't trigger it.

## Capture health — verified (G6)
- **Rule:** silence still produces frames (G4), so missing frames mean a broken capture path, never
  a pause. `CaptureHealth` goes ok → stalled (300 ms without frames, internal only) → broken
  (1.5 s). If no audio ever arrives after Start, it goes straight to broken after 2 s.
- **While broken:**
  - `capture_status broken` is sent once.
  - The lens status line shows **"Mic disconnected" once**.
  - The timeline will open a new segment.
  - The mic is **re-armed every 2 s** through `audioControl(true)`.
- **On the next frame:** `capture_status resumed`, then `capture_gap` (`mic_lost`), then audio on a
  new segment, in that order. If audio never arrived after Start, the lead-in from 0 ms is reported
  as a gap.
- **Network vs mic:** a closed socket with a working mic shows "Reconnecting" (the uplink buffers up
  to 10 s), never "Mic disconnected". Covered by `tests/audio-pipeline.test.ts`.
- **Simulator runs:**
  - **Scenario 7 (frames swallowed for 5 s):** the app reported broken 1.48 s after the fault,
    ahead of the gateway's own stall detector. Gap 18,609–23,640 ms reported, segment 1.
  - **Scenario 8 (`audioControl(false)` behind the app's back):** broken after 1.5 s, and the
    **first automatic re-arm restored audio** with no human action. Gap 41,240–45,037 ms, segment 2.
  - **Whole 55 s session:** 3 segments, **0 continuity issues**, length diff −45 ms, no
    `pause_start` during dead spans.
  - Evidence: `evidence/g6/`.
- Simulator quirk: `audioControl(false)` returned `false` even though it stopped the audio.

## Section demo — recorded (G21)
- `npm run demo` (`tools/demo/record-demo.ts` + `compose.py`) uses the shared harness
  (`tools/harness.ts`, also used by `sim-test`): its own gateway and simulator, with the Mac mic.
- Scenario 11 runs about 41 s: cue and note → tap → double tap → spoken clear → note-only pause →
  mic fault → recovery → End. **10/10 expectations pass.** The last one, after End, is read from
  the gateway's status, because End stops a scenario's timers.
- The clip is 45 s at 1280×720, 670 KB. It holds only lens frames, captured about 10/s through
  `/api/screenshot/glasses`, plus captions and `say` narration (no overlaps).
- In this run, the "Mic disconnected" notice appeared about 2 s after frames stopped (health declares
  the mic broken 1.5 s after the last frame, plus check intervals). The caption says "about 2 s".

## Readability kit — built, not yet run with people (G19)
- `src/lens/glance.ts` lists 8 frames, each with what a reader must say. A unit test checks that every
  required word is still on the *fitted* lens line; for example "did not", "up to" and "13" survive
  the over-long case.
- The frames are rendered through the real lens path in the simulator (`lens:shots -- g19 glance`).
  All slot checks pass: one line each, predicted width ≥ ink (`evidence/g19/fixtures.md`).
- `/readability/` runs the 1 s glance test and scores it by key words. A dry run in the browser
  pane confirmed the random order, the 576 px frames, and that a dropped negation scores as a miss.
- **The human test itself is still to do.** It needs 3 people.

## Simulator harness — verified (G18)
`npm run sim-test` (`tools/sim-test.ts`): it uses or starts Vite, then starts its own fake gateway and
simulator (`?gateway=` points the app at it; only localhost is accepted). It waits until the app logs
`page created` *and* is connected, because input sent before the lens page exists is dropped. Then
it runs `lens:gestures`, `lens:scenarios` and `lens:lifecycle` with `EVIDENCE_DIR`, stops everything,
and scrubs absolute paths from the evidence.
- Two consecutive unattended runs: **gestures 18/18, scenarios 26/26, lifecycle 8/8**, about 97 s each.
- Every scenario step has a glasses screenshot (`NN-tTTTTT-<step>.png`). Each session's `log.txt`
  has the messages, gestures, every lens change (from `dev_lens`) and each expectation's result.
- **Restart gap:** a reload loses about 0–85 ms of audio here. When that is smaller than the frame
  timing jitter, the timeline sees no missing time and no `capture_gap` is sent. The restart is
  still explicit: `session_start` with `resumed: app_restart`, and a new segment. The lifecycle
  check was relaxed from "a gap message is always sent" to that, after a run with a 0 ms loss.

## Session lifecycle — verified (G16)
- **Persistence** (`src/session/persist.ts`): the running session is saved on every change to
  browser localStorage. It is also saved to the host's storage (`setLocalStorage`) at most once a
  second, and at once on foreground exit or abnormal exit. The saved data is the session id,
  start time, audio position and model snapshot. On boot, the newer copy wins. A session that has
  ended or is more than 15 minutes old is not resumed. End clears it.
- **Resume:** same `session_id`, `session_start` with `resumed: app_restart`. The timeline continues
  from the saved end, so the missing span is reported as `app_restarted`. `seq` continues with a
  margin of 50. The model keeps notes but marks every cue stale, since a `cue_clear` may have been
  missed, so the lens starts clean.
- **Foreground:** on exit, save at once. On enter, re-enable `audioControl` and start a new segment.
  If frames stopped, the gap is reported as `app_backgrounded`; if they kept flowing (iOS), there
  is no gap.
- **Abnormal exit** no longer ends the session; it saves it so the next start resumes it. System
  exit (the wearer's choice) still ends it.
- `npm run lens:lifecycle` checks, in the simulator: Start, a cue on the lens, then a forced
  `location.reload()` mid-session. **The same session resumed**, the 84 ms restart gap was
  reported, the lens came back with no stale cue, and audio kept flowing. Then foreground exit and
  enter (sent by dev command, since automation can't send them) gave a new segment with no false
  gap. End and End again gave **one** `session_end` and one session, with no seq or offset issues
  and a length difference of 37 ms. **8/8** (`evidence/g16/`).
- Not testable here: real foreground events from the host, an Android WebView suspension, a real
  abnormal exit, and the host's storage surviving an app restart. Re-check in G20.

## Network loss — verified (G17)
- `GatewayClient` reconnects on any close it didn't ask for, with backoff from 250 ms doubling to a
  2 s cap. The first send on the new socket is `session_start` with the same id and
  `resumed: reconnect`. Then queued dev reports go out, and then audio.
- The uplink keeps the last 2 s of sent frames, counted back from the last send before the drop, and
  resends them with their original `seq`. The fake gateway ignores the duplicates. Frames captured
  during the outage wait in the 10 s queue.
- The lens shows `Reconnecting` (mic problems still win) and keeps what it was showing.
- Late backlog: `SessionModel.receive(m, now, audioMs)` doesn't open a pause more than 2.5 s behind
  the audio clock. It still retires older-turn cues and that pause's cues.
- Scenario `10-network-drop` (`npm run lens:scenarios -- 10`) drops the gateway for 4 s while a judge
  asks a question. **5/5 expects pass:** `Reconnecting` during the drop, the late old-turn cue,
  pause and answer all dropped, then a clean lens and new cues showing normally. The app reconnected
  about 150 ms after the outage ended. Audio had no gap, 20 resent duplicates were ignored, and the
  length difference was under 100 ms. The full suite is now **26/26** (`evidence/g12/report.md`).
- `tests/network-loss.test.ts` runs the same flow in Node, with the real client, uplink and gateway.
- **Harness bug found and fixed:** scenario msg_ids were prefixed per session (`r1:`), so a replay in
  a later session was dropped by the app's msg_id dedupe. Run ids are now unique for the gateway's
  lifetime.

## Page reloads break simulator audio (found in G6)
- After a Vite hot reload inside a running simulator, the page rebuilds and the gateway reconnects,
  and `audioControl(true)` returns true, but **no audio frames arrive**. The simulator's console
  capture also stops.
- **For reliable test runs, restart the simulator after code changes.** Hot reload is fine for
  layout work, not for audio.
- **Update (G16):** a plain `location.reload()` mid-session (`--dev reload`) did *not* lose audio.
  Frames resumed within about 100 ms. The break seems specific to Vite hot reloads.
- This may mirror an Android WebView cold start, where the host's audio binding belongs to the old
  page. G16 must verify that frames actually flow after a reload. Health already catches it: no
  audio after Start leads to broken and re-arm.

## Simulator audio inputs on this Mac
`npx evenhub-simulator --list-audio-input-devices` shows: MacBook Pro Microphone
(`coreaudio:BuiltInMicrophoneDevice`), AirPods Pro (current default), Ifon Microphone, and
**BlackHole 2ch**.
- BlackHole is a virtual loopback device. Playing Adhvik's test recordings into it and starting the
  simulator with `--aid coreaudio:BlackHole2ch_UID` gives **repeatable audio runs** for G4/G18.
- For live demos use `--aid coreaudio:BuiltInMicrophoneDevice` rather than relying on the default.

## Dev loop
```
cd glasses-app
npm run dev          # vite on :5173
npm run sim:auto     # simulator + automation server on :9898
curl -X POST localhost:9898/api/input -H 'Content-Type: application/json' -d '{"action":"click"}'
curl -o frame.png localhost:9898/api/screenshot/glasses
curl localhost:9898/api/console
```
Evidence from the G0 run: `evidence/g0/*.png`.

## Not yet verified
- Hardware envelope for taps (community reports say hardware may use `textEvent`). The adapter reads
  all envelopes either way.
- Foreground and exit events in the simulator. To test in G15/G16.
- Hardware frame cadence, `speakerRole`/`direction` values, and phone-mic audio (simulator measured in G4).
