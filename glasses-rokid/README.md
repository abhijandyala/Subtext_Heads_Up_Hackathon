# Subtext for Rokid Glasses (AIUI agent)

The lens side of Subtext on Rokid Glasses, built as an AIUI agent. See [docs/rokid/build-path.md](../docs/rokid/build-path.md) for the plan (path A) and [docs/rokid/aiui-notes.md](../docs/rokid/aiui-notes.md) for the Rokid facts behind it.

**Right now:** one full-screen page that draws a demo frame from `lib/demo.ts` (it opens on NEXT) through `lib/lines.ts`: label, cue, teammate and status lines at the bottom of the lens. Before card 05 it was the hello-lens skeleton, which showed

```
NEXT · SLIDE 3
Traction · School pilot
```

at the bottom of the 480 × 352 lens, in Rokid's monochrome green (`#40ff5e`, with opacity for hierarchy).
Temple controls, as on the G2 app (`lib/taps.ts`, `lib/nav.ts`; [step2-lens-spec.md](../docs/rokid/step2-lens-spec.md)):
- **Tap** (`Enter`): hides the line in focus, the cue first, then the teammate note, one line per tap. When the focus is on the note (the note is drawn brighter), the note goes first. Before Start and after End, a tap does nothing.
- **Double tap** (Rokid sends `Backspace`): brings back the most recently hidden line; another double tap brings back the one before. If a tap came less than 350 ms earlier, it was probably half of the double tap, so it's undone first. With nothing hidden it does nothing. **It never closes Subtext during a pitch or before Start.**
- **Double tap on the Ended frame** (`Ended · review on phone`): left to Rokid's back, which closes Subtext. That's the only way a double tap exits.
- **Swipe forward / back** (`ArrowDown` / `ArrowUp`), demo mode only: next / previous demo frame. A new frame shows every line again.
- `GlobalHook` (sent before every gesture) is swallowed, and the same key twice within 100 ms is ignored as a repeat.
- **To revisit on real glasses:** if they send a double tap as two quick `Enter`s instead of `Backspace`, that will hide two lines instead of recalling.
- **"Hi Rokid", "乐奇" or a touch wake** don't open Rokid's assistant while the cue page is open: `onVoiceWakeup` calls `preventDefault()` (`WAKE_GUARD`). Still to verify on the glasses.
- Switches at the top of `pages/cue/index.ink`:
  - `DEMO`: swipes step through the demo frames, and a dim "Tap to hide · double tap to show" hint sits at the bottom.
  - `DEBUG`: a small line with the frame id and the last key or wake word, to check the real glasses' key mapping. Turn it off for the demo video.
  - `WAKE_GUARD`, `LENS_HEIGHT` (`'viewport'` by default: the cue block sits at the bottom of whatever screen height the host gives) and `START_FRAME`.

There's no microphone or server yet; those come in Step 4.

## Files

| File | What it is |
|---|---|
| `AGENTS.md` | The agent's identity and description (how Rokid's assistant knows to open it) |
| `app.json` | Registers the one page, `pages/cue/index` |
| `app.js` | App lifecycle (nothing yet) |
| `pages/cue/index.ink` | The cue page: markup, styles and key handling |
| `lib/view.ts` | `LensView`, `TeammateLine`, `EMPTY_VIEW` and `STATUS`, copied from the G2 app (`glasses-app/src/lens/view.ts`, `session/derive.ts`) |
| `lib/lines.ts` | Turns a `LensView` (plus which lines are hidden) into the lines the page draws (role, fitted text, opacity, CHECK and bold flags), and `pageRows()` into the rows the page renders with `ink:for` |
| `lib/fit.ts` | Shortens a line to the 456 px lens without changing what it says (never drops numbers, "not" or "up to"). Ported from G2's `lens/fit.ts`, with Rokid font widths measured in aix preview |
| `lib/demo.ts` | 26 demo frames covering every cue type and status, copied from the G2 fixtures (or written in their style, marked "new"), ending on `Ended · review on phone` |
| `lib/nav.ts` | Demo navigation: swipe forward (`ArrowDown`) and back (`ArrowUp`) step through the demo frames, clamped at both ends |
| `lib/taps.ts` | Tap / double-tap / button logic, kept pure so it can be tested |
| `lib/*.test.ts` | Tests (Node's built-in runner) |
| `.aixignore` | Keeps tests, README and build output out of the package |

## Commands

Needs Node 20+. The AIX CLI runs through `npx`, so nothing is installed globally.

```bash
npm test          # tap-logic tests
npm run check     # aix check: structure, JS/TS syntax, permissions
npm run preview   # aix preview --dev --launch: local browser preview with simulated temple keys
npm run pack      # aix pack -> subtext.aix (git-ignored)
```

In the preview, the buttons on the right are the simulated temple controls: **Enter** sends `Enter` (tap: hides the cue), **←** sends `Backspace` (Rokid's double tap: brings it back), **↓** sends `ArrowDown` (swipe forward: next demo frame) and **↑** sends `ArrowUp` (swipe backward: previous frame). With `DEMO = false` in `pages/cue/index.ink`, the arrows are left to Rokid.

## Import into AIUI Studio Global (you do this; nothing has been uploaded)

**Option 1: Import from local folder**
1. Open **https://aiui-global.rokid.com** and sign in with abhijandyala@gmail.com. The address must say **aiui-global**.
2. Click the green **New Agent** button at the top left, then **Import from local folder**.
3. Pick this folder: `Desktop/Dorahacks_HeadsUpHackathon/glasses-rokid` (the one that contains `app.json`).
4. If the browser asks for folder access, allow it.
5. When **subtext** appears in the left list, open **Simulator**. Use its temple controls to tap once (cue hides) and twice (cue comes back).

**Option 2: Import from GitHub**
1. Same sign-in, then **New Agent → Import from GitHub**.
2. Paste `https://github.com/abhijandyala/Subtext_Heads_Up_Hackathon/tree/abhijandyala/glasses-rokid` and click **Confirm Import**.
3. **Switch Studio to 中文 first** (account menu, bottom left → Language). In English, Studio 1.4.0 has a bug: a branch-plus-folder URL fails with "GitHub ref not found", because its fallback compares against the untranslated Chinese error text. Switch back to English after the import.
4. A GitHub import is read-only. To pick up new commits, import it again.

**Later, on real glasses** (Step 6, after the glasses arrive):
1. In Studio: **Build & Review** → package the AIX → **Save** (fill in name "Subtext" and a category first).
2. Phone: **Hi Rokid → Settings → Developer Options → AIUI → Update glasses resource**, and wait for "Agent resource package downloaded successfully".
3. Say "Hi Rokid, open Subtext".

Or, over ADB with the dev cable: `npx @yodaos-pkg/aix-cli@0.13.0 install .`

## Known Rokid quirks hit so far

- **AIUI's TypeScript can't mix a type and a value in one import.** `import { a, type B } from '…'` fails at runtime with "Unsupported TypeScript feature: mixed type/value imports". Split it into `import { a }` plus `import type { B }`. `aix check` doesn't catch this; only `aix preview` does.
- **Rokid's temple gestures, as Studio's simulator sends them:** every gesture sends `GlobalHook` first, then a tap sends `Enter`, a double tap `Backspace`, a forward swipe `ArrowDown` and a backward swipe `ArrowUp`. Still to confirm on real glasses.
- **The simulator screen is 480 × 640 (portrait).** The cue page is laid out for 480 × 352, so the cue sits mid-screen. Check this on real glasses.
- **Ink draws a `<text>` nested inside another `<text>` on top of it**, instead of inline. Put differently styled parts side by side as sibling `<text>`s in a flex row (the teammate line does this).
- **macOS `.DS_Store` files get packed** unless they're listed in `.aixignore`.
- **Studio needs the developer account linked to a Hi Rokid account.** Until it is, Rokid's agent list API answers code 40003 "必须绑定海外账号" (must link an overseas account), so Studio shows "No agents yet", import fails with "云端智能体列表尚未就绪" (the cloud agent list isn't ready) and "Create with AIUI Coding" fails with "新建智能体失败". Fix: open `https://account-web.rokid.com/?lang=en&checkbind=1`, then in **Link Hi Rokid Account** enter the Hi Rokid app's email and the 6-digit code it sends.
