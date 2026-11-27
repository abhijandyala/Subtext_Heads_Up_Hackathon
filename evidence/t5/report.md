# T5: Telegram notes on the lens, in the simulator (2026-11-27T00:00:59.524Z)

Real glasses app in Even’s simulator, real **notes-service** (section 2) with a **fake Telegram**, fake gateway as Adhvik
(AI cue simulated). Teammate “Adhvik” is paired to “Pitch · Speaking cues”; the glasses belong to `p-abhi`.
`npm run notes-e2e` in `glasses-app/`.

| Step | Expected | Got | ms | | Lens |
|---|---|---|---|---|---|
| Start opens the notes relay | service: 1 app, session live | service: 1 app, session live |  | PASS |  |
| Note sent during speech waits (nothing on the lens) | cue: —<br>mate: —<br>service: delivered | cue: —<br>mate: —<br>service: delivered | 12 | PASS | [png](01-note-sent-during-speech-waits-nothing-on.png) |
| Pause: the note appears beside the AI cue | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue"<br>service: shown | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue"<br>service: shown | 62 | PASS | [png](02-pause-the-note-appears-beside-the-ai-cue.png) |
| Tap 1 hides the AI cue; the note stays | cue: —<br>mate: "Adhvik · Mention the pilot"<br>service: shown | cue: —<br>mate: "Adhvik · Mention the pilot"<br>service: shown | 61 | PASS | [png](03-tap-1-hides-the-ai-cue-the-note-stays.png) |
| Tap 2 hides the note; the service records hidden | cue: —<br>mate: —<br>service: hidden | cue: —<br>mate: —<br>service: hidden | 62 | PASS | [png](04-tap-2-hides-the-note-the-service-records.png) |
| Double tap recalls the note; the service records shown | mate: "Adhvik · Mention the pilot"<br>service: shown | mate: "Adhvik · Mention the pilot"<br>service: shown | 64 | PASS | [png](05-double-tap-recalls-the-note-the-service-.png) |
| Withdrawal clears the line while it shows | mate: —<br>service: withdrawn | mate: —<br>service: withdrawn | 61 | PASS | [png](06-withdrawal-clears-the-line-while-it-show.png) |
| Next pause: the second note shows (no AI cue) | cue: —<br>mate: "Adhvik · Time check · 2 min left"<br>service: shown | cue: —<br>mate: "Adhvik · Time check · 2 min left"<br>service: shown | 61 | PASS | [png](07-next-pause-the-second-note-shows-no-ai-c.png) |
| note_spoken from the gateway clears it; the service records spoken | mate: —<br>service: spoken | mate: —<br>service: spoken | 61 | PASS | [png](08-note-spoken-from-the-gateway-clears-it-t.png) |
| Adhvik’s gateway got one teammate_note per note and the withdrawal | teammate_note tg-501-1, tg-501-3; withdrawn tg-501-1 | teammate_note tg-501-1, tg-501-3; withdrawn tg-501-1 |  | PASS |  |
| End closes the live route | service session ended, 0 apps | service session ended, 0 apps |  | PASS |  |

**11/11 passed.** Telegram → app: note 1 in 27 ms, note 2 in 24 ms (fake Telegram, so this is the service and relay only).

What the service recorded (the sender’s bot card is built from this in T6):
- tg-501-1: received (telegram) → delivered (app) → shown (app) → hidden (app) → shown (app) → withdrawn (telegram)
- tg-501-3: received (telegram) → delivered (app) → shown (app) → spoken (adhvik)
