# P2: paste text and PDF upload, in Even’s simulator (2026-11-28T03:20:03.721Z)

Material added **through the app**, inside the official simulator’s WebView (`/api/screenshot/webview`): the sample PDF
(`public/fixtures/pitch-deck.pdf`, synthetic) is read on the device by pdf.js and only its text goes to the service.
The simulator can’t drive a file picker, so the app’s own “sample deck” link feeds the same reader the picker does.
`npm run phone-shots -- p2` in `glasses-app/`.

| Screen | What it shows |
|---|---|
| [#/talk/talk-demo/material](01-talk-talk-demo-material.png) | No material yet: add a PDF, paste text, or a note; “What can I add?” lists the formats |
| [#/talk/talk-demo/add/sample-deck](02-talk-talk-demo-add-sample-deck.png) | The sample PDF read by pdf.js inside the simulator’s WebView, then saved |
| [#/talk/talk-demo/source/<source>?at=slide%205](03-talk-talk-demo-source-source.png) | Slide 5 is a picture (“image only · can’t read”); slide 6 is “empty” |
| [#/talk/talk-demo/add/sample-script](04-talk-talk-demo-add-sample-script.png) | The sample script, pasted text: paragraphs, and “Notes:” kept as the speaker’s notes |
| [#/talk/talk-demo/paste](05-talk-talk-demo-paste.png) | Paste text: name, text, a live count |
| [#/talk/talk-demo/add/sample-deck/<source>](06-talk-talk-demo-add-sample-deck-source.png) | Replacing the deck makes version 2 of the same source |
| [#/talk/talk-demo/material](07-talk-talk-demo-material.png) | Both sources: format, parts, version, what can’t be read, a preview |
| [#/talk/talk-demo/conflicts](08-talk-talk-demo-conflicts.png) | From this material, the (simulated) assistant finds 13 on slide 3 vs 30 in the script |

What the service stored:
- **Sample pitch deck**: version 2, 7 parts, 1 unreadable
- **Sample script**: version 1, 7 parts, 0 unreadable
- Assistant (simulated): 12 sections, 1 conflict(s): Paying customers this month (13 · slide 3 vs 30 · para 6)

Typing into the paste box, renaming, and the two-tap Remove were checked by hand in a 375 px browser.
