# S2 live check (recording through BlackHole): PASS

Real stack: Even's simulator running the glasses app → recording proxy → speech-service (openai (gpt-5.5 prep, gpt-5.4-mini live); deepgram) · notes-service with the fake Telegram and a scripted teammate. Times are from the moment the service saw `session_start`.
Audio: macOS speech (Samantha) played into BlackHole, the simulator's microphone, starting at +1501 ms.

| | Step | Expect | Got |
|---|---|---|---|
| ✓ | Material: the sample deck and script, through the real service | an outline (not simulated) with "First customer within 48 hours" | 7 sections, 11 points; “First customer · The first customer came within 48 hours at $30 per month.” |
| ✓ | 1 · Speak, pause | pause_start from the service, and a cue on the lens during that pause | pause at 7413 ms (session audio); lens: “The problem · scripts mismatch” at +2 ms |
| ✓ | 2 · “Our first customer signed up within…” and a pause | a cue with 48 hours on the lens | DECK · SLIDE 4 · “First customer · 48 hours”; lens shows it at +15863 ms |
| ✓ | 3 · Say “two days” | the 48 hours cue clears as spoken, citing that utterance, and leaves the lens | cue_clear spoken; evidence “Two days and pays $30 a month.”; lens cleared at +21475 ms |
| ✓ | 4 · A Telegram note during speech | it reaches the app (and the service), and shows on the lens at the next pause, not during speech | sent at +18663 ms; forwarded to the service; next pause +21876 ms; lens shows it at +21878 ms (“Adhvik · Mention the clinic pilot”) |

**Service status:** ok · audio frames sent: 315 · lens frames saved: 7

## Timeline
| t (ms) | what |
|---|---|
| 244 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 2501 | spoken: “Speakers lose their place when a question changes the order of the talk.” |
| 7087 | transcript (final): “Speakers lose their place when a quest changes the order of the talk.” |
| 7088 | cue_show c-1 · next · NEXT · SLIDE 2 · “The problem · scripts mismatch” |
| 7476 | pause_start pz-1 |
| 7478 | lens: cue “The problem · scripts mismatch” · teammate “ ” · status “Listening” |
| 8742 | spoken: “We help speakers keep their place.” |
| 11607 | transcript (final): “We help speakers keep their place.” |
| 11892 | pause_start pz-2 |
| 12625 | spoken: “Our first customer signed up within” |
| 15475 | transcript (final): “Our first customer signed up within.” |
| 15860 | pause_start pz-3 |
| 15860 | cue_show c-2 · recover · DECK · SLIDE 4 · “First customer · 48 hours” |
| 15860 | cue_clear c-1 · superseded |
| 15862 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 15863 | lens: cue “First customer · 48 hours” · teammate “ ” · status “Listening” |
| 18060 | spoken: “two days, and pays thirty dollars a month.” |
| 21471 | transcript (final): “Two days and pays $30 a month.” |
| 21472 | cue_show c-3 · recover · SKIPPED · SLIDE 3 · “Traction · paying customers” |
| 21472 | cue_clear c-2 · spoken |
| 21475 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 21876 | pause_start pz-4 |
| 21877 | lens: cue “Traction · paying customers” · teammate “ ” · status “Listening” |
| 21878 | lens: cue “Traction · paying customers” · teammate “Adhvik · Mention the clinic pilot” · status “Listening” |
| 24184 | spoken: “Our ask is two introductions to schools that run debate clubs.” |
| 28503 | transcript (final): “Our ask is two introductions to schools that run debate clubs.” |
| 28852 | cue_show c-4 · recover · SKIPPED · SLIDE 3 · “Traction · school pilot” |
| 28852 | cue_clear c-3 · superseded |
| 28853 | pause_start pz-5 |
| 28855 | lens: cue “ ” · teammate “Adhvik · Mention the clinic pilot” · status “Listening” |
| 28856 | lens: cue “Traction · school pilot” · teammate “Adhvik · Mention the clinic pilot” · status “Listening” |
| 31799 | lens: cue “ ” · teammate “Adhvik · Mention the clinic pilot” · status “Listening” |
| 31799 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 31800 | lens: cue “ ” · teammate “ ” · status “Ended · review on phone” |

Files: `frames/` (every lens change, named by time), `messages.jsonl` (every contract message, both ways), `lens.jsonl` (what the app reported the lens showing), `transcript.txt`, `review.json`, `outline.json`.
