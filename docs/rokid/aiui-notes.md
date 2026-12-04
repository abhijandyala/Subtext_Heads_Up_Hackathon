# AIUI notes for Subtext on Rokid Glasses

What we learned from Rokid's AIUI docs while porting Subtext (speaking cues for students pitching at college pitch competitions and demo days) to Rokid Glasses for the Rokid Glasses Hackathon. Final submission is December 17, 2026 at 11:59 PM ET.

Every fact names the doc page it came from. The docs were read on December 3, 2026, at docs version 0.22.0 (marked "Preview"). Doc pages are under `https://open.rokid.com/aiui/guide/...` with `?version=latest&lang=en-US`.

## Basics

### What an AIUI agent is

AIUI is Rokid's UI framework for building AI agents for Rokid Glasses. An agent is an AI assistant built around one user goal, and AIUI lets it show cards, pages and interactions as well as talk. (Introduction, `quickstart/intro`)

Developers can design screens in advance; the AI does not have to generate every page on the fly. Anyone who knows web or WeChat Mini Program development will recognize the approach: AIUI supports common Web APIs and some WeChat Mini Program components and APIs. (Introduction)

### The two ways an agent shows up

**In the chat ("conversational AIUI").** A page declares itself as a tool the model can call, using a `description` and a `schema.data` in the page's `<script def>`. When the user asks something that fits, Rokid's assistant drops that page into the conversation as an interactive card, such as a weather card with a Refresh button. The page receives its inputs in `onLoad(query)`. Rokid recommends this for light interactions: weather, itinerary confirmations, search results, to-do confirmations, small forms. The chat's own voice features come for free. (AIUI in Chat, `quickstart/first-chat`)

**As its own screen ("immersive AIUI").** The whole agent is opened directly, based on the description in the agent's `AGENTS.md`, and it starts on the first page listed in `app.json`. It runs in its own, separate context. (Immersive AIUI, `quickstart/first-immersive`)

> **Key fact for Subtext:** in immersive mode, voice is up to the developer. If the agent needs speech recognition (ASR), a language model or text-to-speech, the developer must build the whole voice pipeline themselves with **SSE, WebSocket and fetch**: capture the user's input, send it to their own model or backend, receive streaming results, update the screen, and play speech. Rokid says this costs more work but allows full customization. (Immersive AIUI)

Subtext is an immersive agent: a cue screen that stays up for a whole pitch and listens the entire time. That means using our own speech-to-text and cue engine over WebSocket, which matches what we already built for Even G2. The docs list WebSocket, SSE and fetch as the way to do it. Whether an agent can get **raw microphone audio** is not on these pages; that's build question 1 (card 06).

### The other building blocks

From the project layout in the QuickStart (Build with AIUI Studio, `quickstart/quickstart`):

- **Pages** (`pages/`): screens and their interactions. A page is usually one `.ink` file with four parts: `<script def>` (page settings, plus `description` and `schema` if it's a chat tool), `<script setup>` (data and handlers, like a Mini Program `Page({ data, onLoad, ... })` with `this.setData`), `<page>` (WXML-style markup with `{{ }}` bindings, `ink:if`, `ink:for`, `bindtap`), and `<style>` (CSS). A page can also be split into `.wxml`, `.wxss`, `.js` and `.json` files.
- **Widgets** (`widgets/`): small standalone views, such as a weather view, each one `.ink` file.
- **Agent Workers** (`workers/`): scripts that run tasks without a screen.
- **`AGENTS.md`**: the agent's identity, job and limits; in immersive mode, its description is what opens the agent.
- **`app.json`**: registers pages, widgets and workers, and sets window options. The first entry in `pages` is the home page.
- **`app.js`**: app-level logic, such as what happens when the agent starts.
- **`assets/`** for images and audio, and optionally **`components/`** for reusable pieces.

### Where agent code runs

These five pages don't say whether an agent's code runs on the glasses, the phone or Rokid's cloud. They only say you preview in the browser, then load the agent onto the glasses through the Hi Rokid phone app. At the workshop, Weiqi said most agents work together with the paired phone, and that cloud or offline is up to the developer. Card 02 (Agent Runtime) should settle this.

### How Rokid expects you to build and import

There are three ways to start a project in AIUI Studio Global (`https://aiui-global.rokid.com`) (QuickStart):

| Starting point | Method |
|---|---|
| No project yet | **Create with Coding** (Rokid's built-in AI, "AIUI CODING") |
| A project on your computer | **Local import**: pick the folder that contains `app.json`. The browser may ask for folder access. |
| A project on GitHub | **GitHub import**: repository URL, branch or tag, and the folder with `app.json` |

**Making a project on our own machine:** with Node.js 20 or later, run `npm create @yodaos-pkg/aiui-agent@latest my-agent` to get a starter project, then import that folder. (QuickStart; also AIUI in Chat and Immersive AIUI)

**Developing with our own AI tools:** Rokid publishes an `aiui-dev` skill that teaches coding agents (like Claude Code) AIUI's project structure, `.ink` pages, WXML/WXSS, built-in components, Web and `wx.*` APIs (network, voice, camera, Canvas, storage, routing) and its design rules for wearables. Install it into a project with `npx skills add https://github.com/jsar-project/AIUI/tree/main/skills/aiui-dev`. (Developing with AI, `quickstart/ai-dev`)

**Likely cause of our "Create with Coding" error:** the QuickStart says, "The first time you use AIUI CODING, download and enable the built-in aiui-dev skill." We never did that before our three attempts failed with `EXECUTION_FAILED: 新建智能体失败` ("creating the agent failed"). That's the first thing to try if we ever want to use AIUI CODING. We don't need it, though: local import is the documented path for code we write ourselves. (QuickStart)

### From preview to glasses

All from the QuickStart:

1. **Preview** in Studio's device simulation panel. Its controls simulate voice and **temple controls**, and a lighting setting checks that text stays readable. Errors show in the console and network log.
2. **Build & Review:** package the **AIX** file, wait for the upload to finish, and save the agent's information.
3. **On the phone:** Hi Rokid › **Settings › Developer Options › AIUI › Update glasses resource**, then wait for "Agent resource package downloaded successfully".
4. **On the glasses:** open the agent **by voice, by name**. If you see the previous build, re-check the upload and save, then update again.
5. **Publishing to the Hi Rokid Agent Store** (not needed for the hackathon): name, category, description, opening message, icon, a reason for each permission, and 3–5 preview files including at least one image and one video. Then Submit for Review.

### What this means for Subtext

- Build Subtext's lens as an **immersive AIUI agent**: one page that shows the current cue, opened by voice by name.
- Keep our own speech-to-text and cue engine, reached from the agent over **WebSocket** (or SSE plus fetch). The docs name this as the immersive pattern.
- Write the project ourselves, using Rokid's `aiui-dev` skill for guidance and `npm create @yodaos-pkg/aiui-agent` as the starting point, and bring it in with **local import** or **GitHub import**. We don't depend on AIUI CODING.
- Still open: raw microphone access (card 06), whether WebSocket works from the glasses (card 07), the display size and refresh rate (card 08), and which temple or touch events reach a page (card 09).
