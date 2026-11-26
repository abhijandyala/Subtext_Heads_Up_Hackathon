# Section 1 — Glasses + gestures (Abhi)

Scope: everything that runs in the Even Hub web app and touches the lens, the mic and the
ring/temple input. **Not in scope (Adhvik):** speech detection, the 1-second pause decision,
transcription, cue choice and cue clearing. The lens *reacts* to his `pause_start`, `cue_*`
events. It never decides a pause or that something was said.

Deadline context: build week Nov 23–29, submission Nov 29 2:59 p.m. ET. Aim to finish this
section by end of Nov 26 so Telegram (section 2) and phone (section 3) have room.

---

## What the research changed (read this first)

Facts from Even's docs, official templates and community hardware notes that shape the cards:

| Fact | Consequence for us |
|---|---|
| The app is a **web page in the Even phone app's WebView**; the lens is driven over BLE through `@evenrealities/even_hub_sdk`. No HTML/CSS on the lens — only pixel-positioned **containers**. | Phone screens (section 3) and the lens are the **same codebase**. Lens layout is coordinates, not CSS. |
| 576×288, monochrome green. **One firmware font**, proportional, **no font size / bold / alignment**. ~27 px line height (~10 lines). Text **brightness 0–4** per container (`textColor`, SDK 0.0.14+). | Visual hierarchy = position + brightness + spacing only. We must measure text width ourselves and never let a line wrap. |
| Max 8 text/list containers per page (older simulator builds rejected >4). Exactly **one** container has `isEventCapture: 1` and receives all input. If that container overflows, firmware scrolls it. | Keep the live page to **≤4 text containers**. Never overflow the capture container. |
| `textContainerUpgrade` is flicker-free, ~83 ms per call on hardware; `rebuildPageContainer` flickers (~165 ms) and loses state. ID **and** name must match exactly or it silently no-ops. "BLE render queue is slow" (official template debounces 120 ms). | Build page once at Start, then only upgrade text. Need a render scheduler with latest-wins coalescing. |
| Characters missing from the firmware font are **silently dropped** (many arrows, some symbols; `…` is uncertain). | Glyph audit + a sanitizer before anything reaches the lens. `·` must be verified. |
| Input: `bridge.onEvenHubEvent`. `CLICK_EVENT = 0` is often **omitted on the wire** (no `eventType`). `DOUBLE_CLICK_EVENT = 3`, `SCROLL_TOP = 1`, `SCROLL_BOTTOM = 2`, `FOREGROUND_ENTER = 4`, `FOREGROUND_EXIT = 5`, `ABNORMAL_EXIT = 6`, `SYSTEM_EXIT = 7`, `LONG_PRESS = 9`, `LONG_PRESS_RELEASE = 10`. Sources disagree whether taps arrive on `sysEvent` (simulator) or `textEvent`/`listEvent` (some hardware reports). Firmware sometimes sends duplicate sys events 50–100 ms apart. Handler "busy guard" drops input while a handler is awaiting. | One input adapter that reads all envelopes, treats missing type as click only when the envelope exists, dedupes, and never awaits. |
| **R1 ring = same gestures as the temple touchpads**, delivered as the same event types with a different source. The simulator has Click / Double Click / Up / Down / long-press buttons. | No ring needed. Our gesture code is ring-agnostic. |
| Even's QA rule: a **double-tap on the root page must call `shutDownPageContainer(1)`** (exit dialog). The exit dialog also **inverts** foreground events. | Conflicts with the PRD's "double tap = recall". Needs a decision — see G15. |
| Mic: `bridge.audioControl(true)` **only after** `createStartUpPageContainer`, permission `g2-microphone` in app.json. PCM **s16le, 16 kHz, mono**, ~100 ms / 3,200 bytes per event (simulator docs). Phone mic also possible (`AudioInputSource.Phone`, `phone-microphone`). | Our capture card measures the real cadence. Phone mic is a fallback for a loud room. |
| Simulator: `--list-audio-input-devices`, `--aid <device>` (use Mac mic), **`--automation-port`** HTTP control: `POST /api/input {action: click|double_click|up|down|long_press|…}`, `GET /api/screenshot/glasses` (576×288 PNG), `GET /api/console`. Input before the startup page is dropped. | We can **script every gesture test** and save lens frames as judge evidence (PRD p.25). |
| Networking: domain must be in the app.json `network` whitelist (full origins) **and** the server must send CORS headers. fetch / XHR / WebSockets supported. No secrets in the bundle. Android may suspend the WebView (WebSocket and audio stop; re-arm on foreground); iOS keeps running when locked. | Audio goes over a WebSocket to a backend we control. Reconnect and re-arm logic is required. |
| Official helper: **`everything-evenhub`** Claude Code plugin (13 skills incl. `font-measurement`, `handle-input`, `simulator-automation`, `background-state`, `sdk-reference`). | Worth installing before G0 (your call — it's a plugin install). |

---

## Order and dependencies

```
A Foundation   G0 → G1 → G2 → G3
B Audio        G4 → G5 → G6
C Lens         G7 → G8 → G9 → G10
D Cue logic    G11 → G12
E Gestures     G13 → G14 → G15
F Lifecycle    G16 → G17
G Proof        G18 → G19 → (G20 if hardware) → G21
```
B can run in parallel with C once G3 exists. D needs G2 + G10. E needs G11.
Rough calendar: **Nov 24–25** A + B · **Nov 25–26** C + D + E · **Nov 26** F + G.

---

## A · Foundation

### G0 · Toolchain and hello lens
**Goal:** A known-good SDK + simulator loop, with the real enum values written down.
**Build**
- Node 22 LTS. `npm i -g @evenrealities/evenhub-simulator @evenrealities/evenhub-cli`.
- Scaffold from the official minimal template (`npx degit even-realities/evenhub-templates/minimal glasses-app`).
- Upgrade `@evenrealities/even_hub_sdk` to the latest version (template pins ^0.0.10; `textColor` and long press need ≥0.0.14). Set `min_sdk_version` to match.
- Open the SDK's `.d.ts` and copy the exact values of `OsEventTypeList`, the event-source enum (temple R / temple L / ring), `AudioInputSource`, `StartUpPageCreateResult` into `docs/sdk-notes.md`.
- Run `npm run dev` + `evenhub-simulator http://localhost:5173 --automation-port 9898`.
**Done when**
- Edited text appears on the simulated lens; Click and Double Click each log a distinct, correctly-named event.
- `curl -X POST localhost:9898/api/input -d '{"action":"click"}'` produces the same log, and `/api/screenshot/glasses` saves a PNG.
- `docs/sdk-notes.md` lists SDK, simulator and CLI versions plus the enum values.

### G1 · Project structure and testable core
**Goal:** Keep all logic that matters testable without the simulator.
**Build**
- Layout: `src/contract/` (event types), `src/session/` (pure state machine, no SDK imports), `src/lens/` (layout, text fitting, render scheduler), `src/input/` (gesture adapter), `src/audio/` (capture + uplink), `src/bridge/` (the only place that imports the SDK), `src/phone/` (DOM UI, minimal for now).
- A `LensBridge` interface (`createPage`, `setText`, `startMic`, `stopMic`, `onEvent`) with a real implementation and a fake for tests.
- Vitest set up. One placeholder test runs.
**Done when:** `npm test` runs in under a few seconds with no simulator open, and swapping the real bridge for the fake bridge is a one-line change.

### G2 · Event contract v0 (with Adhvik)
**Goal:** Agree what each message *means* before choosing the wire format (as both briefs require).
**Build** — `src/contract/events.ts` plus `docs/contract.md` with one sample exchange.
- **Abhi → Adhvik:** `session_start {talk_id, session_id, started_at}`, `audio_chunk {session_id, segment_id, seq, sample_offset, captured_at, pcm}`, `capture_gap {segment_id, from, to, reason}`, `capture_broken {reason}`, `ui_feedback {cue_id, action: dismiss|recall, at}` (never means "spoken"), `teammate_note {note_id, revision, sender, recipient, text}`, `session_end`.
- **Adhvik → Abhi:** `pause_start {pause_id, at}`, `pause_end {pause_id, at}`, `transcript_update {segment_id, text, final, start, end, speaker?}`, `cue_show / cue_update {cue_id, pause_id?, kind: finish|next|recover|answer|timing|handoff, text, label, source_ref, source_revision, turn_id, recipient}`, `cue_clear {cue_id, reason: spoken|stale|superseded}`, `note_spoken {note_id}`.
- Rules written in plain words: who owns pause timing (Adhvik), what makes a cue stale (old talk_id, old source_revision, old turn_id), and that cue IDs are stable across `cue_update`.
**Done when:** Adhvik agrees to the meanings and the one sample exchange (the "48 hours" case). The wire format can still change.

### G3 · Fake gateway and replay scenarios
**Goal:** Build the whole section without Adhvik's service, as his brief and yours both suggest.
**Build**
- Small Node WebSocket server (`tools/fake-gateway/`) that accepts audio chunks, logs stats, and plays a JSONL timeline of `pause_*`, `cue_*`, `transcript_update` and `teammate_note` events.
- Every cue it sends carries `simulated: true`; the lens shows a small "SIM" marker while connected to it.
- Scenario files:
  1. **48 hours:** speech → `pause_start` → `cue_show "First customer · 48 hours"` → speech → `cue_clear spoken`.
  2. **Pause, no AI cue:** teammate note queued during speech → `pause_start` with no cue → note must show.
  3. **Both lines:** AI cue + "Adhvik · Mention the pilot".
  4. **Late update after dismiss:** `cue_update` for a dismissed cue arrives 100 ms after the tap.
  5. **Stale cue:** `cue_show` with an old `turn_id` arrives after a newer one.
  6. **Timing:** "20 s left · move to ask" beside an existing cue.
  7. **Mic loss:** the gateway expects audio and reports when it stops.
**Done when:** the app connects to the fake gateway via an env URL, and `npm run replay -- 1` drives scenario 1 end to end.

---

## B · Audio

### G4 · Mic capture on the glasses
**Goal:** Prove continuous PCM arrives — including during silence — and know its real shape.
**Build**
- Add `g2-microphone` to app.json permissions. Call `audioControl(true)` only after the startup page resolves with result 0.
- Run the simulator with `--list-audio-input-devices` then `--aid <your Mac mic>`.
- Log per-frame byte length, arrival interval, and RMS level; show a tiny live level meter on the phone screen.
**Done when**
- Logs show ~10 frames/s at ~3,200 bytes each (or whatever the real figure is — record it in `sdk-notes.md`).
- During 5 s of silence, frames **keep arriving** with low RMS. This is what lets us tell silence from a dead mic later.
**Watch out:** an older community note claims 10 ms / 40-byte frames; trust only your own measurement.

### G5 · Ordered audio uplink
**Goal:** Every sample reaches the gateway in order, with nothing silently missing.
**Build**
- One WebSocket per session; binary frames with a small header: `session_id, segment_id, seq, sample_offset, captured_at`. `sample_offset` (samples since segment start) is the authoritative audio clock, not wall time.
- Bounded send queue watching `ws.bufferedAmount`. If the queue overflows, drop the oldest **and** send an explicit `capture_gap` — never drop quietly.
- On reconnect, resume with the next `seq`; report the missing range as a gap.
- Dev URLs: `ws://localhost` for the simulator, LAN IP for a phone. Add the production origin to the app.json `network` whitelist later.
**Done when:** the fake gateway writes the received audio to a `.wav`. Its duration matches the session length within 100 ms, and it plays back cleanly (including silent stretches).

### G6 · Capture health and gap reporting
**Goal:** A dead mic is never mistaken for a thoughtful pause (PRD p.9, p.23).
**Build**
- Watchdog on frame arrival: no frame for ~300 ms → `stalled` (internal); none for ~1.5 s → send `capture_broken`, show **"Mic disconnected"** once on the status line.
- On recovery: start a new `segment_id`, send `capture_gap {from, to}`, clear the notice.
- Keep network loss separate: socket down + frames still arriving = "Reconnecting", not "Mic disconnected".
**Done when:** stopping the mic mid-session (e.g. `audioControl(false)` from a debug button, or switching the simulator's input device) shows the notice exactly once, the gateway logs the gap with timestamps, and audio resumes on a new segment.

---

## C · Lens rendering

### G7 · Glyph and width audit
**Goal:** Know exactly which characters render and how wide they are.
**Build**
- Render test strings: `· … – — $ € £ % ° → ' ' " " 0–9 A–Z a–z` and common punctuation. Capture with `/api/screenshot/glasses`.
- Build `glyphs.json`: supported characters plus pixel width each (from screenshots, or the `font-measurement` skill in everything-evenhub).
- `sanitize(text)`: map unsupported characters to safe ones (`…`→`...`, `→`→`>`, curly→straight quotes, `–`→`-`), and never drop a digit or currency sign.
**Done when:** `glyphs.json` exists, and `sanitize` has unit tests proving that no digit, unit or currency symbol is ever lost. Note that the simulator font isn't pixel-identical to hardware; re-check on a device if you get one (G20).

### G8 · Lens layout v1
**Goal:** One glance gives one fact, with the teammate line clearly separate (PRD p.11).
**Build** — a fixed page of **4 text containers**, built once at Start and then updated only with `textContainerUpgrade`:
| Container | Purpose | Brightness | Example |
|---|---|---|---|
| `label` | source / cue kind | dim (2) | `DECK · SLIDE 4` |
| `cue` | main line | full (4) | `First customer · 48 hours` |
| `mate` | teammate line | medium (3) | `Adhvik · Mention the pilot` |
| `status` | timing / status, also the **event-capture** container | dim (2) | `20 s left · move to ask` / `Listening` / `Mic disconnected` |
- Put the lines in the lower part of the display, as the PRD asks, with a gap between `cue` and `mate` so their origins read as separate.
- Each container is exactly one line high. The capture container holds a single line, so it can never overflow and scroll.
**Done when:** a worst-case screenshot (longest label + currency amount + long teammate note + timing label) is saved, and a reader repeats the main fact after one glance. Fix line breaks before considering any other change (PRD p.11).

### G9 · Fit-to-one-line shortening
**Goal:** Nothing wraps, scrolls or loses meaning.
**Build** — `fitLine(text, maxPx)` using `glyphs.json`:
- Never cut or remove numbers, units, currency or negations ("not", "no", "never").
- Shortening order: drop filler words → drop the label part → abbreviate known units (`minutes`→`min`, `per month`→`/month`) → only then truncate, and only teammate notes may end in `...`.
- The full teammate text always stays available for the phone.
**Done when:** a fixture suite passes, including "It did not take 48 hours" (keeps "not"), "$30/month" intact, and the longest realistic teammate note.

### G10 · Render scheduler
**Goal:** Fast, correct lens updates even when events burst.
**Build**
- Per-container "latest wins" slot; one `textContainerUpgrade` in flight at a time; skip writes when text is unchanged.
- Check the boolean result; log and retry once on failure (catches the silent ID/name-mismatch no-op).
- Timestamps for "event received → write resolved".
**Done when:** 20 updates fired in 100 ms end with the correct final state and at most a few writes. The log shows the event→lens latency for the 48-hours scenario (record median and worst case; the PRD says to report only measured numbers).

---

## D · Cue logic

### G11 · Session and cue state model
**Goal:** One pure, tested module decides what the lens shows.
**Build** (in `src/session/`, no SDK imports):
- Session: `idle → armed (Start) → live (first meaningful speech, signalled by the gateway) → ended`. No pause cues before `live` (PRD p.9).
- Pause: `pause_id`, start/end, the cues shown in it, the cues dismissed in it.
- Cue record: `cue_id, kind, text, label, source_ref, source_revision, turn_id, origin: ai|teammate|timing|handoff, sender?`, state `pending | shown | dismissed | recalled | cleared | stale`.
- Teammate note record: `note_id, revision, sender, text, delivery: queued|shown|dismissed|spoken`.
- Output: a `LensView {label, cue, mate, status, focus}` derived from state. The renderer only draws that view.
**Done when:** the model compiles and the view is fully derivable from state (no hidden render-side state).

### G12 · Cue rules
**Goal:** Implement the PRD's display rules exactly.
**Build** — rules, each with a unit test:
1. AI cues prepared during speech wait; they show at `pause_start`.
2. A shown cue stays through unrelated speech; only `cue_clear` (spoken / stale / superseded) or the wearer removes it (PRD p.10).
3. Stale guard: ignore cues whose `talk_id`, `source_revision` or `turn_id` is older than the current one, so a late answer can't replace a newer cue (PRD p.20, p.23).
4. A cue dismissed in this pause stays hidden for the rest of this pause, even if `cue_update` arrives (PRD p.10, brief p.2).
5. A later pause may re-show the idea; identical repeated prompts need a cooldown (start at 30 s).
6. Teammate notes: queued during speech, shown at the next pause, shown **even if there is no AI cue**. A note arriving during a pause fills `mate` without touching `cue`. Dedupe by `note_id`; newest revision wins (PRD p.16).
7. Timing / handoff cues go on `status` beside the existing cue, never replacing it (PRD p.17).
8. `note_spoken` from Adhvik clears the teammate line; until then it stays attributed to its sender.
**Done when:** scenarios 1–6 from G3 pass as unit tests **and** in the simulator via replay.

---

## E · Gestures

### G13 · Input adapter
**Goal:** Turn messy SDK envelopes into clean intents.
**Build**
- Read `sysEvent`, `textEvent` and `listEvent`. Use the template's `eventTypeOf` pattern: a missing `eventType` counts as click **only if that envelope exists**. Check double-click before click.
- Normalize to `tap | double_tap | swipe_up | swipe_down | long_press | long_release | fg_enter | fg_exit | system_exit | abnormal_exit`, keeping the source (temple R/L, ring) for logs.
- Drop exact duplicates within ~100 ms (firmware duplicate quirk).
- The handler never awaits; it pushes into the state model and returns.
- Measure whether a double tap is preceded by a separate click event, in the simulator now and on hardware if available. This decides G14's design.
**Done when:** an automation script sends every `/api/input` action and asserts the normalized intent for each. The click-before-double behaviour is recorded in `sdk-notes.md`.

### G14 · Focus, dismiss and recall
**Goal:** The two-gesture model from PRD p.12 and brief p.2.
**Build**
- Focus order: AI cue first, then the teammate line. A faint marker (e.g. a leading `›` if the glyph exists, otherwise a brightness change) shows which line is focused.
- **Single tap:** hide the focused line immediately and move focus to the other line. Send `ui_feedback dismiss`; this never marks the cue as spoken.
- **Double tap:** recall the last manually hidden cue, with its source label, if it is still relevant. "Relevant" means not cleared as spoken, its source not removed, and still the current talk. A stale factual cue returns as its updated version or with an "updated" label. Never revive a removed source.
- **One intent:** if G13 found that a double tap emits a click first, apply the click immediately but roll it back when the double arrives within the measured window, so a double tap can never dismiss two items first.
- Swipes and long press are not used during the live session (long press may be taken by the system menu).
**Done when:** the PRD's pass condition runs as an automated simulator script, with screenshots after each step:
1. Both lines visible → tap → teammate line remains.
2. Double tap → AI cue returns.
3. `cue_clear spoken` → AI cue clears.
4. Dismiss at 1.2 s, late `cue_update` → still hidden at 1.3 s.

### G15 · Exit path and the double-tap conflict
**Goal:** Resolve the conflict between PRD "double tap = recall" and Even's QA rule "root-page double tap = exit dialog".
**Options**
- **(a) Recommended for the hackathon:** double tap = recall only while a session is live. Exit during a live session goes through the system contextual menu's Close or End on the phone. On the idle and ended screens, double tap opens the exit dialog `shutDownPageContainer(1)` as Even expects.
- **(b) Store-safe:** keep double tap = exit everywhere and move recall to swipe up. This departs from the PRD and from Abhi's brief.
**Build**
- Implement the chosen option.
- Arm an "exiting" flag synchronously before `shutDownPageContainer(1)`, because the dialog inverts the foreground events: `FOREGROUND_ENTER` while the dialog shows, `FOREGROUND_EXIT` on "No", `SYSTEM_EXIT` on "Yes".
**Done when:** the decision is written in the README's known limits, and exit works from idle, live and ended without stuck audio.

---

## F · Lifecycle and resilience

### G16 · Session lifecycle on the lens
**Goal:** Start, live, interruption and End all behave predictably (PRD p.9).
**Build**
- **Start** (minimal phone button for now): build the page → start the mic → open the uplink → status shows `Listening`. The clock starts at Start.
- **End:** stop the mic → finish the uplink → status shows `Ended · review on phone`. A second End returns the same session and never restarts audio (PRD p.21).
- **`FOREGROUND_EXIT`:** mark a gap. **`FOREGROUND_ENTER`:** re-enable `audioControl`, recheck frames, start a new segment.
- **Abnormal exit and Android WebView suspension:** treat as a cold start. Persist `session_id` and state with `bridge.setLocalStorage` (browser localStorage is wiped on restart).
- **Exit:** clean up the mic, socket and subscription.
**Done when:** Start → speak → End → End again gives one session and one audio stream. A forced reload mid-session recovers the session ID and shows a gap instead of a fake continuation. Note that the simulator may not emit every lifecycle event; list what you couldn't test.

### G17 · Network loss and late cues
**Goal:** Never show an old answer as if it were needed now (PRD p.23 acceptance case).
**Build**
- Reconnect with backoff. Status shows `Reconnecting` (distinct from `Mic disconnected`).
- Audio during the outage: buffer up to ~10 s and resend with original `seq`. Beyond that, report a gap.
- Cues that arrive after reconnect for a pause or turn that has already ended are dropped and logged, not displayed.
**Done when:** killing the fake gateway mid-question and restoring it after the answer leaves the lens clean, with no stale cue shown and the gap logged.

---

## G · Proof

### G18 · Automated simulator test harness
**Goal:** One command produces evidence a judge can inspect (PRD p.25 asks for saved simulator frames).
**Build** — `npm run sim-test`:
1. Launch the simulator with `--automation-port` and wait for ready (poll `/api/console` for the startup log; input sent earlier is dropped).
2. Run each replay scenario and send gestures through `/api/input`.
3. Save `/api/screenshot/glasses` after every step to `evidence/<scenario>/NN.png`, plus a log.
**Done when:** all scenarios run unattended and pass. The evidence folder is ready to link from the README.

### G19 · Readability pass
**Goal:** Real people can read the lens at a glance.
**Build**
- Show worst-case frames to 3 people at real lens scale for about 1 s each. Ask them to repeat the fact.
- Adjust in this order: line breaks / wording → spacing → brightness levels.
**Done when:** all three repeat the main fact and the teammate's name. Record the results in the README as a small, honest test.

### G20 · Hardware check (only if a G2 is available)
**Goal:** Turn simulator assumptions into measured facts.
**Build**
- Sideload with `evenhub qr --url http://<LAN-IP>:5173`. This needs Developer Mode, and the Wi-Fi must not isolate clients.
- Confirm:
  - which envelope carries taps
  - ring vs temple source values
  - click-before-double behaviour
  - real frame cadence
  - `textContainerUpgrade` latency
  - glyphs
  - mic quality across a room
  - behaviour with the phone locked
**Done when:** `sdk-notes.md` has a hardware table. Anything not measured is listed as "not tested on hardware" in the README.

### G21 · Section demo (brief p.2, minus live Telegram)
**Goal:** A short recording proving the half works on its own.
**Build** — In the simulator, using the live Mac mic and the fake gateway:
1. Sample cue plus a teammate note, both visible.
2. Tap to dismiss one line, then double tap to recall it.
3. Pause with no AI cue, and the teammate note still shows.
4. Mic disconnect notice.
5. Clean End.

Label the AI cue as simulated on screen and in narration. A real Telegram note replaces the replayed one once section 2 lands.
**Done when:** a ≤60 s clip is saved, matching what the brief asks for.

---

## Open decisions for Abhi
1. ~~**G15:** keep double tap = recall (option a), or follow Even's store rule (option b)?~~ **Decided Nov 26: option (a).**
2. **Hardware:** is a physical G2 available this week? If not, G20 is skipped and the demo says "official simulator, live Mac audio".
3. **Mic source:** glasses mic by default; is the phone mic (`AudioInputSource.Phone`) worth a toggle for loud rooms?
4. **Plugin:** install Even's `everything-evenhub` Claude Code plugin before G0?

## Sources
- Even Hub docs: [overview](https://hub.evenrealities.com/docs/get-started/overview), [first app](https://hub.evenrealities.com/docs/get-started/quickstart/first-app), [display](https://hub.evenrealities.com/docs/build/display), [device APIs](https://hub.evenrealities.com/docs/build/device-apis), [page lifecycle](https://hub.evenrealities.com/docs/build/page-lifecycle), [background lifecycle](https://hub.evenrealities.com/docs/build/background-lifecycle), [networking](https://hub.evenrealities.com/docs/build/networking), [simulator](https://hub.evenrealities.com/docs/test/simulator), [packaging](https://hub.evenrealities.com/docs/ship/packaging), [CLI](https://hub.evenrealities.com/docs/cli/index), [glossary](https://hub.evenrealities.com/docs/reference/glossary)
- Official repos: [evenhub-templates](https://github.com/even-realities/evenhub-templates), [everything-evenhub](https://github.com/even-realities/everything-evenhub)
- Community (verify before relying on): [even-g2-notes](https://github.com/nickustinov/even-g2-notes), [Zenn SDK feature notes](https://zenn.dev/bigdra/articles/eveng2-sdk-features?locale=en), [Nervegna review + tutorial](https://nervegna.substack.com/p/living-with-and-building-for-the), [awesome-even-realities-g2](https://github.com/pangoleen/awesome-even-realities-g2)
