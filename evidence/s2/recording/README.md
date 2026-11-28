# S2 live check (recording through BlackHole): PASS

Real stack: Even's simulator running the glasses app → recording proxy → speech-service (openai (gpt-5.5 prep, gpt-5.4-mini live); deepgram) · notes-service with the fake Telegram and a scripted teammate. Times are from the moment the service saw `session_start`.
Audio: macOS speech (Samantha) played into BlackHole, the simulator's microphone, starting at +1502 ms.

| | Step | Expect | Got |
|---|---|---|---|
| ✓ | Material: the sample deck and script, through the real service | an outline (not simulated) with "First customer within 48 hours" | 7 sections, 11 points; “First customer · The first customer came within 48 hours at $30 per month.” |
| ✓ | 1 · Speak, pause | pause_start from the service, and a cue on the lens during that pause | pause at 7404 ms (session audio); lens: “The problem · scripts mismatch” at +2 ms |
| ✓ | 2 · “Our first customer signed up within…” and a pause | a cue with 48 hours on the lens | DECK · SLIDE 4 · “First customer · 48 hours”; lens shows it at +15857 ms |
| ✓ | 3 · Say “two days” | the 48 hours cue clears as spoken, citing that utterance, and leaves the lens | cue_clear spoken; evidence “Two days and pays $30 a month.”; lens cleared at +21510 ms |
| ✓ | 4 · A Telegram note during speech | it reaches the app (and the service), and shows on the lens at the next pause, not during speech | sent at +18663 ms; forwarded to the service; next pause +21869 ms; lens shows it at +21873 ms (“Adhvik · Mention the clinic pilot”) |

**Service status:** ok · audio frames sent: 315 · lens frames saved: 7

## Timeline
| t (ms) | what |
|---|---|
| 237 | lens: cue “ ” · teammate “ ” |
| 2502 | spoken: “Speakers lose their place when a question changes the order of the talk.” |
| 6939 | transcript (final): “Speakers lose their place when a quest changes the order of the talk.” |
| 6940 | cue_show c-1 · next · NEXT · SLIDE 2 · “The problem · scripts mismatch” |
| 7469 | pause_start pz-1 |
| 7471 | lens: cue “The problem · scripts mismatch” · teammate “ ” |
| 8743 | spoken: “We help speakers keep their place.” |
| 11457 | transcript (final): “We help speakers keep their place.” |
| 11884 | pause_start pz-2 |
| 12626 | spoken: “Our first customer signed up within” |
| 15323 | transcript (final): “Our first customer signed up within.” |
| 15853 | pause_start pz-3 |
| 15853 | cue_show c-2 · recover · DECK · SLIDE 4 · “First customer · 48 hours” |
| 15853 | cue_clear c-1 · superseded |
| 15856 | lens: cue “ ” · teammate “ ” |
| 15857 | lens: cue “First customer · 48 hours” · teammate “ ” |
| 18061 | spoken: “two days, and pays thirty dollars a month.” |
| 21503 | transcript (final): “Two days and pays $30 a month.” |
| 21507 | cue_show c-3 · recover · SKIPPED · SLIDE 3 · “Traction · paying customers” |
| 21507 | cue_clear c-2 · spoken |
| 21510 | lens: cue “ ” · teammate “ ” |
| 21869 | pause_start pz-4 |
| 21872 | lens: cue “Traction · paying customers” · teammate “ ” |
| 21873 | lens: cue “Traction · paying customers” · teammate “Adhvik · Mention the clinic pilot” |
| 24185 | spoken: “Our ask is two introductions to schools that run debate clubs.” |
| 28444 | transcript (final): “Our ask is two introductions to schools that run debate clubs.” |
| 28844 | pause_start pz-5 |
| 28844 | cue_show c-4 · recover · SKIPPED · SLIDE 3 · “Traction · school pilot” |
| 28844 | cue_clear c-3 · superseded |
| 28848 | lens: cue “ ” · teammate “Adhvik · Mention the clinic pilot” |
| 28848 | lens: cue “Traction · school pilot” · teammate “Adhvik · Mention the clinic pilot” |
| 31792 | lens: cue “ ” · teammate “Adhvik · Mention the clinic pilot” |
| 31794 | lens: cue “ ” · teammate “ ” |

Files: `frames/` (every lens change, named by time), `messages.jsonl` (every contract message, both ways), `lens.jsonl` (what the app reported the lens showing), `transcript.txt`, `review.json`, `outline.json`.
