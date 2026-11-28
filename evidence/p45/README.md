# P4–P5: What the AI knows, and fixing conflicting facts (2026-11-28T03:28:42.270Z)

In Even’s simulator WebView (`npm run phone-shots -- p45`): the sample deck and script, the simulated assistant’s
outline and the 13 vs 30 conflict, decided through the same API the screens call.

| Screen | What it shows |
|---|---|
| [#/talk/talk-demo/outline](01-talk-talk-demo-outline.png) | Quick start: one Start; 1 unresolved fact won’t be used for live prompts. Each point shows its source |
| [#/talk/talk-demo/conflicts](02-talk-talk-demo-conflicts.png) | 13 (slide 3) vs 30 (script para 6), with both excerpts and four ways to decide |
| [#/talk/talk-demo/conflicts](03-talk-talk-demo-conflicts.png) | Decided on the phone: using 30, “In use” once the assistant applied it |
| [#/talk/talk-demo/outline](04-talk-talk-demo-outline.png) | After the decisions: nothing unresolved; the outline uses 30 and the fixed wording |

The taps themselves (read-backs, the refused stale choice, Start) were done by hand in a 375 px browser against
a sandbox service (`npm run phone-sandbox`), since the simulator can’t tap the phone screen:

| Screenshot | What it shows |
|---|---|
| [browser-1-readback-conflict.jpg](browser-1-readback-conflict.jpg) | Read-back before saving: “Use 30 for “paying customers this month” in this talk?” |
| [browser-2-sent.jpg](browser-2-sent.jpg) | Saved and sent: “waiting for the assistant to use it” |
| [browser-3-in-use.jpg](browser-3-in-use.jpg) | In use |
| [browser-4-stale-refused.jpg](browser-4-stale-refused.jpg) | A choice made on an out-of-date screen is refused; the latest (31) is shown and kept |
| [browser-5-readback-point.jpg](browser-5-readback-point.jpg) | Fixing a point: read-back of the new wording |
| [browser-6-point-in-use.jpg](browser-6-point-in-use.jpg) | The fixed point is “In use”; its source still shows the original slide text |
| [browser-7-live.jpg](browser-7-live.jpg) | Start from the outline → Live, with End |

Checked by this run:
- the decision went Saved → Sent → **In use** (sent at once, in use after the assistant’s next result)
- a decision made against version 0 after version 1 existed was refused: HTTP 409
- the outline now reads: “30 paying customers this month.” (slide 3, decided) and “Four schools in the pilot.” (fixed point)
