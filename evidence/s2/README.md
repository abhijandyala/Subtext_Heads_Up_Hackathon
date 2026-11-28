# S2: speech in, cue on the lens, through the real stack

**`recording/`** · `npm run live-check`, unattended: **PASS**.
- Audio: macOS speech played into BlackHole, which is the simulator's microphone.
- The stack: Even's simulator running the glasses app → a recording proxy → the real speech service
  (OpenAI GPT-5.5 for prep and GPT-5.4-mini live, Deepgram nova-3) and notes-service, with the fake
  Telegram and a scripted teammate.
- It passed twice in a row with the same results, and once more in a dry run of `--live`.

**`live/`** · `npm run live-check -- --live`, with your own voice on the Mac mic (still to record).

Each folder holds:
- `README.md`: pass/fail per step, and a timeline of what was spoken, transcribed, cued and shown
- `frames/`: every lens change, named by time
- `messages.jsonl`: every contract message, both ways
- `lens.jsonl`, `transcript.txt`, `review.json`, `outline.json`
