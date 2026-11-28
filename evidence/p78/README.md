# P7–P8: before Start, live, End and the review (2026-11-28T03:45:03.446Z)

In Even’s simulator WebView (`npm run phone-shots -- p78`), with the Mac mic live: the demo scenario plays (AI cues
simulated), a teammate sends a Telegram note (fake Telegram) during the talk, End, and the review the stand-in
assistant sends (labelled simulated). The phone’s Start and End call the same functions as the dev commands used here.

| Screen | What it shows |
|---|---|
| [#/talk/talk-demo/before-start](01-talk-talk-demo-before-start.png) | Before the first Start of a talk: what is recorded, where it goes, and that a transcript is made |
| [#/live](02-live.png) | Live: clock, mic, assistant link, Telegram notes, and what the lens shows right now |
| [#/live](03-live.png) | Later in the talk (the scenario’s pauses, cues and the teammate note) |
| [#/review/<session>](04-review-s-mwzv94lk-jpjq.png) | Review: overview items with their moment (01:14-style links), pacing, questions, missed points |
| [#/review/<session>?at=…](05-review-s-mwzv94lk-jpjq.png) | A moment link opens the transcript there; teammates’ notes and Copy / Share / Delete follow |
| [#/live](06-live.png) | After End: Live lists past talks, each linking to its review |

Taps done by hand in a 375 px browser against `npm run phone-sandbox`:

| Screenshot | What it shows |
|---|---|
| [browser-1-before-start.jpg](browser-1-before-start.jpg) | First Start of a talk opens the notice; “Start now” starts |
| [browser-2-live-mic-lost.jpg](browser-2-live-mic-lost.jpg) | Live with the mic disconnected (a plain browser has no glasses mic): the problem, Reconnect mic, and the gap promise |
| [browser-3-review.jpg](browser-3-review.jpg) | Review after End (two taps on End) |
| [browser-4-review-bottom.jpg](browser-4-review-bottom.jpg) | Transcript, teammates’ notes, Copy, Delete |
| [browser-5-delete-confirm.jpg](browser-5-delete-confirm.jpg) | Delete asks once more and says what goes |
| [browser-6-after-delete.jpg](browser-6-after-delete.jpg) | Deleted: back to Live, nothing listed |

Checked by this run:
- the glasses got their Telegram relay token from the phone service at Start (no notes_token in the URL): 1 teammate note(s) recorded for the session
- the review reached the service and is linked to the session: 2 transcript lines, 1 gap(s)
