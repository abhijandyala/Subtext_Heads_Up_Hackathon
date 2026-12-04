# Subtext on Rokid Glasses: which build path

Decision document for the Rokid Glasses Hackathon (final submission **December 17, 2026, 11:59 PM ET**). Written December 4, 2026, from [aiui-notes.md](aiui-notes.md); every Rokid fact below is cited there with its doc page. **Status: approved by Abhi on December 4, 2026: path A, with B kept as the fallback. Step 1 finished December 4: the hello-lens skeleton runs in AIUI Studio's simulator. Step 2 finished December 4: every cue type is drawn on the Rokid lens and driven by the temple controls, in aix preview and in Studio's simulator.**

## What has to happen, in any path

A student pitches with the glasses on. Our speech service hears the pitch (and the judges), our cue engine decides what to show at each pause, and the lens shows one short cue. The student taps to hide it and double taps to bring it back. The phone app handles setup (the deck, the talk, the teammates) exactly as it does today.

What already exists and carries over unchanged:
- **speech-service**: WebSocket session, binary audio frames (32-byte header + PCM s16le 16 kHz mono), Deepgram nova-3 streaming with keyterms, cue engine (NEXT, ANSWER, CHECK, BACK TO, TIME), review.
- **notes-service**: talks, decks, teammates, Telegram notes.
- **glasses-app phone web app**: setup screens, review screens, and **Rehearse mode** (`bridge/browser-mic.ts`), which records the phone or laptop's own mic and sends it "in the glasses' format, 16 kHz mono PCM s16le, so the speech service can't tell the difference".
- **Session logic**: `session/derive.ts` (state to lens view), `LensView`, dismiss, recall and the exit flow, all independent of the device.

What's new for Rokid in every path: an **AIUI agent** (an immersive full-screen page, `_blank`) that draws the cues and reads taps, plus the backend deployed somewhere the glasses can reach (**the Railway "subtext" project**; no LAN access). (aiui-notes: Basics, Q2, Q3, Q4)

## The three paths

### (A) The agent records the mic and draws the cues

The cue page opens the glasses' microphone, streams audio up a `wss://` WebSocket to our speech service, and gets cues back on the same socket to draw.

**What works (from the docs):**
- **Mic:** `wx.media.getRecorderManager().start()` gives **raw PCM, 16 kHz, mono, 250 ms chunks** by default. That's our wire format, so we only add our 32-byte header. Permission is `RECORD_AUDIO`. Capture works in the `_blank` full-screen target. (Q1)
- **Network:** `wx.connectSocket({ url: 'wss://…', header: { Authorization } })` keeps a two-way socket open for the life of the page. With no Wi-Fi, requests **automatically go through the phone** (Hi Rokid over Bluetooth). (Q2)
- **Display and input:** `<text>` lines + `setData`, 480 × 352, green opacity steps; `Enter` (tap), `GlobalHook` (temple button), arrows, `Backspace`. (Q3, Q4)
- Rokid's own `realtime-voice-intelligence` sample does live mic capture (far-field by default) in a page. That's proof the pattern is intended. (Q4)

**Unknown:**
- Whether a **WebSocket** (not just `fetch`) is routed through the phone with Wi-Fi off. (Q2)
- **Judge pickup:** the default `wearer` mic mode favours the wearer. `far-field` is documented on `getUserMedia`, not on the wx recorder; the fallback is `MediaRecorder` with WAV or Opus. (Q1)
- The PCM bit depth (s16 is very likely: 8,000 bytes per 250 ms).
- End-to-end delay over Bluetooth and the phone, and battery over a pitch.

**Effort:** about **4–5 days**: the agent page and input (2), the audio uplink and socket (1), deploy and integration (1), on-device tuning (1).

**Risk before December 17:**
- **Medium.** Everything is documented, but the two biggest unknowns (sockets over the phone route, judge pickup) only show up on real glasses.
- If the glasses arrive late (expected around December 8–13), there's little time to tune.
- If the WebSocket fails over the phone route, Wi-Fi on the glasses is the workaround.

### (B) The phone records the mic, the agent only draws cues

The phone runs our web app's Rehearse-mode capture and streams audio to the speech service. The Rokid agent opens its own WebSocket just to **receive** cues for the same talk and draw them.

**What works:**
- **The audio side already exists and is tested:** `bridge/browser-mic.ts` captures and downsamples to 16 kHz s16le, and the speech service accepts it.
- **The agent is simpler:** no microphone, no `RECORD_AUDIO`, only a receive socket, `setData` and taps.
- The phone mic is a known quantity, and it can be held or placed near the judges.

**Unknown and new work:**
- **The speech service must send one talk's cues to a second connection.** Today one session socket carries audio up and cues down. We'd need a "display" subscriber that joins by talk ID, plus pairing between the phone tab and the agent (a code or a talk link).
- **Phone browser limits:** a phone web page's mic generally **stops when the screen locks or the tab goes to the background** (iOS Safari in particular). The student would have to keep the phone awake and unlocked on the table during the pitch.
- Taps on the glasses must travel back to the phone's session (dismiss and recall are session state), which needs another message type, or the agent applies them locally.

**Effort:** about **4 days**: agent page and input (2, same as A), the server change to fan out cues and handle pairing (1), the tap round-trip and phone keep-awake (1).

**Risk before December 17:**
- **Medium–low technically** (no unknown Rokid audio APIs), but **weak as a product and a demo**. The hackathon video must show "the core workflow on Rokid Glasses", and "keep your phone unlocked on the table" undercuts it.
- It doesn't use Rokid's glasses mic, which Rokid's judges will notice.

### (C) The Agora voice agent handles audio

Audio goes through Agora's voice-agent product. Weiqi mentioned it at the workshop for "audio input/output".

**What works:**
- **Nothing documented:** Agora appears **nowhere** in the AIUI docs. (Q1)
- The only reference is the workshop remark and an Agora hackathon event in Seoul on December 6.

**Unknown:** everything. How an AIUI agent connects to Agora, the audio format, whether our Deepgram cue engine can sit behind it, accounts, pricing, and latency.

**Effort:** unknown. Likely **5+ days** of learning a new SDK, plus an Agora account.

**Risk before December 17:** **high.** A new third-party dependency with no docs in our hands, 13 days out. It would also replace a speech pipeline (Deepgram + keyterms + our endpointing) that already works.

## Comparison

| | A: agent records mic | B: phone records mic | C: Agora |
|---|---|---|---|
| Uses the glasses' mic | **Yes** | No | Yes (via Agora) |
| Rokid APIs documented | **Yes** (Q1–Q4) | Yes (display only) | **No** |
| Reuses our speech pipeline | **Yes, unchanged** | Yes, plus a cue fan-out | Probably not |
| New server work | Deploy only | Fan-out, pairing, tap relay | Unknown |
| Phone must stay unlocked | No | **Yes** | No |
| Hears judges | To test (`far-field`) | Yes, if the phone is near them | Unknown |
| Effort | about 4–5 days | about 4 days | 5+ days, unknown |
| Risk | Medium (device unknowns) | Medium–low tech, weak demo | High |
| Demo story | **"Just wear the glasses"** | "Glasses + phone on the table" | Unclear |

## Recommendation

**Path A, with B kept as a fallback.**

- A is the product we're pitching: wear the glasses, pitch, and cues appear. Every API it needs is in Rokid's docs, the audio arrives in the exact format our backend already takes, and Rokid's own `realtime-voice-intelligence` sample shows live mic capture in a page.
- B's audio half already exists (Rehearse mode). If A's mic or socket fails on the device, we can switch the audio source to the phone with about a day of server work (the cue fan-out) and still ship on December 17.
- C is dropped unless Weiqi replies with a strong reason.

Built so the switch is cheap: the agent's **display and input** code is the same in A and B. Only "where audio comes from" differs. So Step 2 is identical either way.

## Exact open questions

To answer on the real glasses (marked ★ = blocks path A):

1. ★ With the glasses' Wi-Fi **off**, does `wx.connectSocket('wss://…railway.app')` open and stay open through Hi Rokid? Does `navigator.connection.transport` say `proxy`? (Q2)
2. ★ Does `getRecorderManager().start({ format: 'pcm' })` give **8,000-byte** chunks every 250 ms (s16, 16 kHz, mono)? (Q1)
3. ★ Can a judge's question from about 3 m away be transcribed? Compare the wx recorder (default mode) with `getUserMedia({ audio: { microphoneMode: 'far-field' } })` → `MediaRecorder` WAV. (Q1)
4. End-to-end delay: pause → cue visible, over the phone route versus glasses Wi-Fi. Target under 1.5 s. (Q2, Q3)
5. What `event.code` do a tap, a fast double tap, a forward and a back swipe, and the function key produce? Does `preventDefault()` stop the defaults in `_blank`? (Q4) **Simulator answer (December 4):** `GlobalHook` first, then tap = `Enter`, double tap = `Backspace`, forward = `ArrowDown`, back = `ArrowUp`; `preventDefault()` on `Backspace` keeps the app open. Still to confirm on the glasses, plus the function key. (aiui-notes: Studio simulator) **Step 2:** the full cue page is built on this mapping and behaves identically in aix preview and Studio; `preventDefault()` on `Enter`, the arrows and `Backspace` works in both.
6. Does `onVoiceWakeup` + `preventDefault()` keep Rokid's assistant off the cue page? (Q4) **Step 2:** built (`WAKE_GUARD`), as the Events docs page describes, for voice and touch wake. Untested: neither aix preview nor our Studio run triggered a wake.
7. Readability of 24 px monospace and 13 px labels at 30° FOV and 1500 nits; characters per line. (Q3) **Step 2:** characters per line measured in aix preview and Studio (identical fonts): 31 for the 24 px cue, about 63 digits / 81 sentence characters for 13 px, 71 for 15 px (aiui-notes Q3). Readability and the device's own fonts still need the glasses.
8. Battery drain over a 5-minute pitch with mic + socket + screen on.
9. Install route: does Studio import → Package and Save → Hi Rokid "Update glasses resource" deliver our agent? Does `aix install` over ADB work, and with which cable? (Debug and ship) **Half answered:** the Studio GitHub import works once the account is linked to Hi Rokid (and in 中文 mode, for a branch-plus-folder link); `aix pack` makes a 13.90 KB, 13-file package. The sync to the glasses is untested.

To ask Rokid (already in the email to Weiqi on December 4, no reply as of the end of December 4): mic format and rate, streaming to our own server versus Agora, lens update latency, touch events, a 5-pin dev cable, and the "新建智能体失败" error. **That last one is solved:** the account wasn't linked to Hi Rokid (aiui-notes: Debug and ship).

## Step 1 result (December 4, 2026)

- **Hello-lens skeleton:** `glasses-rokid/` (commits 2d69721, 592ffa1). `aix check` 0 diagnostics, 10 unit tests pass, runs in `aix preview --dev`, packs to a 3.78 KB `subtext.aix`.
- **AIUI Studio:** imported from GitHub and **runs in Studio's simulator**. Tap hides the cue, double tap brings it back and keeps the app open, and a double tap on a showing cue exits. Two blockers were found and worked around: the account had to be linked to Hi Rokid, and Studio's English mode breaks branch-plus-folder GitHub imports (import in 中文). (aiui-notes: Debug and ship; Studio simulator)
- **Key mapping corrected:** a Rokid double tap arrives as `Backspace`, and `GlobalHook` comes before every gesture, so it can't be our recall. `lib/taps.ts` follows this now.
- **Weiqi:** no reply yet. Sihan (loan glasses): no agreement or tracking yet.

Step 2 already has its skeleton, page, input and Studio import from Step 1. What's left is below.

## Step 2: the first real lens in the simulator

**Goal:** every cue type Subtext can show, drawn correctly on the Rokid lens and driven by temple controls, in `aix preview` and in Studio's simulator. **No microphone, no server, no glasses.** Changes only `glasses-rokid/` (plus a doc note).

1. **Lens view model.** Add `glasses-rokid/lib/view.ts` with the same `LensView` shape as `glasses-app/src/lens/view.ts` (`label`, `cue`, `mate`, `status`, `focus`, `sim`). Copy it rather than import it: AIUI can't reach outside the agent folder, and our `.ts` must avoid mixed type/value imports.
2. **Lens lines.** Add `glasses-rokid/lib/lines.ts`: a pure function from `LensView` to the page's lines (label, cue, teammate, status), each with its opacity step (100/60/40 %) and a `check` flag for the CHECK outline. Unit-test it for NEXT, ANSWER, CHECK, BACK TO, TIME, teammate note, Listening and empty.
3. **Demo script.** Add `glasses-rokid/lib/demo.ts` with the frames from `glasses-app/src/lens/fixtures.ts` (`LENS_FIXTURES`) and `glance.ts` (`GLANCE_FRAMES`), in order: NEXT → ANSWER → CHECK → BACK TO → TIME → teammate note → Listening.
4. **Cue page.** Draw the label, cue, teammate and status lines from `setData`; CHECK gets a 1 px green border; each line is one line with an ellipsis. In demo mode, **Swipe forward (`ArrowDown`) / Swipe backward (`ArrowUp`)** step through the demo frames, with `preventDefault()`.
5. **Layout height.** Try anchoring the block to the bottom of 640 px (the simulator's height) versus 352 px (the docs' `_blank` canvas). Keep both behind one constant and pick on the glasses in Step 6. Keep the top of the view clear either way.
6. **Input.** Keep `lib/taps.ts` as tested: `Enter` hides, `Backspace` on a hidden cue shows it, `Backspace` on a showing cue exits, `GlobalHook` swallowed. A new cue arriving makes the lens visible again, as on G2. Add `onVoiceWakeup` + `preventDefault()` so "Hi Rokid" doesn't cover the cues (to confirm on the device).
7. **Debug line.** Keep `key <code>` but behind a `DEBUG` constant, on for now, off for the demo video.
8. **Checks.** `npm test`, `npm run check` (0 diagnostics), `npm run preview` (screenshot each cue type at 480 × 352 and 480 × 640), `npm run pack`.
9. **Studio check.** Push, re-import from GitHub (Studio in 中文 for the import), pick "page-Subtext", and step through every frame with the Temple Controls. Screenshot each one into `docs/rokid/shots/step2/`.
10. **Notes.** Add what we learn to `aiui-notes.md`, and commit and push to `abhijandyala`.

**Done when:** all seven cue types show correctly in Studio's simulator, tap, double tap and swipes behave as above, and every check passes.

## Step 2 result (December 4, 2026)

**What works, in aix preview and in AIUI Studio's simulator alike:**
- **The cue page** (`glasses-rokid/pages/cue/index.ink`) draws label, cue, teammate and status lines in Rokid green at 100 / 60 / 40 %, anchored to the bottom of the page (`100vh`), with the top clear.
- **26 demo frames** (`lib/demo.ts`) cover every cue type and status: NEXT, ANSWER (with and without a figure), CHECK (2 px highlight card), BACK TO, TIME, Time up, teammate notes (with G2's focus swap), note-only, Listening, the four before-Start and during-pitch states, worst-case, too-long, negation, SKIPPED, YOUR ANSWER, HANDOFF, SIM, and Ended.
- **Swipes** step through the frames, stopping at both ends. **Tap** hides the line in focus (cue, then note), with a dim "1 hidden" marker. **Double tap** brings lines back one at a time, undoing a tap from the previous 350 ms first. With nothing to bring back, it flashes the status line and never closes Subtext mid-pitch. **Double tap before Start or on Ended** closes Subtext.
- **Text fitting** (`lib/fit.ts`, a port of G2's) keeps numbers, "not" and "up to". Labels are always "KIND · REF".
- **Voice and touch wake** are blocked on the cue page (`WAKE_GUARD`); this is untested.
- **Checks:** **69 tests** pass, `aix check` reports 0 diagnostics, and `aix pack` makes **subtext.aix, 13.90 KB, 13 files** (no tests, README, `.gitignore` or `.DS_Store`).
- **Screenshots:** `docs/rokid/shots/step2/preview/` (26), `studio/` (26), `height-352/` and `height-640/`.

**Decisions Abhi made** (all the recommended options; [step2-lens-spec.md](step2-lens-spec.md)):
1. Long lines are shortened in code, like G2, with CSS "…" as the safety net.
2. A double tap never closes Subtext mid-pitch.
3. One tap hides one line (cue first).
4. CHECK uses Rokid's highlight card.
5. The status line is 13 px.
6. The demo includes the rarer cue types.

After the review:
- Labels are always "KIND · REF".
- A "N hidden" marker shows while lines are hidden.
- A double tap with nothing to bring back flashes the status line.
- A double tap before Start closes Subtext (as on G2).
- The faint label and status stay as they are until the glasses.

**Learned on the way** (aiui-notes):
- The account has to be linked to Hi Rokid before Studio works.
- Studio's English mode breaks GitHub branch-plus-folder imports.
- Studio draws the page at 480 × 352 inside a 640 px frame.
- Ink draws nested `<text>` elements on top of each other.
- Ink shrinks a too-tall block to fit the screen.
- The preview repaints about once a second.
- Chrome blocks aiui-global from posting to localhost.

**Still unknown until the glasses arrive:** the real key codes and the function key; whether `preventDefault()` on `Backspace` and the wake guard hold on the device; the device's fonts and characters per line; readability of the 13 px / 40 % lines at 30° and 1500 nits; where a page sits on the real lens and its height; and the install route to the glasses.

## Step 3: the backend on Railway "subtext"

**Goal:** speech-service reachable over `https://` and `wss://` from the internet, so the glasses (through the phone) can stream to it in Step 4. Railway project **"subtext"** (id `5eeff2c5-139a-45ce-a301-df9eababe595`, environment `production`). **Nothing is deployed without Abhi's explicit OK, and nothing ever goes to the "speaknow" project.**

What speech-service is today (from the code): a Node HTTP server plus a WebSocket server on the same port (`PORT`, default 8787), started with `npm start` (`tsx src/main.ts`). Routes: `GET /health`, `GET /v0/talks/:id`, `POST /v0/messages`, `POST /v0/voice-correction`, and the WebSocket (`/session` for audio and cues, `/prep` for notes-service). It reads `DEEPGRAM_API_KEY`, `OPENAI_API_KEY` (or the Anthropic keys), `AI_PROVIDER`, `SEMANTIC` and `STATE_DIR`. **It has no authentication.**

1. **Add an access token (code change in `speech-service/`, needs Abhi's OK to touch it).** A public URL with no auth would let anyone stream audio and spend our Deepgram and OpenAI credit. If `SUBTEXT_TOKEN` is set, require it on the WebSocket upgrade (`Authorization: Bearer …`, which `wx.connectSocket` can send, with a `?token=` fallback) and on the `/v0/*` routes. Leave `/health` open. Unset keeps today's local behaviour. Add tests.
2. **Decide state storage.** `.state` (point IDs, model extractions) is lost on every Railway redeploy. Either use `STATE_DIR=off` for the hackathon, or attach a Railway volume at `/data` and set `STATE_DIR=/data`. Recommendation: a volume, so a prepared talk survives a redeploy.
3. **Decide notes-service.** The phone setup flow (talks, decks, teammates, Telegram) needs notes-service, which calls speech-service at `NOTES_PREP_URL` (default `ws://localhost:8787/prep`). For the Rokid demo: run notes-service on the laptop pointed at the Railway URL, or deploy it as a second Railway service in "subtext". Recommendation: a second service, so the demo doesn't depend on the laptop.
4. **Relink the Railway CLI first.** This folder is linked to "speaknow". Run `railway link` and choose project **subtext**, environment **production**, then confirm with `railway status` that it says `subtext` before any other Railway command.
5. **Create the service** in "subtext" with root directory `speech-service`, start command `npm start`, and Node 22 or later. Railway provides `PORT`.
6. **Variables.** Check (names only, never values) that the "subtext" variables are present: `DEEPGRAM_API_KEY`, `OPENAI_API_KEY`, plus `TELEGRAM_BOT_TOKEN` for notes-service. Abhi adds `SUBTEXT_TOKEN` in Railway, the same way as the other keys. I never type keys into Railway.
7. **Ask Abhi for the OK, then deploy** (`railway up` from `speech-service/`, or a GitHub deploy of branch `abhijandyala`) and generate a public domain (`railway domain`).
8. **Smoke test from the laptop:** `GET https://<domain>/health` shows `stt: deepgram` and the AI provider. Then point the G2 phone app's Rehearse mode at it (`VITE_GATEWAY_URL=wss://<domain>/session`) and speak one pause to get a real cue back. Note the latency.
9. **Record it:** the domain (not the token) goes in `build-path.md` and memory. The token for the glasses goes in a git-ignored `glasses-rokid/config.local.ts`. **Changed after Step 2:** a git-ignored file is **not** in a Studio GitHub import (Studio downloads the branch from GitHub). So to try the socket in Studio's simulator, import from the local folder instead, or `aix install` over ADB. Never commit the token to make the GitHub import work.
10. **Costs:** after the smoke test, check usage in Deepgram and OpenAI so a stuck session can't run up a bill unnoticed.

**Done when:** `/health` answers over HTTPS, a `wss://…/session` without the token is refused, and with the token a spoken pause gets a cue back.

After Step 3: Step 4 wires A's mic (`getRecorderManager`, 16 kHz PCM) and the `wss://` socket into the cue page.
