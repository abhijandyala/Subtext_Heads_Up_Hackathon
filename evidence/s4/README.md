# S4: grounded Q&A, timing and team coverage through the real stack: PASS

Even's simulator running the glasses app → speech-service (openai (gpt-5.5 prep, gpt-5.4-mini live); deepgram) → back to the lens. Voices: macOS Samantha (Abhi, wearing the glasses) and Daniel (Adhvik, or the judge), played into BlackHole.

**Plan from the phone (P6):** 90 s limit · Problem (Adhvik, 15 s) · How it works (Abhi, 27 s) · Customer proof (Abhi, 28 s) · The ask (Abhi, 20 s).

| | Check | Expect | Got |
|---|---|---|---|
| ✓ | Q&A · the judge asks “What was the margin?” | the lens says there is no margin figure in the materials (nothing invented) | heard “What was the margin?”; lens at the next pause: “Margin · no figure in materials” |
| ✓ | Handoff · Adhvik presents the first section | “You’re next · …” on the wearer’s status line before their section | “You're next · how it works” at +7630 ms |
| ✓ | Timing · the wearer runs past the plan | a “N s left · move to …” warning on the status line, ending with “move to ask” near the close | “35 s left · move to customer proof” → “30 s left · move to customer proof” → “25 s left · move to ask” → “20 s left · move to ask” → “15 s left · move to ask” → “10 s left · move to ask” |
| ✓ | Control · Abhi alone, after “…a note from Telegram.” | the glasses offer what comes next | “Customer proof · first customer” |
| ✓ | Team coverage · Adhvik gives the price early | at the same point the price isn’t offered to Abhi, and it is never cued again | Adhvik: “Our first customer pays $30 a month and signed within two days.”; lens at the same point: “The ask · clinic introductions”; later price cues: none |

The simulator doesn’t tell voices apart (every utterance is `uncertain`), so coverage here comes from what was said, whoever said it. On the glasses, the speaker role labels it.

Folders `qa/`, `timing/`, `control/`, `covered/`: `README.md` (timeline), `frames/`, `messages.jsonl`, `lens.jsonl`, `transcript.txt`, `review.json`.

## Notes (Nov 28)
- **Repeatable:** passed twice in a row with the same results.
- **Timing:**
  - Behind plan in "How it works", the warning points to the next section with uncovered facts
    ("35 s left · move to customer proof").
  - Once only the close's 20 s budget (plus 10 s) is left, it points to the ask, counting down in
    5 s steps: "25 s left · move to ask" → "20 s left · move to ask" → …
- **Team coverage:**
  - Without Adhvik, the glasses offer "Customer proof · first customer" at that pause.
  - With Adhvik giving the price first, they skip to "The ask · clinic introductions", and the price
    is never cued.
- **Key frames:**
  - `timing/frames/001-*.png`: "You're next · how it works" under the cue
  - `timing/frames/012-*.png`: "15 s left · move to ask"
