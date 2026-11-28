# S6: measured latency and failure behaviour: PASS (failure checks)

Real stack on one MacBook: Even's simulator running the glasses app → recording proxy → speech-service (openai (gpt-5.5 prep, gpt-5.4-mini live); deepgram). Audio: macOS voices into BlackHole (the simulator's mic). Sessions: run-a, run-b, s2. All times are on one clock. No hardware; numbers are from this setup only.

## Latency (ms)
| Measure | Samples | Median | Slowest | Fastest | How |
|---|---|---|---|---|---|
| Last word → pause_start | 20 | 1250 | 1338 | 1149 | From the end of a spoken line in the recording to the proxy seeing pause_start. Includes the deliberate 1 s silence rule. |
| … the same, by the service’s audio clock | 20 | 1120 | 1260 | 1010 | pause_start.at_ms − the final transcript’s end_ms (Deepgram word times). |
| pause_start → lens | 15 | 2 | 3 | 1 | From the proxy seeing pause_start to the app writing a cue on the lens (the app’s own timestamp). |
| Line end → final transcript | 22 | 830 | 1342 | 730 | From the end of a spoken line to its final transcript reaching the proxy. |
| Cue ready → lens (cue sent inside an open pause) | 0 | — | — | — | From the proxy seeing cue_show to the lens write. No samples: every cue in these runs was sent ahead and shown when the pause opened (the row above). |

## Failure behaviour
| | Check | Expect | Got |
|---|---|---|---|
| ✓ | Network off · the lens during the outage | “Reconnecting” on the status line | “Reconnecting” at +13949 ms |
| ✓ | Network off · back on | the app resumes the same session (a second session_start with the same ID) | 2 session_start for this session |
| ✓ | Network off · no old answer as current | the price answer is never on the lens after the network dropped (it was answered meanwhile) | none (lens after the drop: “ ”, “How it works · telegram note”, “The ask · clinic introductions”) |
| ✓ | Network off · the audio it held | after the network is back, the app sends the audio it kept during the outage (up to 10 s) | last frame before the drop: 13690 ms of audio; first after: 11890 ms (the held audio came through) |
| ✓ | Network off · the review | includes the answer spoken during the outage (recovered from the app’s buffer), or marks a gap | answer in transcript: “Yes. Our first customer pays $30 a month.”; answered: "Is anyone paying?" answered at 00:19.; gaps: none |
| ✓ | AI timeout · the degraded state | service_status degraded with the reason, and “Cues limited” on the lens | degraded: “AI matching unavailable: cues follow your exact words and section order” at +7476 ms; lens “Cues limited” at +7477 ms |
| ✓ | AI timeout · cues continue | cues at pauses from exact words and section order, each with its source or a section title | 6 of 7 pauses had a cue: NEXT · SLIDE 2 “How it works · silence reminder”, DECK · SLIDE 2 “Silence reminder · 1 second”, DECK · SLIDE 3 “First customer · $30/month”, NOTES · PARA 1 “Paying customers · 30 customers”, SKIPPED · SLIDE 2 “How it works · silence reminder”, NEXT · PARA 2 “Clinic pilot” |
| ✓ | AI timeout · the review | still arrives after End | 7 transcript lines |

Network off: +13888–20890 ms in `network-off/` (the proxy cut the app's socket and refused reconnects). AI timeout: `ai-timeout/`, with a speech service whose OpenAI address goes nowhere (`OPENAI_BASE_URL`); the prepared outline came from the extraction cache.

Folders: per session, `README.md` (timeline), `frames/`, `messages.jsonl`, `lens.jsonl`, `transcript.txt`, `review.json`. Raw samples: `samples.json`.

## Notes (Nov 28)
- **Repeatable:** three full runs gave latency medians within about 20 ms of each other. The last
  word → pause medians were 1,266, 1,246 and 1,250 ms; the final-transcript medians were 841, 846 and
  830 ms. The tables above are from the last run.
- **Last word → pause_start** is about 1.0 s of required silence (the PRD's rule, so a breath isn't a
  pause) plus about 0.25 s of detection and transport.
- **"AI timeout"** used an address that doesn't route, so the AI call failed rather than waiting out
  its 8 s timeout. The service handles both the same way (no result → degraded). "Cues limited"
  appeared 7.5 s in, after the first live AI call failed.
- **Found and fixed while doing this:**
  1. AI failures were silent (no degraded state). Now `service_status: degraded` is sent when AI
     matching fails, and `ok` when it answers again.
  2. A dropped socket that came back with no audio missing still left a zero-length "socket_closed"
     gap, which the phone would show as missing audio. The review now leaves it out, unless no audio
     came after it.
- **Known limit, seen in the first run:**
  - When each reconnect opens and then dies at once (instead of being refused), the app can send its
    held audio into a dying socket. Only the last 2 s are resent.
  - That run lost 6.2 s, and the review marked it honestly as a gap (13.8–20.0 s, socket_closed). The
    price answer was still never shown as current.
  - A real "network off" (refused, as above) loses nothing.
- **Teammate notes:** latency over real Telegram was measured in T12 (`evidence/t12/`).
