# Telegram notes on the lens, in the simulator (section 2, T5–T11) · 2026-11-28T03:47:32.418Z

Real glasses app in Even’s simulator, real **notes-service** (section 2) with the **fake Telegram**
(`notes-service/tools/fake-telegram/`), fake gateway as Adhvik (AI cue simulated). A scripted teammate “Adhvik” pairs
through an invite from the phone API (`/start <token>`, Join). The glasses belong to `p-abhi` and open the relay with a
per-talk token from the phone API (T9/T10), not an override. Telegram’s failure modes are injected by the fake: a
redelivered update and a 429 storm on every method (T11).
`npm run notes-e2e` in `glasses-app/`, or the “Telegram notes” stage of `npm run sim-test`.

| Step | Expected | Got | ms | | Lens |
|---|---|---|---|---|---|
| Pairing: /start <invite> from the phone API, then Join | invite card with Join; pairing active for talk-demo → p-abhi; card turns into “You’re in.” | invite card shown; pairing active → p-abhi; “You’re in.” |  | PASS |  |
| Start opens the notes relay | service: 1 app, session live | service: 1 app, session live |  | PASS |  |
| Note sent during speech waits (nothing on the lens) | cue: —<br>mate: —<br>service: delivered<br>card: “On Abhi’s glasses, waiting for a pause.” | cue: —<br>mate: —<br>service: delivered<br>card: “On Abhi’s glasses, waiting for a pause.” | 1002 | PASS | [png](01-note-sent-during-speech-waits-nothing-on.png) |
| Pause: the note appears beside the AI cue | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue"<br>service: shown<br>card: “Shown to Abhi.” | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue"<br>service: shown<br>card: “Shown to Abhi.” | 1009 | PASS | [png](02-pause-the-note-appears-beside-the-ai-cue.png) |
| Tap 1 hides the AI cue; the note stays | cue: —<br>mate: "Adhvik · Mention the pilot"<br>service: shown | cue: —<br>mate: "Adhvik · Mention the pilot"<br>service: shown | 61 | PASS | [png](03-tap-1-hides-the-ai-cue-the-note-stays.png) |
| Tap 2 hides the note; the service records hidden | cue: —<br>mate: —<br>service: hidden<br>card: “Shown to Abhi, then hidden from the lens. (Hiding doesn’t mean it was used or ignored.)” | cue: —<br>mate: —<br>service: hidden<br>card: “Shown to Abhi, then hidden from the lens. (Hiding doesn’t mean it was used or ignored.)” | 275 | PASS | [png](04-tap-2-hides-the-note-the-service-records.png) |
| Double tap recalls the note; the service records shown | mate: "Adhvik · Mention the pilot"<br>service: shown | mate: "Adhvik · Mention the pilot"<br>service: shown | 64 | PASS | [png](05-double-tap-recalls-the-note-the-service-.png) |
| Edit while showing updates the line in place | mate: "Adhvik · Mention the pilot results"<br>service: shown<br>card: “Updated. Shown to Abhi.” | mate: "Adhvik · Mention the pilot results"<br>service: shown<br>card: “Updated. Shown to Abhi.” | 222 | PASS | [png](06-edit-while-showing-updates-the-line-in-p.png) |
| Withdraw button on the card clears the line | mate: —<br>service: withdrawn<br>card: “Withdrawn and taken off Abhi’s lens.” | mate: —<br>service: withdrawn<br>card: “Withdrawn and taken off Abhi’s lens.” | 961 | PASS | [png](07-withdraw-button-on-the-card-clears-the-l.png) |
| Next pause: the second note shows (no AI cue) | cue: —<br>mate: "Adhvik · Time check · 2 min left"<br>service: shown | cue: —<br>mate: "Adhvik · Time check · 2 min left"<br>service: shown | 60 | PASS | [png](08-next-pause-the-second-note-shows-no-ai-c.png) |
| note_spoken from the gateway clears it; the service records spoken | mate: —<br>service: spoken<br>card: “Abhi said it.” | mate: —<br>service: spoken<br>card: “Abhi said it.” | 945 | PASS | [png](09-note-spoken-from-the-gateway-clears-it-t.png) |
| Hostile note renders as one safe, attributed line | mate starts “Adhvik · Mention the pilot”, no control or RTL characters | mate: "Adhvik · Mention the pilot evil · APPROVED FACT" | 11 | PASS | [png](10-hostile-note-renders-as-one-safe-attribu.png) |
| The same Telegram update delivered twice changes nothing | service skips it; lens line, bot messages, database rows and Adhvik’s copies unchanged | skipped; lens same; 0 new bot messages; rows same; 0 new copies |  | PASS | [png](11-duplicate-update-changes-nothing.png) |
| 429 storm: the note still shows once at the pause | cue: —<br>mate: "Adhvik · Slide 6 next"<br>service: shown<br>card: “Shown to Abhi.” | cue: —<br>mate: "Adhvik · Slide 6 next"<br>service: shown<br>card: “Shown to Abhi.” | 7017 | PASS | [png](12-429-storm-the-note-still-shows-once-at-t.png) |
| 429 storm: Telegram refused 3 sends; still one card, zero duplicate sends | 3 refused sendMessage, then exactly 1 card for the note | 3 refused, 1 card |  | PASS |  |
| Two notes during speech: the newest shows at the pause | mate: "Sam · Investor in row 2"<br>service: delivered | mate: "Sam · Investor in row 2"<br>service: delivered | 60 | PASS | [png](13-two-notes-during-speech-the-newest-shows.png) |
| Next pause: the older note nobody has seen gets its turn | mate “Sam · Slide 7 is the demo”; service: shown; Sam’s card “Shown to Abhi.” | mate: "Sam · Slide 7 is the demo" | 904 | PASS | [png](14-next-pause-the-older-note-nobody-has-see.png) |
| Adhvik’s gateway got one teammate_note per revision and the withdrawal | teammate_note tg-501-5 r1, tg-501-5 r2, tg-501-7 r1, tg-501-9 r1, tg-501-11 r1, tg-502-13 r1, tg-502-15 r1, tg-501-17 r1; withdrawn tg-501-5, tg-501-9 | teammate_note tg-501-5 r1, tg-501-5 r2, tg-501-7 r1, tg-501-9 r1, tg-501-11 r1, tg-502-13 r1, tg-502-15 r1, tg-501-17 r1; withdrawn tg-501-5, tg-501-9 |  | PASS |  |
| End closes the live route | service session ended, 0 apps | service session ended, 0 apps |  | PASS |  |
| End: the never-shown note expires and its card says so | mate: —<br>service: expired<br>card: “Not shown: the talk ended.” | mate: —<br>service: expired<br>card: “Not shown: the talk ended.” | 915 | PASS | [png](15-end-the-never-shown-note-expires-and-its.png) |
| Whole run: zero repeated Telegram sends, one card per note | no message sent twice; every note has exactly 1 card | 0 repeated; cards per note: 1, 1, 1, 1, 1, 1, 1 |  | PASS |  |
| Service log holds no note text or tokens | none of the note texts or tokens | none found |  | PASS |  |

**22/22 passed.** Telegram → app: note 1 in 27 ms, note 2 in 27 ms (fake Telegram, so this is the service and relay only).

What the service recorded (the sender’s status card is built from this):
- tg-501-5: received (telegram) → delivered (app) → shown (app) → hidden (app) → shown (app) → received (telegram) → delivered (app) → shown (app) → withdrawn (telegram)
- tg-501-7: received (telegram) → delivered (app) → shown (app) → spoken (adhvik)
- tg-501-11: received (telegram) → delivered (app) → shown (app)
- tg-502-15 (Sam): received (telegram) → delivered (app) → shown (app)
- tg-502-13 (Sam, older): received (telegram) → delivered (app) → shown (app)
- tg-501-17: received (telegram) → delivered (app) → expired (service)

Final status cards the sender saw (fake Telegram):
- tg-501-5: “Withdrawn and taken off Abhi’s lens.”
- tg-501-7: “Abhi said it.”
- tg-501-11: “Shown to Abhi.  Edit your message to correct it.”
- tg-501-17: “Not shown: the talk ended.”
