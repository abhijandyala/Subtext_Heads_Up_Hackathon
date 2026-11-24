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

## Networking in the simulator (found in G3)
- The simulator WebView opened `ws://localhost:8787` with no `network` permission in app.json.
  The simulator does **not** enforce the whitelist.
- On a real phone the Even app enforces it. Before sideloading, add a `network` permission whose
  whitelist has the gateway origin (LAN `ws://<ip>:8787` for dev, the deployed `wss://` origin for
  the demo). Don't assume "works in simulator" means "works on device".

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
