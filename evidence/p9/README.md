# P9: the phone screens, by taps in Even's simulator: PASS

`npm run phone-stage` (2026-11-28T20:22:53.816Z). Every step is a tap on a visible button or link in the simulator's WebView (a dev hook presses it by its label); the app then reports the screen's text, which the step checks. The assistant is the fake gateway's stand-in (simulated, labelled). Screenshots are the WebView.

| | Step | Expect | Got | Screen |
|---|---|---|---|---|
| ✓ | Talks | the talk list, the phone set up from the link | #/ · “This phone is now set up.” | [01-talks.png](01-talks.png) |
| ✓ | Open the talk | its Material tab | #/talk/talk-demo/material · “Speaking cues · pitch” |  |
| ✓ | Tap “sample deck” | the PDF read by pdf.js inside the WebView: 7 slides, one image only, one empty | #/talk/talk-demo/source/src-d06b543d?read=7%20slides%3A%205%20with%20text%2C%201%20image%20only%2C%201%20empty · “Rename” | [02-sample-deck.png](02-sample-deck.png) |
| ✓ | Back, then “sample script” | the script saved as paragraphs | #/talk/talk-demo/source/src-3a40ab1c?read=7%20parts%3A%207%20with%20text%20(1%20speaker%20note) · “Rename” |  |
| ✓ | “What AI knows” | the outline from the (simulated) assistant | #/talk/talk-demo/outline · “Speaking cues · pitch” | [03-outline.png](03-outline.png) |
| ✓ | “Conflicts” | the 13 vs 30 conflict, unresolved | #/talk/talk-demo/conflicts · “Speaking cues · pitch” | [04-conflict.png](04-conflict.png) |
| ✓ | Tap “Use 30” | a read-back before anything is saved | #/talk/talk-demo/conflicts · “Speaking cues · pitch” |  |
| ✓ | Tap “Confirm” | the decision, with its status | #/talk/talk-demo/conflicts · “Speaking cues · pitch” | [05-decided.png](05-decided.png) |
| ✓ | “Team” | who presents, timing, teammates, conflicts in Telegram | #/talk/talk-demo/team · “Speaking cues · pitch” | [06-team.png](06-team.png) |
| ✓ | Before you start → “Start now” | a session starts from the phone’s own button | #/live · “Speaking cues · pitch” | [07-live.png](07-live.png) |
| ✓ | The session is live on the gateway | session_start from the phone’s Start | s-mx0uxamt-uj7h |  |
| ✓ | Tap “End” | it asks for a second tap (no accidental End) | #/live · “Speaking cues · pitch” |  |
| ✓ | Tap it again | the talk ends and the review opens | #/review/s-mx0uxamt-uj7h · “Review” | [08-review.png](08-review.png) |
