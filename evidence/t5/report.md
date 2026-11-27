# T5–T8: Telegram notes on the lens, in the simulator (2026-11-27T00:15:43.496Z)

Real glasses app in Even’s simulator, real **notes-service** (section 2) with a **fake Telegram**, fake gateway as Adhvik
(AI cue simulated). Teammate “Adhvik” is paired to “Pitch · Speaking cues”; the glasses belong to `p-abhi`.
`npm run notes-e2e` in `glasses-app/`.

| Step | Expected | Got | ms | | Lens |
|---|---|---|---|---|---|
| Start opens the notes relay | service: 1 app, session live | service: 1 app, session live |  | PASS |  |
| Note sent during speech waits (nothing on the lens) | cue: —<br>mate: —<br>service: delivered<br>card: “On Abhi’s glasses. It shows at the next pause.” | cue: —<br>mate: —<br>service: delivered<br>card: “On Abhi’s glasses. It shows at the next pause.” | 1032 | PASS | [png](01-note-sent-during-speech-waits-nothing-on.png) |
| Pause: the note appears beside the AI cue | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue"<br>service: shown<br>card: “Shown to Abhi.” | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue"<br>service: shown<br>card: “Shown to Abhi.” | 982 | PASS | [png](02-pause-the-note-appears-beside-the-ai-cue.png) |
| Tap 1 hides the AI cue; the note stays | cue: —<br>mate: "Adhvik · Mention the pilot"<br>service: shown | cue: —<br>mate: "Adhvik · Mention the pilot"<br>service: shown | 60 | PASS | [png](03-tap-1-hides-the-ai-cue-the-note-stays.png) |
| Tap 2 hides the note; the service records hidden | cue: —<br>mate: —<br>service: hidden<br>card: “Shown to Abhi, then hidden from the lens. (Hiding doesn’t mean it was used or ignored.)” | cue: —<br>mate: —<br>service: hidden<br>card: “Shown to Abhi, then hidden from the lens. (Hiding doesn’t mean it was used or ignored.)” | 224 | PASS | [png](04-tap-2-hides-the-note-the-service-records.png) |
| Double tap recalls the note; the service records shown | mate: "Adhvik · Mention the pilot"<br>service: shown | mate: "Adhvik · Mention the pilot"<br>service: shown | 64 | PASS | [png](05-double-tap-recalls-the-note-the-service-.png) |
| Edit while showing updates the line in place | mate: "Adhvik · Mention the pilot results"<br>service: shown<br>card: “Updated. Shown to Abhi.” | mate: "Adhvik · Mention the pilot results"<br>service: shown<br>card: “Updated. Shown to Abhi.” | 278 | PASS | [png](06-edit-while-showing-updates-the-line-in-p.png) |
| Withdraw button on the card clears the line | mate: —<br>service: withdrawn<br>card: “Withdrawn and taken off Abhi’s lens.” | mate: —<br>service: withdrawn<br>card: “Withdrawn and taken off Abhi’s lens.” | 980 | PASS | [png](07-withdraw-button-on-the-card-clears-the-l.png) |
| Next pause: the second note shows (no AI cue) | cue: —<br>mate: "Adhvik · Time check · 2 min left"<br>service: shown | cue: —<br>mate: "Adhvik · Time check · 2 min left"<br>service: shown | 62 | PASS | [png](08-next-pause-the-second-note-shows-no-ai-c.png) |
| note_spoken from the gateway clears it; the service records spoken | mate: —<br>service: spoken<br>card: “Abhi said it.” | mate: —<br>service: spoken<br>card: “Abhi said it.” | 953 | PASS | [png](09-note-spoken-from-the-gateway-clears-it-t.png) |
| Adhvik’s gateway got one teammate_note per revision and the withdrawal | teammate_note tg-501-1 r1, tg-501-1 r2, tg-501-3 r1, tg-501-5 r1; withdrawn tg-501-1 | teammate_note tg-501-1 r1, tg-501-1 r2, tg-501-3 r1, tg-501-5 r1; withdrawn tg-501-1 |  | PASS |  |
| End closes the live route | service session ended, 0 apps | service session ended, 0 apps |  | PASS |  |
| End: the never-shown note expires and its card says so | mate: —<br>service: expired<br>card: “Not shown: the talk ended.” | mate: —<br>service: expired<br>card: “Not shown: the talk ended.” | 929 | PASS | [png](10-end-the-never-shown-note-expires-and-its.png) |

**13/13 passed.** Telegram → app: note 1 in 26 ms, note 2 in 25 ms (fake Telegram, so this is the service and relay only).

What the service recorded (the sender’s status card is built from this):
- tg-501-1: received (telegram) → delivered (app) → shown (app) → hidden (app) → shown (app) → received (telegram) → delivered (app) → shown (app) → withdrawn (telegram)
- tg-501-3: received (telegram) → delivered (app) → shown (app) → spoken (adhvik)
- tg-501-5: received (telegram) → delivered (app) → expired (service)

Final status cards the sender saw (fake Telegram):
- tg-501-1: “Withdrawn and taken off Abhi’s lens.”
- tg-501-3: “Abhi said it.”
- tg-501-5: “Not shown: the talk ended.”
