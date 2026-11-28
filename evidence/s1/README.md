# S1: corrections reach "In use" from the real speech service

**Date:** Nov 28, 2026.

**Setup** (a throwaway copy, so the demo talk stays undecided):
- `speech-service` on :8789 with OpenAI `gpt-5.5`, using its own state folder
- `npm run phone-sandbox` (notes-service on :8796, fake Telegram, temp database), with the sample deck and
  script

**Through the phone's API** (the same calls the phone screens make):

| Step | Result |
|---|---|
| Outline | real (`simulated: false`): 7 sections, 11 points, 1 conflict (13 vs 30 paying customers) |
| Decide the conflict: use 30 (script para 6) | saved 201 → **In use** |
| Fix the point "First customer" → "First customer · paid within 2 days at $30 a month" | saved 201 → **In use**; details `2 days`, `$30/month`; source still slide 4 |
| Both In use after saving | 514 ms (first run), 11 ms (second run, extraction from cache) |
| The outline's sentence after choosing 30 | "Paying customers · The company has 30 paying customers this month." |
| Don't use "First customer" | **In use**; the point is gone from the outline; the earlier fix shows as replaced |

**Screenshots:**
- `conflict-in-use.jpg`: the phone's Conflicts tab, "Using 30 customers (Sample script · para 6) · In use · Change"
- `outline-real-service.jpg`: What the AI knows, built by the real service, with no SIMULATED banner

**Two bugs this found**, both fixed and covered by `speech-service/tests/corrections.test.ts`:
1. The real service dropped decided conflicts, so the phone said "Every number agrees across your
   sources". They are now listed with the decision.
2. The outline still said "13 paying customers" after the speaker chose 30. The losing sentence is
   now reworded.

**Live behaviour** (replays of PRD Run A in the tests):
- A point excluded before Start is never cued.
- Excluding it while its answer is on the lens clears that cue as `stale`.
- Rewording it brings the answer back in the speaker's words ("First customer · 2 days").
