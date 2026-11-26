# G12/G14 cue rules and gestures in the simulator (2026-11-26T17:47:43.118Z)

Each scenario runs in a fresh session of the real app in the Even simulator. The fake
gateway plays the scenario (gestures go to the simulator), and at every `expect` line
compares it with what the app reports the glasses show (`dev_lens`, sent after each
lens write). A screenshot of the glasses is taken at the same moment.

## 01-first-customer

48 hours: a cue prepared during speech shows at the pause, survives speech, clears when 'two days' is said.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3200 | cue: — | cue: — | PASS | [png](01-t03200.png) |
| 3900 | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours" | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours" | PASS | [png](01-t03900.png) |
| 5000 | cue: "First customer · 48 hours" | cue: "First customer · 48 hours" | PASS | [png](01-t05000.png) |
| 6000 | cue: — | cue: — | PASS | [png](01-t06000.png) |

## 02-pause-no-ai-cue

A pause with no AI cue still shows a waiting teammate note, which clears when its substance is spoken.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 2000 | mate: — | mate: — | PASS | [png](02-t02000.png) |
| 3900 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS | [png](02-t03900.png) |
| 6800 | mate: — | mate: — | PASS | [png](02-t06800.png) |

## 03-both-lines

AI cue and a teammate note on the same pause, on separate lines. Nothing clears them.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3900 | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS | [png](03-t03900.png) |
| 5500 | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot" | cue: "Recurring revenue · $30/month"<br>mate: "Adhvik · Mention the pilot" | PASS | [png](03-t05500.png) |

## 04-late-update-after-dismiss

Wearer dismisses the cue at 4200; a cue_update 100 ms later must NOT reopen it in the same pause. Double tap afterwards recalls the updated text.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3900 | cue: "First customer · 48 hours" | cue: "First customer · 48 hours" | PASS | [png](04-t03900.png) |
| 4500 | cue: — | cue: — | PASS | [png](04-t04500.png) |
| 5500 | cue: "First paid customer · 48 hours" | cue: "First paid customer · 48 hours" | PASS | [png](04-t05500.png) |

## 05-stale-turn

A judge interrupts (turn 2). A late cue for turn 1 arriving during the turn-2 pause must be dropped, not shown.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 4400 | label: "ANSWER · SLIDE 4"<br>cue: "First customer · $30/month" | label: "ANSWER · SLIDE 4"<br>cue: "First customer · $30/month" | PASS | [png](05-t04400.png) |
| 4900 | cue: "First customer · $30/month" | cue: "First customer · $30/month" | PASS | [png](05-t04900.png) |

## 06-timing

A timing cue goes on the status line beside the existing cue, never replacing it.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 3900 | cue: "The ask · two introductions"<br>status: "20 s left · move to ask" | cue: "The ask · two introductions"<br>status: "20 s left · move to ask" | PASS | [png](06-t03900.png) |

## 09-tap-and-recall

PRD p.12 pass condition: both lines → tap keeps the teammate line; double tap brings the AI cue back; cue_clear spoken clears it; a tap 1.2 s into a pause plus a late cue_update leaves the cue hidden at 1.3 s.

| t (ms) | Expected | Lens showed | | Screenshot |
|---|---|---|---|---|
| 1300 | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS | [png](09-t01300.png) |
| 1900 | cue: —<br>mate: "Adhvik · Mention the pilot"<br>focus: "mate" | cue: —<br>mate: "Adhvik · Mention the pilot"<br>focus: "mate" | PASS | [png](09-t01900.png) |
| 2500 | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | label: "DECK · SLIDE 4"<br>cue: "First customer · 48 hours"<br>mate: "Adhvik · Mention the pilot"<br>focus: "cue" | PASS | [png](09-t02500.png) |
| 3600 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS | [png](09-t03600.png) |
| 4300 | cue: "Recurring revenue · $30/month"<br>focus: "cue" | cue: "Recurring revenue · $30/month"<br>focus: "cue" | PASS | [png](09-t04300.png) |
| 5300 | cue: —<br>mate: "Adhvik · Mention the pilot" | cue: —<br>mate: "Adhvik · Mention the pilot" | PASS | [png](09-t05300.png) |

**21/21 expects passed.**
