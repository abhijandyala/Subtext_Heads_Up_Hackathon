# P0: the phone shell in Even’s simulator (2026-11-28T03:09:37.623Z)

The phone screens are the same page as the glasses app. These are screenshots of the simulator’s own WebView
(`/api/screenshot/webview`), with a notes-service on a fake Telegram, and the fake gateway standing in for
Adhvik’s prep (every result it sends is marked simulated, and the screens say so). `npm run phone-shots` in `glasses-app/`.

| Screen | What it shows |
|---|---|
| [#/](01-talks.png) | Talk list (the glasses’ talk is marked) |
| [#/talk/talk-demo/material](02-talk-talk-demo-material.png) | Material: two sources, one unreadable slide, previews |
| [#/talk/talk-demo/outline](03-talk-talk-demo-outline.png) | What the AI knows: sections from the simulated assistant |
| [#/talk/talk-demo/conflicts](04-talk-talk-demo-conflicts.png) | Conflicts: 13 (slide 3) vs 30 (script ¶6) |
| [#/talk/talk-demo/team](05-talk-talk-demo-team.png) | Team: who wears the glasses, no time limit |
| [#/probe](06-probe.png) | Phone check, run inside the simulator’s WebView |

## WebView probe, inside the simulator
Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) · origin http://localhost:5173 · 600×769 @2x

| Check | Result | Detail |
|---|---|---|
| Inside the Even app | yes | flutter_inappwebview bridge present |
| File input element | yes | showPicker: yes |
| Clipboard API | yes | paste into a text box works regardless; this is the API |
| JS features pdf.js 6 uses | yes | all present |
| Web Worker | yes | classic worker from a blob URL |
| Module worker | yes | module worker from a blob URL |
| Browser localStorage | yes |  |
| Host storage (bridge) | no | the Even host refused or didn’t answer |
| Reach the laptop service | yes | http://localhost:8796 in 3 ms |

Not checked here: whether the Even app on a real phone opens a file picker. The simulator is a desktop WebView, so
run the phone check on a real phone (setup: `npm run phone-setup` in notes-service, then Phone check) before
relying on PDF upload inside the Even app. Pasted text works everywhere.
