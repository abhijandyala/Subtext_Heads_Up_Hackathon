# T13: section demo with a real Telegram exchange

**[demo.mp4](demo.mp4)** (27 s). Left: the real glasses app in Even's official simulator, worn by
Adhvik, lens captured about 10 times a second. Right: the teammate's **real Telegram** (Abhi's account in Telegram Web,
talking to the dev bot through Telegram's servers), screenshots with the page clock. The AI cue comes from the fake
gateway and is labelled simulated on screen. Narration is macOS `say`.

Waiting time is cut between beats (6.9 s, 15.2 s, 6.4 s), and each cut is labelled in the video.
Every beat was gated on what the service and the lens actually did:

| Beat (real time from start) | |
|---|---|
| start (+0.0 s) | |
| cue prepared during speech (+0.0 s) | |
| note arrives during speech (+11.1 s) | |
| pause (+13.6 s) | |
| tap 1: cue hidden (+17.1 s) | |
| tap 2: note hidden (+19.7 s) | |
| double tap: note back (+22.2 s) | |
| edit arrives (+41.2 s) | |
| withdrawn (+51.4 s) | |
| end (+53.9 s) | |

| Lens check | Result | Lens showed |
|---|---|---|
| During speech: nothing on the lens (cue and note wait) | PASS | cue: — · teammate: — |
| Pause: the cue and the note, with the sender’s name | PASS | cue: First customer · 48 hours · teammate: Abhi · Mention the pilot |
| Tap 1 hides the AI cue; the note stays | PASS | cue: — · teammate: Abhi · Mention the pilot |
| Tap 2 hides the note | PASS | cue: — · teammate: — |
| Double tap brings the note back | PASS | cue: — · teammate: Abhi · Mention the pilot |
| The edit updates the line in place | PASS | cue: — · teammate: Abhi · Mention the pilot results |
| Withdraw clears the line | PASS | cue: — · teammate: — |

What the service recorded for the note (tg-9275201490-58, 17 characters): received (telegram) → delivered (app) → shown (app) → hidden (app) → shown (app) → received (telegram) → delivered (app) → shown (app) → withdrawn (telegram).

Stills: [cue prepared during speech](step-0.png), [note arrives during speech](step-1.png), [pause](step-2.png), [tap 1: cue hidden](step-3.png), [tap 2: note hidden](step-4.png), [double tap: note back](step-5.png), [edit arrives](step-6.png), [withdrawn](step-7.png).
## About this take
- **Who typed.** The Telegram side was driven by Claude in Telegram Web, signed in to Abhi's account at Abhi's request.
  The messages, the edit and the Withdraw press are real Telegram actions through Telegram's servers.
- **The card above it.** “Not shown: the talk ended” belongs to a first take, which was stopped because of a bug in
  this recorder: it sent the pause with a stale time, so the app correctly ignored it. That bug is fixed, and the
  recorder now stops at the first failed lens check instead of filming around it.
- **Cards lag the lens by 1–2 s** in Telegram Web: the bot's edit has to reach Telegram and come back to the client.
  The captions say so where it shows.
- **The invite code** visible in the chat was single-use and has been used.
- **Talk setup.** The talk is `talk-t13`: Adhvik wears the glasses, and Abhi is the teammate. It's recorded with
  `npm run demo:telegram`, then `npm run demo:telegram:compose`, in `glasses-app/`.
