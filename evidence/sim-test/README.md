# Simulator evidence (`npm run sim-test`)

Run 2026-11-28T09:52:31.206Z · commit `7b6ba77` · Even Hub SDK 0.0.16 · simulator 0.9.5 · 147 s, unattended.

The real app runs in Even's official simulator. A fake gateway stands in for the AI service and plays
scripted messages; every message it sends is marked simulated, and the lens shows `SIM`. Gestures are
real simulator input (`/api/input`). Lens text is checked through the app's own report of what it
wrote, and every step has a screenshot of the glasses.

| Check | Result | Evidence |
|---|---|---|
| Gestures (G13) | PASS: 18/18 pass | [gestures/](gestures/) |
| Scenarios (G12, G14, G17) | PASS: 26/26 passed | [scenarios/](scenarios/) |
| Lifecycle (G16) | PASS: 8/8 checks pass | [lifecycle/](lifecycle/) |
| Telegram notes (section 2, T5–T11) | PASS: 22/22 passed | [telegram-notes/](telegram-notes/) |
| Phone screens (section 3, P9) | PASS: 13/13 checks pass | [phone/](phone/) |

`phone/README.md` is section 3: the phone screens driven by taps in the simulator’s WebView (talks, the sample deck read
by pdf.js in the WebView, the outline, a conflict decided with Use and Confirm, the team, Start, Live, End twice, the review),
each step checked against what the screen says, with a WebView screenshot.

`telegram-notes/report.md` is section 2: a scripted teammate on the fake Telegram pairs through the invite link, and
their notes reach the lens through the real notes-service (shown at a pause with and without an AI cue, tap and recall,
an edit, Withdraw, note_spoken, expiry at End), with a redelivered update and a 429 storm that send nothing twice.

Inside `scenarios/`, each scenario folder has `NN-tTTTTT-<step>.png` after every step and `log.txt`
(messages sent, gestures, what the lens showed, expectations). `scenarios/report.md` has the
expectation table. `gateway.log` and `simulator.log` hold the raw logs. Each session's WAV is
written to `audio/` locally but not committed: in the simulator it is the Mac microphone.

**Not covered here** (simulator limits; see `docs/sdk-notes.md`):
- real G2 hardware: font, brightness, BLE timing, a click before a double tap
- the exit dialog and real foreground/system-exit events
- ring input
