# Step 5 result: the phone app, rescoped for student pitchers (December 9, 2026)

**In one line:** the phone app's main path is now **upload your pitch deck → what it learned → Start → pitch → review**. In the browser check, a first-time student went from tapping the sample deck to Start in about 4 seconds of waiting plus two taps, well under the one-minute goal.

## What changed (glasses-app, phone screens)

| Before | Now |
|---|---|
| "Your talks", "New talk", "Create the talk" | "Your pitches", "New pitch". The home screen's empty state says "Upload your pitch deck" and lists the four steps, including the review. |
| New talk: name, wearer, time limit, then the Material tab | **New pitch** ([1-new-pitch.jpg](shots/step5/1-new-pitch.jpg)). Your first name, then **Upload your pitch deck**: the pitch is created (named after the file unless you type a name), the deck is read and saved, and the phone opens **What it learned**. **Try the sample pitch** does the same with the sample. "Create it and add material later" keeps the old way. |
| Five tabs: Material · AI knows · Conflicts · Team · Start | **Three tabs: Deck · What it learned · Start**. "Team, timing and teammate notes" (Telegram) and "Facts that disagree" are small links under the tabs. Facts that disagree appears only when there are some. |
| Home steps: material → AI knows → conflicts → team → start | **Upload your pitch deck → Check what it learned → Start your pitch** ([0-home.jpg](shots/step5/0-home.jpg)). Facts that disagree shows up only when there are some, as an optional step that doesn't block Start. |
| What it learned → Done → back home | **Looks right: go to Start** ([2-what-it-learned.jpg](shots/step5/2-what-it-learned.jpg), [3-start.jpg](shots/step5/3-start.jpg)) |
| Review: strengths, pacing, questions, "points you didn't reach", transcript, teammates' notes | In judges' order ([4-review-top.jpg](shots/step5/4-review-top.jpg), [5-review-numbers.jpg](shots/step5/5-review-numbers.jpg)): **time per section**, **questions you answered**, **questions left open**, **numbers you got wrong**, **points you missed**, what went well, transcript. Teammates' notes only when some were sent. Notion stays, and still shows only when configured. |
| Sample: "Speaking cues for Even G2" (with a deliberate conflict and unreadable slides) | **Sample pitch: Campus Crate**, a made-up demo-day deck (`public/fixtures/demo-day-pitch.pdf`, made by `tools/fixtures/make-demo-day.ts`). Its 9 slides cover problem, solution, market ($4.2B, 19M students), traction (1,200 orders a week, 38% growth), unit economics (CAC $14, lifetime value $96), competition, team and the ask ($500K pre-seed). The old samples stay for the tools and tests that rely on their conflict. |

- **"Numbers you got wrong"** comes from speech-service's missed points: it words a wrong figure as `You said "…" at mm:ss; <slide> says …`. `splitMissed()` (src/phone/review.ts) takes those out, and a test reads speech-service's review code so a change in that wording fails the build. The contract is unchanged.
- **Kept, off the main path:** Telegram teammate notes, the Team tab, Facts that disagree, Notion, Paste text, notes in your own words, the older samples. Every old URL still works.

## Fixed on the way: how the server reads numbers (speech-service)

The first sample upload showed wrong number chips. These numbers feed the "wrong number" cue, so they were real bugs:

| Deck says | Was read as | Now |
|---|---|---|
| "Dining halls close at 8 pm" | "8 pms" | **8 pm**: a new `time` kind on a 24-hour clock. 8 am and 8 pm differ, and a bare "8" is never called wrong against "8 pm". |
| "19 million US college students" | "19 uses" (19, noun "us") | **19M students**: a scale word multiplies a plain count. The noun is the first countable word within three words. |
| "19 thousand" vs "19 million" | both 19, so a wrong one was never flagged | different, so the wrong one is flagged |
| "$4.2B a year" | "$4" | **$4.2B/year**: "B" is a money scale |
| "5 K-12 schools" | (fine) | still 5: a "k" counts only when it touches the number ("30k") |

7 new tests in `speech-service/tests/normalize.test.ts`. All 108 speech-service tests pass. **Not yet on Railway:** the deployed speech-service still has the old reader until it's redeployed, which needs Abhi's OK.

## The browser check (phone sandbox, local speech-service with keys)

- **Real file path:** the demo-day PDF given to the Upload button's file input. Points were on screen in **3.7 s**, while the deck was read, saved and its 9 pages drawn.
- **Try the sample pitch:** points in **3.6 s**, and in **0.9 s** on a later run once the deck's extraction was cached.
- After the reader and slide fixes, every chip was right: 8 pm, 412 students, 61%, $6, 5 pm, 19M students, $4.2B/year, 40 campuses, 1,200 orders, 3 campuses, 38%, $14, $96, 2 months, 31%, $500k, 18 months, 10 campuses. There were no facts that disagree.
- **Sample deck fixes the check found:**
  - a "Sample pitch · demo day" line on slide 1 became junk points, so it was removed;
  - the competition slide's "$12 or more a meal" made the assistant ask which per-meal price was true, so it was reworded.
- **The review screen** was drawn by the real `reviewScreen` code from a hand-made review in the server's format, not from a live session: Rehearse needs a microphone, which the browser pane doesn't have. A real rehearsal is still to do.

## Tests

- **glasses-app:** 284 pass (279 before). The 2 type errors in `tools/lens-probe` are from before.
- **speech-service:** 108 pass (101 before).
- **notes-service:** 141 (unchanged).
- **glasses-rokid:** 97 (unchanged).

## Still to do

- **Redeploy speech-service** so Railway gets the number fixes (it needs Abhi's OK; the redeploy command is in step3-backend-plan.md, "Card 07 result").
- **A real rehearsal** with a microphone, to see a live review with these sections.
- **The demo video script** (`docs/demo-video-script.md`) still walks the old five tabs. Update it for Step 8.
