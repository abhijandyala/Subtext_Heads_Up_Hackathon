# G21 section demo (2026-11-26T20:20:50.550Z)

G21 section demo (brief p.2, minus live Telegram): cue + teammate note, tap/double tap, a pause with only the note, mic disconnect notice, clean End. The AI side is the fake gateway: every AI cue is simulated and the lens shows SIM. The teammate notes are replayed, not live Telegram.

**[demo.mp4](demo.mp4)**: Even simulator, lens frames captured ~10/s through its automation API. Captions and narration
say the AI cue is simulated, and the lens itself shows `SIM`. The real app runs with the Mac mic; the AI side is the
fake gateway and the teammate notes are replayed (live Telegram arrives in section 2). Stills per step: `step-*.png`.

| t (ms) | Expected on the lens | Lens showed | |
|---|---|---|---|
| 4500 | cue: —<br>mate: — | cue: —<br>mate: — | PASS |
| 6300 | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS |
| 11600 | cue: —<br>mate: "Adhvik · Mention the pilot"<br>focus: "mate" | cue: —<br>mate: "Adhvik · Mention the pilot"<br>focus: "mate" | PASS |
| 15100 | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot" | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot" | PASS |
| 18700 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS |
| 21700 | mate: — | mate: — | PASS |
| 26600 | cue: —<br>mate: "Priya · Slow down a little" | cue: —<br>mate: "Priya · Slow down a little" | PASS |
| 32500 | status: "Mic disconnected" | status: "Mic disconnected" | PASS |
| 36000 | status: "Listening" | status: "Listening" | PASS |
| 45000 | cue: —<br>mate: —<br>status: "Ended · review on phone" | cue: —<br>mate: —<br>status: "Ended · review on phone" | PASS |

**10/10 expectations passed** (the last one, after End, is read from the gateway's status). Session log: [log.txt](log.txt).
