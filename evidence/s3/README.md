# S3: the interruption experiment through the real stack: PASS

PRD p.25. Even's simulator running the glasses app → speech-service (openai (gpt-5.5 prep, gpt-5.4-mini live); deepgram) → back to the lens. Voices: macOS Samantha (speaker) and Daniel (the judge), played into BlackHole, the simulator's mic. Material: the demo deck and script (`speech-service/fixtures/demo-talk.json`) through the phone API, with 13 vs 30 settled first. The simulator doesn't say who is speaking, so every utterance is `uncertain`; questions are recognised from the words.

## Same point, different advice
| Run | Lens at the pause after the question | How that cue ended | Lens at the pause after “…a note from Telegram” | Still missing at End (review) |
|---|---|---|---|---|
| A | “First customer · $30/month · 48 hours” | spoken: “Our first customer pays $30 a month.” | “Clinic introductions” | First customer: 48 hours was not said.; Clinic introductions: 2 introductions was not said.; Clinic introductions · Clinic pilot was not covered. |
| B | “First customer · $30/month · 48 hours” | stale | “First customer · $30/month · 48 hours” | Paying customers: 30 customers was not said.; Clinic introductions: 2 introductions was not said.; Clinic introductions · Clinic pilot was not covered. |
| C | “First customer · $30/month · 48 hours” | superseded | — | You said "30 per year" at 00:17; slide 3 says $30/month.; How it works: 1 second was not said.; How it works · Teammate notes was not covered. |

**A vs B at the same point** (after “And a teammate can add a note from Telegram.”): A shows “Clinic introductions”, B shows “First customer · $30/month · 48 hours”. ✓ Different advice: B brings the deferred price back, A doesn’t.

## Checks
| | Check | Expect | Got |
|---|---|---|---|
| ✓ | A1 · the judge asks “Is anyone paying?” | at the next pause, the answer from the deck (the price) on the lens | heard “Is anyone paying?”; lens at that pause: “First customer · $30/month · 48 hours” |
| ✓ | A2 · the speaker answers with the price | the answer cue clears as spoken, citing what was said | cue_clear spoken; evidence “Our first customer pays $30 a month.” |
| ✓ | A3 · then back to the workflow | a BACK TO cue for the interrupted section | BACK TO · SLIDE 2 · “How it works · teammate notes” |
| ✓ | A4 · pricing never comes back | no later cue with the price | none |
| ✓ | B1 · the judge asks “Is anyone paying?” | at the next pause, the answer from the deck (the price) on the lens | heard “Is anyone paying?”; lens at that pause: “First customer · $30/month · 48 hours” |
| ✓ | B2 · “I’ll come back to that” | the answer cue is withdrawn (stale), not marked as answered | cue_clear stale |
| ✓ | B3 · the deferred answer comes back later | a YOUR ANSWER cue with the price on the lens, cleared when it is said | YOUR ANSWER · SLIDE 3 · “First customer · $30/month · 48 hours”; lens at +28561 ms; cleared spoken by “Our first customer pays $30 a month and signed within two days.” |
| ✓ | C1 · the speaker says “thirty per year” | the transcript keeps it as said | “We charge 30 per year.” |
| ✓ | C2 · the deck’s monthly figure, labelled separately | a check cue (“Deck says · $30/month”) on the lens at a pause | CHECK · SLIDE 3 · “Deck says · $30/month”; lens at +17619 ms |
| ✓ | C3 · “Sorry, thirty dollars a month.” | the check clears as spoken | cue_clear spoken; evidence “Sorry. $30 a month.” |

Each `run-*/` folder: `README.md` (timeline), `frames/` (every lens change, named by ms from session start), `messages.jsonl`, `lens.jsonl`, `transcript.txt`, `review.json` (final coverage).

## Notes (Nov 28)
- **Repeatable:** passed twice in a row with the same results.
- **The transcript is real Deepgram output,** so it isn't always the script word for word.
  - In runs A and B, the judge's "two introductions" was heard as "to introductions".
  - The review then honestly reports "2 introductions was not said", and the glasses offered the
    figure at the next pause.
- **Run C's question cue was superseded,** not cleared: the check cue ("Deck says · $30/month")
  replaced it as soon as "30 per year" was heard.
- **Key frames:**
  - `run-b/frames/007-*.png`: YOUR ANSWER, the deferred price
  - `run-c/frames/005-*.png`: CHECK · Deck says · $30/month
