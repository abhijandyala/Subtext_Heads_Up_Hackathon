# G12/G14 cue rules and gestures in the simulator (2026-11-27T03:40:49.819Z)

Each scenario runs in a fresh session of the real app in the Even simulator. The fake
gateway plays the scenario (gestures go to the simulator), and at every `expect` line
compares it with what the app reports the glasses show (`dev_lens`, sent after each
lens write). A screenshot of the glasses is taken at the same moment.

## 01-first-customer

48 hours: a cue prepared during speech shows at the pause, survives speech, clears when 'two days' is said.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3200 | cue: — | cue: — | PASS | [png](01-first-customer/03-t03200-expect.png) |
| 3900 | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours" | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours" | PASS | [png](01-first-customer/05-t03900-expect.png) |
| 5000 | cue: "First customer · 48 hours" | cue: "First customer · 48 hours" | PASS | [png](01-first-customer/07-t05000-expect.png) |
| 6000 | cue: — | cue: — | PASS | [png](01-first-customer/10-t06000-expect.png) |

Every step: [01-first-customer/](01-first-customer/) (screenshots + log.txt)

## 02-pause-no-ai-cue

A pause with no AI cue still shows a waiting teammate note, which clears when its substance is spoken.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 2000 | mate: — | mate: — | PASS | [png](02-pause-no-ai-cue/02-t02000-expect.png) |
| 3900 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS | [png](02-pause-no-ai-cue/05-t03900-expect.png) |
| 6800 | mate: — | mate: — | PASS | [png](02-pause-no-ai-cue/09-t06800-expect.png) |

Every step: [02-pause-no-ai-cue/](02-pause-no-ai-cue/) (screenshots + log.txt)

## 03-both-lines

AI cue and a teammate note on the same pause, on separate lines. Nothing clears them.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3900 | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS | [png](03-both-lines/05-t03900-expect.png) |
| 5500 | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot" | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot" | PASS | [png](03-both-lines/07-t05500-expect.png) |

Every step: [03-both-lines/](03-both-lines/) (screenshots + log.txt)

## 04-late-update-after-dismiss

Wearer dismisses the cue at 4200; a cue_update 100 ms later must NOT reopen it in the same pause. Double tap afterwards recalls the updated text.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3900 | cue: "First customer · 48 hours" | cue: "First customer · 48 hours" | PASS | [png](04-late-update-after-dismiss/03-t03900-expect.png) |
| 4500 | cue: — | cue: — | PASS | [png](04-late-update-after-dismiss/06-t04500-expect.png) |
| 5500 | cue: "First paid customer · 48 hours" | cue: "First paid customer · 48 hours" | PASS | [png](04-late-update-after-dismiss/08-t05500-expect.png) |

Every step: [04-late-update-after-dismiss/](04-late-update-after-dismiss/) (screenshots + log.txt)

## 05-stale-turn

A judge interrupts (turn 2). A late cue for turn 1 arriving during the turn-2 pause must be dropped, not shown.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 4400 | label: "ANSWER · SLIDE 4"<br>cue: "First customer · $30/month" | label: "ANSWER · SLIDE 4"<br>cue: "First customer · $30/month" | PASS | [png](05-stale-turn/05-t04400-expect.png) |
| 4900 | cue: "First customer · $30/month" | cue: "First customer · $30/month" | PASS | [png](05-stale-turn/07-t04900-expect.png) |

Every step: [05-stale-turn/](05-stale-turn/) (screenshots + log.txt)

## 06-timing

A timing cue goes on the status line beside the existing cue, never replacing it.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3900 | cue: "The ask · two introductions"<br>status: "20 s left · move to ask" | cue: "The ask · two introductions"<br>status: "20 s left · move to ask" | PASS | [png](06-timing/04-t03900-expect.png) |

Every step: [06-timing/](06-timing/) (screenshots + log.txt)

## 09-tap-and-recall

PRD p.12 pass condition: both lines → tap keeps the teammate line; double tap brings the AI cue back; cue_clear spoken clears it; a tap 1.2 s into a pause plus a late cue_update leaves the cue hidden at 1.3 s.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 1300 | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS | [png](09-tap-and-recall/04-t01300-expect.png) |
| 1900 | cue: —<br>mate: "Adhvik · Mention the pilot"<br>focus: "mate" | cue: —<br>mate: "Adhvik · Mention the pilot"<br>focus: "mate" | PASS | [png](09-tap-and-recall/06-t01900-expect.png) |
| 2500 | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS | [png](09-tap-and-recall/08-t02500-expect.png) |
| 3600 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS | [png](09-tap-and-recall/12-t03600-expect.png) |
| 4300 | cue: "Recurring revenue · $30/month"<br>focus: "cue" | cue: "Recurring revenue · $30/month"<br>focus: "cue" | PASS | [png](09-tap-and-recall/15-t04300-expect.png) |
| 5300 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS | [png](09-tap-and-recall/18-t05300-expect.png) |

Every step: [09-tap-and-recall/](09-tap-and-recall/) (screenshots + log.txt)

## 10-network-drop

G17: the connection drops while a judge asks a question and comes back after the answer moment. Adhvik's held messages arrive late; none may reach the lens. Audio queued during the outage is sent after reconnect, with no gap.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 1800 | cue: "First customer · 48 hours" | cue: "First customer · 48 hours" | PASS | [png](10-network-drop/03-t01800-expect.png) |
| 3500 | cue: "First customer · 48 hours"<br>status: "Reconnecting" | cue: "First customer · 48 hours"<br>status: "Reconnecting" | PASS | [png](10-network-drop/07-t03500-expect.png) |
| 5000 | status: "Reconnecting" | status: "Reconnecting" | PASS | [png](10-network-drop/12-t05000-expect.png) |
| 9800 | label: —<br>cue: —<br>status: "Listening" | label: —<br>cue: —<br>status: "Listening" | PASS | [png](10-network-drop/13-t09800-expect.png) |
| 10800 | cue: "The ask · two introductions"<br>status: "Listening" | cue: "The ask · two introductions"<br>status: "Listening" | PASS | [png](10-network-drop/16-t10800-expect.png) |

Audio: frames=121 audio=12.1s timeline=12.3s lead-in=163ms gaps=0ms segments=1 issues=0 resent-dupes=20 · resumes: ["reconnect"] · gaps reported: [] · issues: 0 · length diff: -51 ms

Every step: [10-network-drop/](10-network-drop/) (screenshots + log.txt)

**26/26 expects passed.**
