# Section 5 — Speech and AI (Adhvik's half, handed to Abhi on Nov 27)

**Scope.** What the speaker depends on most (Adhvik's brief p.1): after a pause, what few words would
help this person continue? The service:
- listens during the session and transcribes it
- decides when a pause starts
- follows the talk against the material
- shows, updates and clears cues
- returns the review after End

**Starting point: Adhvik's `speech-service/`, on branch `adhvik`** (`df910d9`, Nov 27).

| Part | State on Nov 27 | Checked by me |
|---|---|---|
| Prep: sections, points, details, references, conflicts, corrections, retiring old revisions | built | Relayed the sample deck and script through my notes-service: 8 sections, and the conflict 13 (slide 3) vs 30 (para 6) |
| Normalizing values ("two days" = "48 hours", negation, bounds) | built and tested | his tests |
| Pause rule (energy VAD, 1 s; a 0.8 s breath ≠ a pause; a mic gap ≠ a pause) | built, tuned on real MacBook audio | his tests |
| Transcription (Deepgram nova-3 streaming) | built; measured: final ~0.5–0.7 s after the words | his README |
| Turns and coverage (a question isn't coverage; "I'll come back to that" defers) | built; runs A, B and C pass | his tests |
| Cues, in priority order: contradiction, answer, finish, missing detail, back to, skipped, next; timing and handoff on the status line | built | his tests |
| AI (OpenAI by default, Claude as an option; strict outputs; code checks every excerpt and ID) | built, with a deterministic fallback | not run (no keys here) |
| Review (strengths, pacing, questions, missed points, gaps) | built | his tests |
| **Tests** | **38/38 pass**, and they typecheck against the current contract after merging into `abhijandyala` (the merge is clean: he only added `speech-service/`) | ✓ |

**What is NOT done:**
- **Nobody has run it live with the glasses app.** That's real audio from the app's uplink, through his
  service, to cues on the lens.
- **Two contract additions the phone already uses are missing:**
  - `applied_corrections` (so the phone can show "In use")
  - corrections to a single point (`point_id`, P4's Fix and Don't use)
- **The PRD's interruption experiment** (runs A, B and C) hasn't been recorded through the whole stack.
- **No hardware, no noisy room.**
- **API keys:** this laptop has none yet.

**Brief requirements, mapped:**

| Requirement | Source | Card |
|---|---|---|
| Extract sections, claims and details with references. Normalize equivalents. Flag real disagreements. Apply corrections and retire stale evidence. | Adhvik p.1 | ✓ built · S1 (contract gaps) |
| Continuous audio, transcription, 1 s silence. Covered topics kept apart from missing details. | Adhvik p.1 | ✓ built · S2 (live) |
| Five kinds of help: finish, next, recover a skipped point, answer from the material, and make room for a teammate's note. Timing warnings and handoffs. | Adhvik p.1 | ✓ built · S2–S4 |
| Runs A and B with a deferral, and the unfinished section kept | Adhvik p.2, PRD p.25 | ✓ offline · **S3 live** |
| Breath ≠ pause; one pause for 1.2 s; a pause with no AI cue; a gap is a fault | Adhvik p.2 | ✓ offline · S2 live |
| "Margin · no figure in materials"; "20 seconds left · move to ask"; a teammate's early coverage counts for the whole team | Adhvik p.2 | ✓ built · S4 live |
| A timestamped transcript and an evidence-linked review; gaps marked; speaker uncertainty | Adhvik p.1 | ✓ built · S5 on the phone |
| A genuine integration with a service from the AI Assistants & Work list | Adhvik p.1, PRD p.27 | OpenAI or Claude: **open decision 1** |
| "Record median and slowest … before reporting any performance number" | PRD p.22 | S6 |
| Network off during a question: no old answer shown as if needed now | PRD p.23 | S6 |

---

## Order
```
S0 ★ merge + run + keys → S1 ★ contract gaps → S2 ★ live through the simulator
                                            → S3 ★ runs A/B/C, recorded → S4 Q&A + timing live → S5 review on the phone
S6 latency + failure numbers (alongside S3)   S7 privacy notes (README)
```
Calendar:
- **Nov 28 morning:** S0 and S1
- **Nov 28 midday:** S2
- **Nov 28 afternoon:** S3 and S4
- **Nov 28 evening:** S5 and S6

S7 is written alongside.

---

### S0 ★ · Merge, run, keys · ✓ done Nov 28
**Result:** merged; the fake gateway is on 8786; keys are in `speech-service/.env` (`check-ai` passed: 6
points in 11.5 s, "two days in" matched "48 hours" in 1.5 s; Deepgram accepted the key). The real
service answered the dev bot's prep link: the demo talk's outline has 5 sections and the 13 vs 30
conflict, and the phone shows it with the **assistant** pill and no SIMULATED banner. The secret scan now
also catches OpenAI, Anthropic and Deepgram keys. Tests: 115 + 253 + 38 pass.

**Goal:** Adhvik's service runs from this branch next to everything else, and judges can start it.

**Build**
- Merge `origin/adhvik` into `abhijandyala` (clean, checked).
- **Ports:** his service and the fake gateway both default to 8787. Keep his on **8787**, the address the
  glasses app already uses, and move the fake gateway to **8786** for tests and the sandbox (one
  constant plus README lines).
  - `NOTES_PREP_URL` then reaches the real service by default.
  - `sim-test` keeps its own ports and is unaffected.
- **Keys:** `speech-service/.env` (git-ignored), from `.env.example`.
  - `DEEPGRAM_API_KEY` is needed for live speech.
  - `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` is for AI matching.
  - Without them it still runs, with heuristics, and says `service_status: degraded`.
- **The phone's header** shows which is connected: the real assistant, or the simulated stand-in.
- **`npm run check-ai`** (his) is the smoke test once keys are in.

**Done when:**
- `npm start` in `speech-service/` runs next to `notes-service` and Vite.
- The phone's outline comes from the **real** service (no SIMULATED banner).
- `npm test` passes in all three packages.

### S1 ★ · Close the contract gaps · ✓ done Nov 28
**Result:**
- `applied_corrections`, point corrections, stable point IDs (by content, saved in `.state/`) and an
  extraction cache are all in.
- Decided conflicts stay listed, and the losing sentence is reworded.
- A cue (including an answer) built from an excluded or reworded point is cleared `stale`.
- **Found and fixed:**
  - Answer cues weren't re-checked when their point changed.
  - The outline kept "13 paying customers" after the speaker chose 30.
- **End to end with the real model (GPT-5.5)**, through notes-service's phone API: a conflict decision
  and a point fix both reached **In use** in about 0.5 s, and Don't use removed the point.
- Evidence: `evidence/s1/`. Tests: speech-service 46.

**Goal:** what the phone already shows is backed by the real service, not only the stand-in.

**Build** (in `speech-service/src/prep/`)
- **`prep_result.applied_corrections`:** the IDs of the corrections this result used. My service turns
  these into the phone's "In use".
- **Corrections to one point** (`correction_confirmed.point_id`):
  - `exclude` drops the point.
  - `custom_value` replaces its text, keeps its source reference, and marks it as the speaker's
    wording.
  - Cues built from that point get a `cue_update` or `cue_clear stale`.
- **Stable point IDs across revisions,** so a correction still finds its point after an unrelated
  source changes. Today his IDs may be per build: check, and fix if so.
- Update `docs/contract.md` §8b from "proposed" to "agreed and implemented".

**Done when:**
- Tests: a phone correction to a conflict and to a point both reach "In use".
- A cue built from an excluded point is never shown.
- The phone screens work unchanged against the real service.

### S2 ★ · Live through the simulator (the brief's "one early integration check") · ✓ recording, Nov 28 · your voice: pending
**Result:** `npm run live-check` passes unattended, twice in a row, through the real stack (`evidence/s2/recording/`):
- A pause came about 1.0 s after the last word, and the real cue was on the lens 3–6 ms after `pause_start`.
- "…signed up within" + pause → "DECK · SLIDE 4 / First customer · 48 hours".
- "Two days and pays $30 a month" → `cue_clear spoken`, citing that utterance.
- The Telegram note sent during that speech showed at the next pause, beside the next cue.

Notes:
- The simulator gives no speaker role, so every utterance is `uncertain` (S5: the review will say
  "Not sure who").
- The audio is macOS speech, not Adhvik's recordings (they aren't in the repo).
- **Left: one run with your voice:** `npm run live-check -- --live` (its event-driven path was
  dry-run with the recording).

**Goal:** speech in, cue on the lens, from the real stack.

**Build**
- The simulator runs the app with `?gateway=ws://localhost:8787/session` (the real service). The phone
  is set up against notes-service.
- **Audio, two ways:**
  - the Mac mic, live
  - repeatable: Adhvik's recordings played through **BlackHole** (`glasses-app/README.md`, "Repeatable
    audio") into the simulator's audio input
- **The brief's check:**
  1. A deck with "First customer within 48 hours".
  2. Speak, pause, and see the real cue.
  3. Say "two days" and see it clear.
  4. A Telegram note during speech appears at the next pause.
- A recorder (`npm run live-check`) saves lens frames, the service's messages with timestamps, and the
  transcript into `evidence/s2/`.

**Done when:** the check passes from a recording, unattended, with frames saved, and once live with
your voice.

### S3 ★ · The interruption experiment, recorded (PRD p.25) · ✓ done Nov 28
**Result:** `npm run runs-check` passes all 10 checks, twice in a row, through the simulator and the
real speech service (`evidence/s3/README.md`).
- **A:** the answer clears as spoken, then BACK TO the workflow, and the price never returns.
- **B:** the answer is withdrawn on "I'll come back to that", and returns as YOUR ANSWER at the pause
  after the Telegram sentence. At that same pause, A shows "Clinic introductions".
- **C:** "30 per year" is kept as said, and the check "Deck says · $30/month" shows, then clears on
  "thirty dollars a month".
- **Voices:** macOS Samantha (speaker) and Daniel (judge).
- `tools/live-stack.ts` is now shared with `live-check`.

**Goal:** the acceptance test that separates this from a scrolling script.

**Build**
- Runs A, B and C as recordings (Adhvik has A and B spoken, and the clips are in his git-ignored
  `recordings/`; record C or synthesize it).
  - **A:** "Our first customer pays thirty dollars a month."
  - **B:** "I'll come back to that."
  - **C:** "We charge thirty per year."
- Each run goes through the **whole stack**: simulator, the app's uplink, his service, the lens.
- **Saved per run:** lens frames, the timestamped transcript and final coverage. A comparison table
  shows the cue text, evidence and next uncovered section.

**Done when:** `evidence/s3/README.md` shows A and B giving different advice at the same point, and C
keeping "thirty per year" as said, with the deck's monthly figure labelled separately.

### S4 · Grounded Q&A and timing, live · ✓ done Nov 28
**Result:** `npm run s4-check` passes all 5 checks, twice in a row, in the simulator with the real
service (`evidence/s4/`).
- **Q&A:** "What was the margin?" → "Margin · no figure in materials".
- **Handoff:** Adhvik opens the talk → "You're next · how it works".
- **Timing:** a 90 s plan with the close at 20 s → "… 20 s left · move to ask …".
- **Team coverage:** Adhvik giving the price early means it's never cued for Abhi. The same point
  without him offers it.
- **Caveat:** the simulator can't tell voices apart, so coverage counts what was said, whoever said it.

- "What was the margin?" gives **"Margin · no figure in materials"**.
- With the phone's time limit (P6) of 3 minutes and section owners set:
  - "20 seconds left · move to ask" at a section budget crossing
  - "You're next · …" before the other presenter's section
- Coverage for the whole team: a teammate covering pricing early clears it for the wearer too.

**Done when:** each of the three shows on the lens in a recorded run, in `evidence/s4/`.

### S5 · The real review on the phone · ✓ done Nov 28
**Result:** `npm run review-check` passes all 6 checks (`evidence/s5/`).
- The app is set up like a real phone. The real `session_review` reaches notes-service through the
  app and isn't simulated.
- All 13 time links are transcript lines, and all 12 source links are the talk's sources.
- The 3 s mic drop is a gap, and voices are `uncertain`.
- On the phone: time links highlight the transcript line, slide links open the deck there (now
  outlined: the one fix needed), "Not sure who" and "Audio missing" show, and there's no SIMULATED
  banner.

- The real `session_review` arrives over the session socket. The app already forwards it to the
  service, and P8 renders it.
- **Check:**
  - every item's `utterance_ids` and `sources` link correctly (source IDs are notes-service's)
  - `speaker: uncertain` shows as "Not sure who"
  - gaps from a mic drop show
- **Fix** any field-name or shape mismatches found in P8.

**Done when:** a live session's review is on the phone with working moment and source links, with no
SIMULATED banner.

### S6 · Honest numbers and failure behaviour · ✓ done Nov 28
**Result:** `npm run s6-check`, three full runs, all checks pass (`evidence/s6/`). Medians from the
last run:

| Measure | Median | Slowest |
|---|---|---|
| Last word → pause_start | 1,250 ms | 1,338 ms |
| pause_start → lens | 2 ms | 3 ms |
| Line end → final transcript | 830 ms | 1,342 ms |

- **Network off for 7 s during a question:**
  - The lens shows "Reconnecting", and the session resumes.
  - The held audio comes through, and the answer spoken during the outage is in the review.
  - The old answer is never shown as current.
- **AI unreachable:** "Cues limited" shows, and cues continue at 6 of 7 pauses.
- **Fixed:** AI failures are now visible (degraded), and a recovered socket drop is no longer reported
  as missing audio.
- **Known limit:** reconnects that open and die at once can lose held audio beyond 2 s. The review
  marks it as a gap.

- From S2 and S3 runs, measure the median and slowest of:
  - last word → `pause_start`
  - `pause_start` → lens write
  - utterance → final transcript
  - cue ready → shown
- **Network off during a question,** then back on: the review includes what was recovered, and the
  lens never shows an old answer as current (PRD p.23).
- **AI timeout:** the last supported cue or the next section title; the degraded state is visible
  (PRD p.22).

**Done when:** `evidence/s6/` holds the table and both failure runs. The README states only measured
numbers.

### S7 · Privacy notes · ✓ done Nov 28
**Result:** the root README now has "Privacy: what goes where", with each provider's policy linked from
their own docs.
- Deepgram requests now opt out of model improvement (`mip_opt_out=true`).
- The speech service forgets an ended session after 10 minutes. A test covers it.
- Checked: no audio is written by the app or the services (only the dev tools write WAVs).
- The phone's before-Start notice now states retention truthfully.
- **Honest limits:**
  - Removing a source keeps its text in notes-service for tracing.
  - The speech service prints transcripts to its terminal.

- **In the README:** what goes to Deepgram and to OpenAI or Anthropic, and their retention.
  - OpenAI calls use `store: false`, which is in his code.
  - Confirm each provider's current data policy from their docs.
- Raw audio isn't kept by our services: check `speech-service` writes no audio except in `listen`
  dev runs.
- The phone's before-Start notice may then truthfully add a retention line.

---

## Open decisions for Abhi
1. **Which AI provider and keys?** OpenAI (Adhvik's default, `gpt-5.5` for prep and `gpt-5.4-mini`
   live) or Claude (supported in his code; the PRD's proposed core). Both are on the AI Assistants &
   Work list. **Whichever you have a key for** works; Claude matches the PRD's story.
2. **A Deepgram key** for live transcription (Adhvik may share his, or you make one; there's a free
   tier). Without it, live cues come only from pauses and section progress.
3. **Who speaks in the recorded runs and the final video?** (PRD p.23: consenting people, synthetic
   deck.)

## Sources
- Adhvik's brief (Adhvik-AI-and-Speech-Brief.pdf) pp.1–3.
- PRD pp.10–15, 17, 18, 20–23, 25.
- `origin/adhvik:speech-service/README.md` and `CONTRACT-NOTES.md`.
- My checks on Nov 27: a clean merge, 38/38 tests on the merge, and the prep relay against his server
  with no AI keys.
