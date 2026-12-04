# Step 2 lens spec: the G2 cue model, mapped onto the Rokid lens

Written December 4, 2026 for Step 2 ("the first real lens in the simulator", [build-path.md](build-path.md)). The first half describes how the Even G2 app shows cues today, read from `glasses-app/` without changing it. The second half maps each piece onto the Rokid lens, using [aiui-notes.md](aiui-notes.md) (Q3 Display, Q4 Input, Studio simulator). The decisions I need from Abhi are at the end.

## Part 1: how G2 does it

### What the lens is given

The lens draws one `LensView` (`glasses-app/src/lens/view.ts`), which the session turns out in `deriveView()` (`session/derive.ts`):

| Field | Meaning | Example |
|---|---|---|
| `label` | the cue's kind and its source | `DECK · SLIDE 4` |
| `cue` | the fact itself | `First customer · 48 hours` |
| `mate` | a teammate note, `{ sender, text }` | `{ sender: 'Adhvik', text: 'Mention the pilot' }` |
| `status` | timing, connection or phase | `Listening` |
| `focus` | which line a single tap would hide: `'cue'`, `'mate'` or `null` | `'cue'` |
| `sim` | cues come from a simulated service | `false` |

`EMPTY_VIEW` has every field `null` and `sim: false`.

### Where each cue type comes from

The speech service builds every cue (`speech-service/src/live/session.ts`). Its label is `PREFIX · SOURCE` (`label()`, line 708), where SOURCE is the source type plus its reference in capitals: `DECK · SLIDE 4` for a PDF or PPTX, `DOC · …` for a Word file, `NOTES · …` for notes, `CORRECTED · …` for a correction. With a prefix the source type is replaced, so a NEXT cue from slide 6 is labelled `NEXT · SLIDE 6`. With no source, the label is just the prefix.

Cues go on one of two lines (`glasses-app/src/session/model.ts`, `upsertCue`): `timing` and `handoff` cues go on the **status** line, and everything else goes on the **main** line (label + cue).

| Cue type | Built in `session.ts` | Line | Example label | Example cue text | Example from |
|---|---|---|---|---|---|
| **NEXT** | `label('NEXT', src)`, text `joinTitle(section, point)` (line 854) | main | `NEXT · SLIDE 6` | `The ask · two introductions` | `GLANCE_FRAMES` `timing` |
| **ANSWER** | `label('ANSWER', src)`, `answerText()` (line 773) | main | `ANSWER · SLIDE 5` | `Up to 30 paying customers` | `GLANCE_FRAMES` `qualifier` |
| ANSWER, no figure | label `ANSWER`, text `<subject> · no figure in materials` (line 777) | main | `ANSWER` | `Margin · no figure in materials` | `LENS_FIXTURES` `no-figure` |
| **CHECK** (a contradiction) | `label('CHECK', src)`, text `<Deck/Notes/Doc> says · <value>` (line 749) | main | `CHECK · SLIDE 4` | `Deck says · 48 hours` | not in the fixtures: built from the code's format |
| **BACK TO** (resume a point) | `label('BACK TO', src)`, `joinTitle` (line 827) | main | `BACK TO · SLIDE 4` | `Traction · first customer` | not in the fixtures: built from the code's format |
| SKIPPED | `label('SKIPPED', src)` (line 836) | main | `SKIPPED · SLIDE 7` | `Pricing · per clinic` | built from the code's format |
| YOUR ANSWER (a deferred question) | `label('YOUR ANSWER', src)` (line 851) | main | `YOUR ANSWER · SLIDE 5` | `Up to 30 paying customers` | built from the code's format |
| Finish or recover a point | `label(null, src)`, text `<point> · <detail>` (lines 798–813) | main | `DECK · SLIDE 4` | `First customer · 48 hours` | `LENS_FIXTURES` `prd-example` |
| **TIME** | label `TIME`, text `N s left · move to <section>` or `Time up · <section>` (line 877) | status | (not shown) | `20 s left · move to ask` | `LENS_FIXTURES` `worst-case` |
| HANDOFF | label `HANDOFF`, text `You're next · <section>` (line 884) | status | (not shown) | `You're next · pricing` | built from the code's format |
| **Teammate note** | from notes-service, drawn as `Sender · text` (`lens/renderer.ts` line 33) | mate | n/a | `Adhvik · Mention the pilot` | `LENS_FIXTURES` `prd-example` |

**Status line states** (`STATUS` in `session/derive.ts`):

| State | Text | When |
|---|---|---|
| **Listening** | `Listening` | during a session, when nothing else needs the status line |
| Ready | `Ready` | before Start, socket open |
| Connecting | `Connecting` | before Start, socket opening |
| Service offline | `Service offline` | before Start, socket closed |
| Ended | `Ended · review on phone` | after End |
| Mic disconnected | `Mic disconnected` | during a session, mic lost (outranks everything) |
| Reconnecting | `Reconnecting` | during a session, socket down |
| Cues offline | `Cues offline` | service down |
| Cues limited | `Cues limited` | service degraded |

The status line shows, in order of importance: a problem (mic, socket, service), then a TIME or HANDOFF cue, then the phase text (`deriveView`, `problem()`, `phaseStatus()`). Before Start and after End, only the status line shows.

### Line order and look

From top to bottom (`lens/layout.ts`): **label, cue, teammate, status**, anchored to the lower part of the 576 × 288 G2 display, with the top kept clear "for the room". Each is one line that never wraps. There's a wider gap between the cue and the teammate line, because they come from different places.

Brightness (`layout.ts`, `renderer.ts`): label 2, **cue 4 (brightest)**, teammate 3, status 2. **When the cue and the teammate line are both showing and focus is on the teammate, the two swap**: the cue drops to 3 and the teammate line rises to 4. This shows which line the next tap will hide.

### The SIM prefix

When `sim` is true, the status line reads `SIM · <status>`, or just `SIM` when there's no status (`renderer.ts` line 34). Example: `LENS_FIXTURES` `simulated-cue` shows `SIM · Listening`.

### What a single tap does

`session.dismiss()` (`model.ts` line 264) **hides the line in focus, not the whole lens**: the AI cue first if one is showing, otherwise the teammate note. Each tap hides one more line. A tap with nothing to hide does nothing. Hiding is UI only: it never tells the cue engine that the cue was spoken. Before Start and after End, a tap does nothing. (`main.ts` line 377, `session.dismiss`)

### What a double tap does

The meaning depends on the phase (`session/exit.ts`, option a):

- **During a session (armed or live): recall.** `session.recall()` (`model.ts` line 316) brings back **the most recently hidden item that's still relevant**, from a stack of hidden items. It skips items that were cleared, whose source has changed, or (for main cues) that belong to an older turn. Whatever is on that line now is hidden in its place, so **a second double tap swaps them back**. If the item was updated while hidden, the newest text shows. With nothing to recall, nothing happens.
- **Before Start and after End: exit.** It opens Even's "close the app?" dialog. Mid-session exits go through the system menu instead.

### Undo: a tap that turns out to be half of a double tap

Some hardware sends a tap just before a double tap. `input/adapter.ts` marks a double tap that comes **within 350 ms** of a tap with `rollbackTap`. `main.ts` then calls `session.undoLastDismiss()` first, which puts the hidden item back exactly as it was, and only then `recall()`. So one double tap is one action, never "hide, then recall". The adapter also drops exact duplicate events within 100 ms.

### When a new cue arrives

Rules from `model.ts` (`promote`, `reconsiderHidden`):

1. **Cues only appear during a pause** (rule 1). A cue that arrives while you're talking waits.
2. **A showing main cue stays** unless the newcomer is from a newer turn or has strictly higher priority (rule 2). The displaced cue waits for a later pause. Priorities: CHECK 9, ANSWER 8, finish 7, recover 6, YOUR ANSWER 6, BACK TO / SKIPPED 5, NEXT 4, TIME / HANDOFF 3.
3. **A new main cue shows even if the previous one was hidden.** The hidden one stays in the recall stack.
4. **An update to a hidden cue** stays hidden if it's still the same pause (with the new text, ready for recall), and waits for the next pause otherwise (rules 4 and 5).
5. **Status line:** the newest TIME or HANDOFF cue replaces older ones.
6. **Teammate line:** the newest waiting note shows; a note nobody has seen yet beats one already read; notes never touch the main line (rule 6).

### Text length and fitting

The G2 lens silently clips anything too long, so every line is fitted to **552 px** (576 − 2 × 12) before it's sent (`lens/fit.ts`, `fitLine()`), using measured widths of the G2 font (`lens/glyphs.json`, `text.ts` `measureText()`):

1. `sanitize()` swaps characters the G2 font lacks (`€` → `EUR `, `→` → `->`, curly quotes → straight).
2. If it doesn't fit, shorten **without changing what it says**, least lossy first: abbreviate (`per month` → `/month`, `customers` → `cust.`, `SPEAKER NOTES` → `NOTES`); drop filler words; drop unprotected words; for cues, drop whole segments with nothing protected (such as the topic before ` · `); for teammate notes, cut at a word and add `...`; as a last resort, keep only the protected words.
3. **Protected words are never dropped:** numbers and the word after them ("48 hours"), currency, negations ("not", "didn't"), percentages and qualifiers next to a number ("up to 30", "paid", "projected", "recurring").
4. The teammate's `Sender · ` prefix is kept, unless it would take more than 40% of the line.

The `too-long` fixtures show it working: `Paying customers this month · 13, up from 4 in the previous quarter after the pilot` must still carry "13".

There are no fixed character limits. G2 fits by pixel width.

## Part 2: the same model on the Rokid lens

### What stays the same

- The **`LensView` shape**, the line order (label, cue, teammate, status), the SIM prefix, the status priority, and the rules for when a cue appears. All of these are independent of the device. In Step 2 the demo frames supply the `LensView`, and the real session model arrives in Step 4.
- **Top of the lens kept clear**, block anchored to the bottom.

### Look

Rokid has one colour (`#40ff5e` on black), and hierarchy comes from opacity (aiui-notes Q3, Colours).

| Line | Font (aiui-notes Q3 tokens) | G2 brightness → Rokid opacity | Notes |
|---|---|---|---|
| label | `label`: 13 px sans-serif, 600 | 2 → **60 %** | |
| cue | `display`: 24 px monospace, 700 | 4 → **100 %** | drops to 60 % when focus is on the teammate line, as on G2 |
| teammate | `body`: 15 px sans-serif | 3 → **60 %**, the sender at 60 % | rises to 100 % when focus is on it |
| status | `body-sm`: 13 px sans-serif | 2 → **40 %** | `Time up` and `Mic disconnected` in bold at 60 % (no red on Rokid) |

- **CHECK:** Rokid has no red, so a CHECK cue gets an **outline** on the cue line (decision 4).
- **ANSWER with no figure:** cue text at 60 %, so it doesn't read as a number (aiui-notes Q3).
- **Width:** 480 − 2 × 12 = **456 px** per line, against 552 px on G2. That's about 30 characters at 24 px monospace (my estimate; card 03 measures it).

### Input on Rokid

From the Studio simulator's key table (aiui-notes, Studio simulator): every gesture sends `GlobalHook` first, then a **tap = `Enter`**, a **double tap = `Backspace`** (Rokid's "back", which closes the agent unless the page calls `preventDefault()`), **swipe forward = `ArrowDown`**, **swipe backward = `ArrowUp`**.

| G2 | Rokid | What Subtext does |
|---|---|---|
| tap → `dismiss()` | `Enter` | Hide the line in focus (cue first, then teammate). `preventDefault()`. |
| double tap during a session → `recall()` | `Backspace` | Bring back the most recently hidden line; a second one swaps back. `preventDefault()`, so Subtext stays open (decision 2). |
| double tap before Start / after End → exit dialog | `Backspace` | Let Rokid's back close Subtext. No dialog of our own. |
| tap + double tap within 350 ms → `undoLastDismiss()` then `recall()` | `Enter` then `Backspace` within 350 ms | Keep the undo. The simulator sends `Backspace` alone, but real glasses might send a tap first. |
| (no G2 equivalent) | `GlobalHook` | Swallow it, change nothing (it comes before every gesture). |
| swipes unused | `ArrowDown` / `ArrowUp` | **Demo mode only:** next and previous demo frame. Outside demo mode, leave them to Rokid. |
| duplicate events within 100 ms dropped | | Keep that guard (cheap). |

In Step 2 there's no live session, so **demo mode stands in for "live"** until the last demo frame, `Ended · review on phone` (decision 2).

### What Step 2 copies from G2 and what it changes

- **Copies, into `glasses-rokid/lib/`**, with a comment naming the G2 file: `LensView`, `TeammateLine`, `EMPTY_VIEW` and `STATUS` (`view.ts`, `derive.ts`); the renderer's line rules (Sender prefix, SIM prefix, focus swap); and a small hidden-line stack for hide, recall, swap and undo, modelled on `model.ts`.
- **Doesn't copy yet:** the full `SessionModel` (pauses, turns, priorities, notes queue). That arrives with real cues in Step 4.
- **Text fitting:** `fit.ts`'s rules carry over, but its widths come from the G2 bitmap font, which doesn't apply to Rokid (decision 1).

## Decisions needed from Abhi

1. **Long lines: shorten smartly, or just cut with "…"?**
   - (a) **Recommended:** port G2's `fit.ts` rules (abbreviate, drop filler and topic words, never drop numbers or "not") with a width estimate for Rokid's fonts, and keep CSS "…" as a safety net. Long cues stay one line and keep their number.
   - (b) CSS "…" only. Simpler, but a long cue could lose its number off the end, for example `Paying customers this month · 13, up from…` keeps the 13, but `Recurring revenue from all the pilot clinics · $30/month` could cut the price.
   - (c) Allow cues to wrap onto a second line. Rokid's docs say there's no line clamping, so the lens could grow unpredictably; not recommended.
2. **Double tap during a pitch when nothing is hidden.**
   - (a) **Recommended:** during a session (and in demo mode before the last frame), a double tap **never** closes Subtext: it recalls if there's something to recall and otherwise does nothing. Closing works only after the pitch ends (or from the last demo frame). Safest on stage.
   - (b) What the code does today: a double tap with nothing hidden falls through to Rokid's back and closes Subtext. An accidental double tap mid-pitch would close the app.
3. **One tap: hide the line in focus (like G2), or hide everything?**
   - (a) **Recommended:** like G2. The cue goes first, then the teammate note, one per tap.
   - (b) One tap hides the whole block (what the hello-lens does now). Simpler, but a student who only wanted the cue gone also loses the teammate's note.
4. **CHECK outline: 1 px or Rokid's "highlight card"?**
   - (a) **Recommended:** 2 px green outline with an 8 % green fill, Rokid's own `card-highlight` style (aiui-notes Q3).
   - (b) A thin 1 px outline, no fill. Quieter, but may not stand out at 30° field of view.
5. **Status line size:** 13 px (`body-sm`, **recommended**) or 11 px (`caption`, the docs' smallest, which may be too small to read; aiui-notes Q3 flags it).
6. **Demo frame order:** card 04 plans NEXT → ANSWER → CHECK → BACK TO → TIME → teammate note → Listening, then Ready / Connecting / Service offline / Mic disconnected / Ended, then the worst case. Should it also include **SKIPPED, YOUR ANSWER, HANDOFF and the SIM frame** (recommended: yes, at the end, so every case is checked once)?

## Decisions (Abhi, December 4, 2026): all six recommended options

1. **Long lines:** port G2's `fit.ts` rules (never drop numbers, negations or qualifiers) with a width estimate for Rokid's fonts, and keep CSS "…" as a safety net. One line per field.
2. **Double tap:** during a session, and in demo mode before the last frame, a double tap never closes Subtext. It recalls if something is hidden and otherwise does nothing. Closing works only after the pitch ends (the `Ended · review on phone` frame in the demo).
3. **One tap:** hides the line in focus, as on G2: the cue first, then the teammate note.
4. **CHECK:** a 2 px green outline with an 8 % green fill (Rokid's `card-highlight`).
5. **Status line:** 13 px (`body-sm`).
6. **Demo frames:** the planned order, plus SKIPPED, YOUR ANSWER, HANDOFF and the SIM frame at the end.

## Review decisions (Abhi, December 4, 2026, after card 12): all five recommended options

Made after reviewing all 26 demo frames in AIUI Studio's simulator (`docs/rokid/shots/step2/studio/`). Card 13 applies them.

1. **Labels:** always shortened to "KIND · REF" (for example `SCRIPT · PARA 6`), even when the full label fits.
2. **Something-hidden marker:** a small, dim marker at the end of the status line while any line is hidden.
3. **Double tap with nothing to bring back:** briefly flash the status line (about half a second), so the student knows the tap registered. It still never closes Subtext mid-pitch.
4. **Leaving before the pitch starts:** a double tap also closes Subtext on the before-Start frames (Ready, Connecting, Service offline), as the G2 app does. During the pitch it still never closes. This updates decision 2 above.
5. **Faint lines** (label 60 %, status 40 %, both 13 px): unchanged for now; judge them on the real glasses.
