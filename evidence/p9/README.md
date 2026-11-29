# P9: the phone screens, by taps in Even's simulator: PASS

`npm run phone-stage` (2026-11-29T00:03:07.034Z). Every step is a tap on a visible button or link in the simulator's WebView (a dev hook presses it by its label); the app then reports the screen's text, which the step checks. The assistant is the fake gateway's stand-in (simulated, labelled). Screenshots are the WebView.

| | Step | Expect | Got | Screen |
|---|---|---|---|---|
| ✓ | Talks | the talk list, the phone set up from the link | #/ · “This phone is now set up.” | [01-talks.png](01-talks.png) |
| ✓ | Open the talk | its Material tab | #/talk/talk-demo/material · “Speaking cues · pitch” |  |
| ✓ | Tap “sample deck” | the PDF read by pdf.js inside the WebView: 7 slides, one image only, one empty | #/talk/talk-demo/source/src-8f526083?read=7%20slides%3A%205%20with%20text%2C%201%20image%20only%2C%201%20empty · “AI SIMULATED” | [02-sample-deck.png](02-sample-deck.png) |
| ✓ | Back, then “sample script” | the script saved as paragraphs | #/talk/talk-demo/source/src-bf2ac8d2?read=7%20parts%3A%207%20with%20text%20(1%20speaker%20note) · “AI SIMULATED” |  |
| ✓ | “What AI knows” | the outline from the (simulated) assistant | #/talk/talk-demo/outline · “AI SIMULATED” | [03-outline.png](03-outline.png) |
| ✓ | “Conflicts” | the 13 vs 30 conflict, unresolved | #/talk/talk-demo/conflicts · “AI SIMULATED” | [04-conflict.png](04-conflict.png) |
| ✓ | Tap “Use 30” | a read-back before anything is saved | #/talk/talk-demo/conflicts · “AI SIMULATED” |  |
| ✓ | Tap “Confirm” | the decision, with its status | #/talk/talk-demo/conflicts · “AI SIMULATED” | [05-decided.png](05-decided.png) |
| ✓ | “Team” | who presents, timing, teammates, conflicts in Telegram | #/talk/talk-demo/team · “AI SIMULATED” | [06-team.png](06-team.png) |
| ✓ | Before you start → “Start now” | a session starts from the phone’s own button | #/live · “AI SIMULATED” | [07-live.png](07-live.png) |
| ✓ | The session is live on the gateway | session_start from the phone’s Start | s-mx12shkn-1alt |  |
| ✓ | Tap “End” | it asks for a second tap (no accidental End) | #/live · “AI SIMULATED” |  |
| ✓ | Tap it again | the talk ends and the review opens | #/review/s-mx12shkn-1alt · “AI SIMULATED” | [08-review.png](08-review.png) |
