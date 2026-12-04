# Subtext on Rokid Glasses: which build path

Decision document for the Rokid Glasses Hackathon (final submission **December 17, 2026, 11:59 PM ET**). Written December 4, 2026, from [aiui-notes.md](aiui-notes.md); every Rokid fact below is cited there with its doc page. **Status: approved by Abhi on December 4, 2026: path A, with B kept as the fallback.**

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
5. What `event.code` do a tap, a fast double tap, a forward and a back swipe, and the function key produce? Does `preventDefault()` stop the defaults in `_blank`? (Q4)
6. Does `onVoiceWakeup` + `preventDefault()` keep Rokid's assistant off the cue page? (Q4)
7. Readability of 24 px monospace and 13 px labels at 30° FOV and 1500 nits; characters per line. (Q3)
8. Battery drain over a 5-minute pitch with mic + socket + screen on.
9. Install route: does Studio import → Package and Save → Hi Rokid "Update glasses resource" deliver our agent? Does `aix install` over ADB work, and with which cable? (Debug and ship)

To ask Rokid (already in the email to Weiqi on December 4, no reply yet): mic format and rate, streaming to our own server versus Agora, lens update latency, touch events, a 5-pin dev cable, and the "新建智能体失败" error.

## What Step 2 builds: first lens in the simulator

Same for A and B. **No microphone, no server, no glasses yet.**

1. **`glasses-rokid/`**, a new AIUI project in the repo, scaffolded with `npm create @yodaos-pkg/aiui-agent`. It contains `AGENTS.md` (name "Subtext", what it does), `app.json` (one page `pages/cue/index`, `permissions: ["INTERNET", "RECORD_AUDIO"]`), and `app.js`.
2. **The cue page** (`pages/cue/index.ink`), styled per Q3: label, cue, teammate and status lines anchored to the bottom of 480 × 352; `#40ff5e` at 100/60/40%; CHECK with a green outline; one line each with an ellipsis.
3. **A built-in demo script** that steps through real cues from our G2 fixtures (`lens/glance.ts`): NEXT → ANSWER → CHECK → BACK TO → TIME → teammate note → Listening. Fed through `setData`, so we can see every cue type.
4. **Input per Q4:** `Enter` = hide; two `Enter`s within about 350 ms = recall (instant hide, undone on the second tap); `GlobalHook` = recall; arrows and `Backspace` intercepted. A small on-lens debug line shows the last `event.code`.
5. **Checked locally:** `aix check`, `aix preview --dev` in a browser at 480 × 352, and `aix pack` → `subtext.aix`. Plus unit tests for the key-to-intent mapping and the double-tap timing (pure TypeScript, like `input/adapter.test.ts`).
6. **Hand-off:** exact steps for you to **import** `glasses-rokid/` into AIUI Studio Global (Import from local folder, or GitHub) and try it in Studio's simulator with its temple buttons. Nothing is uploaded or deployed by me.

After Step 2: Step 3 deploys speech-service to Railway "subtext" (only with your OK), and Step 4 wires A's mic and socket into the cue page.

---

**Decision (December 4, 2026): path A approved, B is the fallback.** Next: Step 1 card 11 builds the hello-lens skeleton in `glasses-rokid/`.
