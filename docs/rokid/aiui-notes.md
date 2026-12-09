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

## Structure and runtime

Sources: Overview (`guide/overview`), Concepts (`guide/concepts`), Code and Project Structure (`guide/structure`), Agent Framework pages (`guide/framework/intro`, `/category`, `/logic`, `/ui`, `/full-color`), Agent Runtime pages (`guide/runtime`, `/env`, `/js`, `/mechanism`), and three Framework reference pages they link to: app.json (`framework/open-agent-format-app-json`), Page Lifecycle (`framework/open-agent-format-page-lifecycle`) and Agent Worker (`framework/open-agent-format-agent-worker`). Those three reference pages show their full text but report HTTP 404 to the browser, so they may move.

### How AIUI is put together

AIUI is four layers working in one loop: the **agent definition** (who it is, in `AGENTS.md`), the **interface** (cards, pages, widgets, status hints), the **runtime logic** (what happens on taps, network results and state changes), and the **underlying capabilities** (speech recognition, speech synthesis, language models, network, BLE, sensors, camera, rendering). Rokid describes it as an "intent-driven" framework: the user states a goal, and the agent picks how to answer, whether with text, voice or a screen. (Overview)

The parts you build with are the Agent Framework, the Ink runtime that executes everything, built-in components, APIs (networking, storage, device, AI, canvas and media), design guidelines, and developer tools. (Overview)

### The files an agent needs

A starter project from `npm create @yodaos-pkg/aiui-agent` contains: (Code and Project Structure)

| File | What it's for |
|---|---|
| `AGENTS.md` | The agent's identity, capabilities, instructions and boundaries. Its description is how an immersive agent gets opened. |
| `app.json` | Lists pages (the first is the default, or set `entryPagePath`), window settings, **permissions**, widgets and Agent Workers |
| `app.js` | App-level logic: `onLaunch`, `onShow`, `onHide`, `onError`, plus shared `globalData` |
| `package.json` | Project info and dependencies |
| `pages/index/index.ink` | The home page |

Optional extras: `widgets/` (small views, sized `1x1` or `1x2`, declared in `app.json`), `workers/` (Agent Workers, background scripts with no screen), `components/` (reusable pieces), `assets/` (images, audio) and `app.wxss` (shared styles). Paths in `app.json` must match the real file locations. (Code and Project Structure; app.json)

**Permissions are declared in `app.json`**, for example `"permissions": ["RECORD_AUDIO", "INTERNET"]`. The names are case-sensitive, and `RECORD_AUDIO` is the one for capturing audio with the microphone. Declaring a permission doesn't grant it: the user or device may still refuse, so the code must handle denial. Declarations are read when the app starts, so editing them doesn't affect a running session. Not every network API checks `INTERNET` yet. (app.json)

**Checking and previewing locally:** with the AIX CLI installed, `aix check .` validates the project and `aix preview .` serves a local preview at a URL it prints. (app.json) This means we can test without AIUI Studio.

### The one-file page format (`.ink`)

A page is usually a single `.ink` file. A page can also be split into `.wxml`, `.wxss`, `.js` and `.json` files at the same path, and if both forms exist, the `.ink` file wins. (Code and Project Structure)

- `<script def>`: page or widget settings, plus `description` and `schema` when the page is a chat tool.
- `<script setup>`: `export default { data: {...}, onLoad(query) {...}, handlers... }`. You read state with `this.data` and change it with `this.setData({...})`. Changing `this.data` directly doesn't reliably update the screen. (Runtime Mechanism; Logic Development)
- `<page>` (or `<widget>`, never both): WXML markup with `{{ }}` bindings, `ink:if` / `ink:elif` / `ink:else`, `ink:for` (with `item` and `index`), and events like `bindtap`. (UI Development)
- `<style>`: WXSS, which is CSS-like with classes, `@import` and the `rpx` unit (the viewport is 750rpx wide). Media queries `(color)` and `(monochrome)` handle different displays. (UI Development; Full-Color Adaptation)

**Under the hood:** the logic layer runs in **QuickJS**, a small JavaScript engine, and the view (WXML/WXSS or `.ink`) runs in the **Ink rendering engine**. Logic updates state, and the view redraws from it. Rokid says this split suits "voice state changes, streaming text updates, tool-call results and continuous partial UI refreshes", which is exactly Subtext's pattern. (Agent Framework intro)

### Lifecycle

**Page** (Page Lifecycle; Logic Development; Runtime Mechanism):
- First open: `onLoad(query)` → `onShow()` → `onReady()`. `onLoad` runs once per page and reads the parameters the page was opened with. `onReady` runs once, after the first frame is actually on screen.
- Hidden, or moved to the background: `onHide()`. Back again: `onShow()`.
- Closed: `onUnload()`. Clear timers and release resources here.
- `setData()` and the frame appearing on screen are separate moments, so don't assume the screen has updated the instant you call it.

**App** (`app.js`): `onLaunch` when the agent starts, `onShow` and `onHide` when it comes back or goes to the background, `onError` for script errors, and `globalData` for shared values. (Logic Development; app.json)

**Widget:** `onCreate()`, `onAttach()`, `onDetach()`, `onDestroy()`. Attach and detach can repeat. (Logic Development)

**Agent Worker** (Agent Worker; Logic Development):
- Declared in `app.json` under `agentWorkers`, with `name`, `script`, `trigger: { "type": "open" }` (the only trigger so far) and `lifetime`.
- Only **one** open-triggered worker per agent.
- `onOpen(event)` runs each time a page or widget opens. Any async work must be registered with `event.waitUntil(promise)` before `onOpen` returns.
- `lifetime: "instant"` stops once that work is done. `lifetime: "foreground"` **keeps running while the agent has an open page or widget**, which is meant for "shared connections and continuous listeners". **`background` is reserved and not supported yet**: using it fails validation.
- A worker can use timers, Promises, console, performance, **fetch and WebSocket**, URL, text encoding, Web Crypto, WebAssembly and project ES modules.
- A worker **cannot** do UI, `window` or `document`, routing, or **media capture**. It keeps values on `this` while running; use storage for anything that must last.

### Writing logic: JavaScript and TypeScript

From JavaScript (`guide/runtime/js`):
- Modern JavaScript works: Promise, async/await, ES modules (`import` and `export` between project files), Map and Set, `?.` and `??`, BigInt.
- **TypeScript is supported:** `.ts` modules can be imported directly, and `<script setup lang="ts">` works. The runtime strips the types but doesn't type-check, so run `tsc` ourselves. **TSX isn't supported.**
- **Not every browser API exists**, so check each API's doc page before relying on it. (Agent Runtime)
- WebAssembly is supported. An `offload` helper from `ink:compiler` speeds up number-crunching loops.

### Runtime limits that matter to us

- **2-second limit on synchronous JavaScript:** since AIUI 0.20, code that runs without yielding for more than 2,000 ms gets **killed**, and the instance is torn down with no cleanup. Big jobs must be split into batches with `setTimeout(…, 0)` between them. Awaiting a network reply doesn't count toward the limit. (JavaScript)
- **No true background running:** workers live only while a page or widget is open (`foreground`). When Subtext's cue page closes, any open connection goes with it. (Agent Worker)
- **One open-triggered worker per agent.** (Agent Worker)
- **Media capture only from a page**, not a worker. If we record the microphone on the glasses, the page does it. (Agent Worker)
- **Memory:** no number is given on these pages. To check on the real glasses later.
- **The simulator isn't the device:** Rokid says to check voice, temple controls, camera, readability, performance and bad-network behaviour on real glasses. (Runtime Environment)

### Where the code runs

The docs say the runtime runs the agent "in a device or development environment", meaning AIUI Studio's web simulator or Rokid Glasses. Logic runs in QuickJS and the view in the Ink renderer. (Agent Runtime; Runtime Environment; Agent Framework intro) None of these pages says whether that engine sits on the glasses or on the paired phone. At the workshop, Weiqi said most agents run together with the phone. We'll confirm on the device.

### Display reference (more in card 08)

Rokid Glasses 1 and 2 use a **monochrome green** display with a full-screen reference size of **480 × 352** logical units. Hierarchy comes from opacity, outlines and type. Black emits no light, so it shows as see-through. Rokid Color (full colour) uses the same 480 × 352. Lay out in logical units, never physical pixels. (Full-Color Adaptation) For comparison, Even G2's lens is 576 × 288.

### What this means for Subtext

- **One page, `pages/cue/index.ink`,** holds the current cue in `data`, updates it with `setData`, and is opened by voice. Its logic is in TypeScript, imported as `.ts` modules, and type-checked by us.
- **Connection to our server:** a `foreground` Agent Worker could hold the WebSocket to our cue server for as long as the cue page is open. The page can also open it directly. Either way, the connection only lives while the page is open, which suits a pitch.
- **Microphone:** declare `RECORD_AUDIO` and `INTERNET` in `app.json`. Capturing on the glasses must happen in the page, because workers can't capture media. The exact audio API is card 06's job ("Media Capture").
- **Stay under the 2-second limit:** keep each synchronous step short. Our cue logic is small, and the heavy lifting (speech-to-text, matching) stays on our server.
- **Test locally first:** use `aix check` / `aix preview` (cards 04 and 11) before touching AIUI Studio.

## Capabilities

**Source:** the AIUI docs are published from GitHub at `yodaos-project/AIUI` (folder `documentation/`; read at commit `c3cd000`, December 4, 2026). Paths below are relative to `documentation/`: guide pages under `0-guide/basic/`, the API reference under `3-api/`, and the framework reference under `1-framework/`. The site's "Core Capabilities" section covers Network, Storage, Modules, Device (Bluetooth, IMU), AI (speech recognition, speech synthesis, LLM), Canvas and Data Prefetch. Media capture, permissions and input events live in the API and framework reference, which I read too because they decide Subtext's design.

### Summary

| Capability | API | Declare in `app.json` | Limits and notes |
|---|---|---|---|
| **HTTPS** | `fetch()` (recommended) or `wx.request` | `INTERNET` (not every network API checks it yet) | HTTPS required in production. Set timeouts, because glasses networks can be unstable. Store agents need their request domains on an **allowlist** in the developer console. (`0-guide/basic/network/usage`) |
| **Server-sent events** | `EventSource`, `wx.createEventSource` | `INTERNET` | For one-way streams pushed by the server. (`3-api/network`) |
| **WebSocket** | `new WebSocket('wss://…')`, `wx.connectSocket` | `INTERNET` | Two-way, real-time. `ws`/`wss` only. Rokid recommends a typed message format, explicit reconnects, a heartbeat, and closing on page unload. (`3-api/network/websocket`) |
| **Streams** | Web Streams | none | Reading and writing data in chunks, such as live text or **audio chunks**. (`3-api/network`) |
| **LAN** | none | none | **Not supported** yet. No talking to devices on the local network. (`0-guide/basic/network/lan`) |
| **Storage** | `wx.setStorage`/`getStorage`/`removeStorage`/`clearStorage` (plus `…Sync` versions); `localStorage` | none | JSON-serializable data. `getStorageSync` returns `undefined` for a missing key. (`0-guide/basic/storage`) |
| **Modules** | ES modules (`import`/`export`), dynamic `import()`, npm packages with an ESM entry | none | **No `require()` or `module.exports`.** **No top-level `await`.** Imports without an extension try `.js`, then `.ts`. (`0-guide/basic/module`) |
| **Canvas** | `<canvas canvas-id>` + `wx.createCanvasContext()` (2D) | none | You must call `ctx.draw()` to render. WebGL and OffscreenCanvas aren't available yet. Keep backgrounds transparent, and draw rarely to save power. (`0-guide/basic/canvas`) |
| **Bluetooth LE** | `navigator.bluetooth.requestDevice()`, `scanDevices()`, GATT | none listed | Searching and first connection need the screen to be interactive. (`0-guide/basic/device/bluetooth`) |
| **IMU (motion sensors)** | `Accelerometer`, `Gyroscope`, `AbsoluteOrientationSensor` (`{ frequency: 60 }`, `reading` event) | none listed | The simulator returns fake values. Rates vary by device. Stop the sensor when done, to save power. (`0-guide/basic/device/imu`) |
| **Microphone recording** | `navigator.mediaDevices.getUserMedia({ audio })` + `MediaRecorder`, or `wx.media.getRecorderManager()` | **`RECORD_AUDIO`** | See "Microphone" below. (`3-api/media/media-capture`) |
| **Camera** | `getUserMedia({ video })`, `ImageCapture`, `MediaRecorder` | `CAMERA` | Photos, frames, barcode scanning, video. (`3-api/media/media-capture`) |
| **Permission state** | `navigator.permissions.query({ name: 'microphone' \| 'camera' \| 'geolocation' })` | n/a | Only reads the state; it never shows a dialog. A permission is asked for by calling the real API, such as `getUserMedia`. (`3-api/permissions`) |
| **Speech recognition (ASR)** | `SpeechRecognition` (simple); `SpeechRecognitionSession` (fed our own audio chunks) | `RECORD_AUDIO` | Built in. `lang: 'en-US'`, interim results, custom phrases, VAD segmentation and context updates. (`0-guide/basic/ai/asr`; `3-api/ai/speech-recognition`) |
| **Speech synthesis (TTS)** | `speechSynthesis.speak(new SpeechSynthesisUtterance(text))` | none listed | `lang`, `rate`, `pitch`, `volume`, `voice`. (`0-guide/basic/ai/tts`) |
| **Language model** | `LanguageModel.availability()` / `create()` / `prompt()` / `promptStreaming()`, tools via a `toolcall` event | none listed | One active request per session. Uses a default model if the runtime provides one. (`0-guide/basic/ai/llm`) |
| **Data prefetch** | none | none | **Not supported.** Start requests early in `onLoad` or `onShow` instead. (`0-guide/basic/prefetch`) |

### Flag: microphone audio

- **Yes, an agent can record the glasses' microphone and stream it out live.** It's a page-level capability: Agent Workers can't capture media. (`3-api/media/media-capture`; `1-framework/.../agent-worker`)
- **Web style:** `getUserMedia({ audio: true })`, then `new MediaRecorder(stream, { mimeType: 'audio/ogg;codecs=opus' })` and `recorder.start(250)`. A `dataavailable` event fires **every 250 ms** with an encoded `Blob`, which we can send straight up a WebSocket. Supported recording formats: `audio/wav` and `audio/ogg;codecs=opus` (plus two video formats). (`3-api/media/media-capture`)
- **wx style:** `wx.media.getRecorderManager().start({ sampleRate: 16000, numberOfChannels: 1, format: 'opus', frameSize: 250 })`, which gives **16 kHz mono Opus** frames as `ArrayBuffer`s, with an initialization header from `onHeader()` first. Send the header, then the chunks, in order. (`3-api/media/media-capture`)
- **Microphone modes:** `microphoneMode: 'wearer'` (the default, focused on the wearer's own voice), `'far-field'`, `'near-field'` or `'omnidirectional'`, plus `echoCancellation`. **This matters for Subtext:** the default `wearer` mode may weaken a judge's voice from across the room, but we need to hear the judge's questions. Try `'far-field'` or `'omnidirectional'` on the real glasses, and read the actual settings with `track.getSettings()`. (`3-api/media/media-capture`)
- **Conditions:** media capture is available once the agent opens in the `_blank` target (full screen), and **not** when `app.config.lifetime === 'cut'`. If the permission is refused, the call rejects. (`3-api/media/media-capture`)
- **Built-in speech-to-text:** Rokid's own `SpeechRecognitionSession` takes the same audio chunks, with `lang: 'en-US'`, interim results, **custom phrases** (useful for slide terms) and VAD-based segmentation. We could run it on the glasses as a backup to, or a replacement for, Deepgram. (`3-api/ai/speech-recognition`)

### Flag: fetch and WebSocket to outside servers

- `fetch`, `EventSource` and `WebSocket` (`wss://`) all reach **any internet server**. There's nothing Rokid-only about them. (`3-api/network`; `3-api/network/websocket`)
- **No Wi-Fi needed:** when the glasses are linked to the Hi Rokid app over Bluetooth, **all requests go out through the phone's connection automatically**, with no extra setup. Rokid's network page mentions this for HTTPS. Whether WebSocket also goes through the phone is likely but not stated, so we'll test it on the device. (`0-guide/basic/network/usage`; `3-api/network`)
- **HTTPS (and WSS) is required in production.** Our Railway server will provide that.
- **A domain allowlist is needed only when publishing to the Agent Store**, not for the hackathon's debug builds. (`0-guide/basic/network/usage`)
- **No LAN**, so the glasses can't reach a server on your laptop's local Wi-Fi address. The backend has to be on the internet, such as Railway. (`0-guide/basic/network/lan`)
- Agent Workers can use `fetch` and `WebSocket` too, so a `foreground` worker can hold the connection while the page is open. (`1-framework/.../agent-worker`)

### Flag: touch and IMU input

- **Taps on screen elements:** `bindtap` and `catchtap`, or `addEventListener('tap')`. A tap is a completed touch or click; drags of more than 8 logical pixels don't count. (`1-framework/open-agent-format/page-events`)
- **Keys and buttons:** page-level `onKeyDown(event)` and `onKeyUp(event)` with `event.code`. Some keys have built-in behaviour on `keyup`, such as back, which a page can block with `event.preventDefault()`. The exact codes for the temple touchpad are for card 09. (`page-events`)
- **Voice or touch wake-up:** `onVoiceWakeup(event)`, where `event.keyword` is `'Hi Rokid'`, `'乐奇'`, or `'clickAiAssist'` for a touch wake. (`page-events`)
- **Head gestures:** call `this.enableWorldAwareness()` in `onLoad`, then handle **nods and shakes** in `onHeadGesture`, with tracking state in `onHeadGestureStateChange`. (`page-events`)
- **Raw motion:** `Accelerometer`, `Gyroscope` and `AbsoluteOrientationSensor` at around 30–60 Hz. (`0-guide/basic/device/imu`)

### What this means for Subtext

- **Audio path on the glasses:** `RECORD_AUDIO` → `getUserMedia` (try `far-field` or `omnidirectional` to catch judges) → `MediaRecorder` Ogg/Opus at 250 ms chunks → a `wss://` WebSocket to our speech service on Railway, which feeds Deepgram (Deepgram accepts Ogg/Opus) and the cue engine → cue JSON back on the same socket → `setData` on the cue page.
- **Plan B for speech-to-text:** Rokid's built-in `SpeechRecognitionSession` (`en-US`, custom phrases from the deck) on the glasses, sending only text to our server.
- **Hide and recall cues:** a temple tap or key (card 09) can do it, and a **head nod or shake** is a possible hands-free option.
- **Don't need:** Bluetooth LE, Canvas (text is enough), LAN, prefetch.

## Debug and ship

**Sources:** AIUI docs on GitHub (`yodaos-project/AIUI`, `documentation/`, commit `c3cd000`): `0-guide/debug/*` (intro, web_debug, real_device_debug, cli_device_debug, sourcemap), `0-guide/bundle/*` (index, aix, cli, publish), `0-guide/account/index`, `0-guide/performance/*`, `0-guide/faq`, `4-tutorials/delivery/install-an-aix-on-glasses`, and the CLI reference `7-tools/cli`. The AIX CLI's source is `yodaos-project/aix` (a Rust tool, published to npm). Checked on December 4, 2026: `@yodaos-pkg/aix-cli` is at **0.13.0** and `@yodaos-pkg/create-aiui-agent` at **2.1.3**. This Mac has Node 25 (the docs need 20+) and **no `adb` yet**.

### Two ways to get an agent onto the glasses

| | AIUI Studio route | Command-line route |
|---|---|---|
| Where the code lives | Imported into AIUI Studio Global (local folder or GitHub) | Our own repo folder |
| Simulator | Studio's **Preview** panel (temple controls, voice, lighting) | `aix preview` in a local browser |
| Install on glasses | Studio **Build & Review** → package the AIX → **save** → Hi Rokid app › Settings › Developer Options › AIUI › **Update glasses resource** → open by voice | `aix install ./my-agent` over **ADB** |
| Needs | Hi Rokid app paired, same Rokid account | ADB connection to the glasses (cable or wireless), Developer Mode |
| Risks | The phone sync silently fails for many people on the Rokid Discord | Needs the 5-pin dev cable or wireless ADB |

(`0-guide/debug/intro`; `real_device_debug`; `cli_device_debug`)

### Simulator (no glasses needed)

**In AIUI Studio:** open the project, open the device simulation panel and select **Preview**. Wait for the first screen. Then use the simulated inputs, temple controls and lighting settings, and check the console and network log when something fails. (`0-guide/debug/web_debug`)

**On our own laptop, with no Studio at all:** (`7-tools/cli`; `0-guide/bundle/index`)
```bash
npm install -g @yodaos-pkg/aix-cli        # Node 20+
aix check ./my-agent                       # validate (app.json, missing pages)
aix preview ./my-agent --dev --launch      # local server, live reload, opens the browser
aix preview ./my-agent --launch-target current   # card-sized viewport
```
- `aix preview` serves a project folder or `.aix` file. The default viewport (`blank`, meaning full screen) is **480 × 352**; `current` (the in-chat card) is **448 × 150**.
- `--dev` adds live reload over WebSocket, and `--html-out file.html` exports a static page instead.
- `aix runtime versions | current | select` picks which runtime version the preview uses.
- Browser preview **doesn't** reproduce device input, sensors or performance. Rokid stresses checking those on real glasses. (`7-tools/cli`; `0-guide/debug/web_debug`)

### Packaging an `.aix` locally

**What an AIX file is:** a self-contained package following the Open Agent Format. It holds all the WXML/WXSS/JS, the JSON settings and the assets, gets a unique `VERSION` UUID each time it's packed, and can optionally compress images and JSON. (`0-guide/bundle/aix`)

```bash
aix pack ./my-agent -o my-agent.aix        # add --optimize / -O --opt-level 1-3 to compress assets
aix list ./my-agent.aix                    # check app.json and every page are inside
aix show ./my-agent                        # print the effective agent definition
aix preview ./my-agent.aix                 # preview the packaged build
```
- A `.aixignore` file (same syntax as `.gitignore`) keeps files out of the package. (`0-guide/bundle/cli`)
- The runtime version a package targets is set by `app.json.engine`. If the glasses report an incompatible runtime, change it or install with `--engine '<range>'`. (`0-guide/debug/cli_device_debug`)

### Importing into AIUI Studio Global

From Build with AIUI Studio (`0-guide/quickstart/quickstart`):
- **Local import:** New Agent → **Import from local folder** → pick the folder that contains `app.json`, and let the browser have access to it.
- **GitHub import:** New Agent → **Import from GitHub** → repository URL, branch or tag, and the folder holding `app.json`. Our repo is public, so a `glasses-rokid/` folder in it would work.
- Neither route uses AIUI CODING, the step that fails for us.

### Studio → Hi Rokid → glasses

From real_device_debug:
1. **Build & Review** → AIX packaging. Wait for the upload. If it fails, fix what the error says and package again.
2. **Save** the agent information. The app only downloads a build that Studio has packaged **and** saved. Studio assigns the version number.
3. Phone: **Hi Rokid › Settings › Developer Options › AIUI › Update glasses resource**. Wait for "**Agent resource package downloaded successfully**".
4. Glasses: ask for the agent **by name**. If you see the old build, re-check that the new one was uploaded and saved, then update again.

From the Rokid Discord (memory note `rokid-dev-findings`): many developers see the update button do nothing. What helped them was **Global** Studio rather than China, the **same account** in Studio and Hi Rokid, linking the Hi Rokid account when Studio asks, and filling in the **name and category** before Package and Save. **Deleting an agent in Studio doesn't remove it from the glasses.**

### Command line → glasses over ADB

From cli_device_debug and install-an-aix-on-glasses:
```bash
npm install -g @yodaos-pkg/aix-cli
adb devices                    # the glasses must show as "device" (allow debugging if "unauthorized")
aix device                     # shows Developer Mode, widget status, installed agents
aix device set-dev             # turn on Developer Mode if it's off
aix install ./my-agent         # packs and installs in one step (or: aix install ./bundle.aix)
aix launch-page ./my-agent pages/cue/index     # open a page; --params '{"talkId":"…"}' passes data
```
- `aix install` checks that the device applied the package and that the phone upload worked. A success message doesn't mean cloud indexing has finished.
- `launch-page` only **asks** the glasses to open the page. Look at the glasses to confirm it rendered.
- With several devices connected, add `--serial <id>`.
- **ADB needs a connection.** The Discord says the glasses ship with a 3-pin charging cable and **ADB needs the 5-pin magnetic dev cable** (we asked Weiqi for one). The starter kit's Support page also links a "**Wireless ADB for macOS**" guide, which may avoid the cable. We'll install `adb` (`brew install android-platform-tools`) when the glasses arrive.

### Reading logs and debugging

- **Simulator:** the console and network log in Studio's preview, or the browser DevTools for `aix preview`. (`0-guide/debug/web_debug`)
- **On the device:** the Hi Rokid app's developer mode gives logs (Weiqi, at the workshop). The docs say to check the console and network log during on-device self-tests. (`real_device_debug`)
- **Source maps** are generated automatically, so DevTools shows our original line numbers. (`0-guide/debug/sourcemap`)
- **Performance panel** in DevTools: FPS, memory and how long `setData` takes. (`0-guide/performance/tool`)
- What to measure: startup time, first render, JavaScript time, network latency, and **memory that keeps growing during long sessions**. (`0-guide/performance/data`)

### Performance rules that apply to Subtext

From `0-guide/performance/runtime` and `network`:
- **Stream mic chunks as they arrive. Never keep the whole recording in memory.** Cap the upload queue (Rokid's example: 8 pending chunks) and stop or report when it's full.
- **Watch WebSocket backlog** with `socket.bufferedAmount` (Rokid's example cap: 256 KB) and don't keep sending when the network is slow.
- **Send audio as binary `ArrayBuffer`**, never base64.
- **Reconnect with growing, randomized delays.** Don't retry forever after an auth failure.
- **Release on unload:** in `onUnload`, `socket.close()` and stop every media track. In `onHide`, pause timers.
- Show loading and error states early, and set timeouts and retries for important requests.

### Account and identity

Reading the user's Rokid account from an agent is **available only on the China platform**, not Global. Subtext doesn't need it: we keep our own talk ID and phone pairing. (`0-guide/account/index`)

### Publishing

Publishing to the Hi Rokid Agent Store requires the Build & Review details: name, category, description, opening message, icon, a reason for each permission, and 3–5 preview files with at least one image and one video. Then Submit for Review. Request domains must be on the **developer-console allowlist** before publishing. **Not needed for the hackathon.** (`0-guide/quickstart/quickstart`; `0-guide/bundle/publish`; `0-guide/basic/network/usage`)

### Our `EXECUTION_FAILED: 新建智能体失败` error (solved December 4)

- **Cause:** the Rokid developer account wasn't linked to a Hi Rokid account. Rokid's agent-list API (`POST rcs-internal.rokid.com/metis/agent/getAIUIAgentList`) answered code **40003, "必须绑定海外账号"** ("you must link an overseas account"). With no agent list, Studio can't create or import anything. (Tested in Studio Global 1.4.0, December 3–4, 2026.)
- **Same root cause, three symptoms:** "No agents yet" in the sidebar, "新建智能体失败" (creating an agent failed) from AIUI CODING, and "Directory import failed: 云端智能体列表尚未就绪，无法安全生成新名称" ("the cloud agent list isn't ready, so a new name can't be generated safely").
- **Fix (Abhi did it):** open `https://account-web.rokid.com/?lang=en&checkbind=1`, then in the **Link Hi Rokid Account** box enter the Hi Rokid app's email and the 6-digit code it sends. After that the same API answered code 1, "success", with an empty list.
- The error text still appears nowhere in the AIUI docs. The `aiui-dev` skill lead above was wrong.

### What this means for Subtext

1. **Build and test on the laptop first:** scaffold with `npm create @yodaos-pkg/aiui-agent`, then `aix check` and `aix preview --dev`. No Studio or glasses needed.
2. **When the glasses arrive:** try **both** install routes the same day. If `aix install` works over ADB, use that for fast iteration. Keep the Studio import plus Hi Rokid sync as the path judges' setups would use.
3. **Audio streaming:** cap the queue, send binary, watch `bufferedAmount`, and release everything in `onUnload`.

## Glasses

**Sources:**
- **YodaOS-Sprite page** (Chinese): `https://open.rokid.com/sprite`, which loads `https://developerdoc.rokid.com/sprite`. The "硬件参数" (hardware specs) panel has the spec table below.
- **SDK page:** `https://open.rokid.com/sdk`, which loads `https://developerdoc.rokid.com/sdk`.
- **AIUI design docs** (`documentation/6-design/visual/index`, `visual/monochrome`, `interaction`) and `0-guide/framework/full-color`, from the `yodaos-project/AIUI` repo.
- **Rokid's workshop slides** (December 2026 recording).

### Rokid Glasses hardware (YodaOS-Sprite hardware specs)

| Item | Rokid Glasses |
|---|---|
| Chip | Qualcomm **AR1** |
| Memory | **2 GB RAM**, 32 GB storage |
| Display | **Micro LED + glass diffractive waveguide, binocular, single green** ("双目单绿色") |
| Field of view | **30°**, focal distance at infinity |
| Brightness | **1500 nits** |
| Panel resolution | **480 × 640** (physical) |
| Microphones | **4-mic directional array** ("4 麦克风定向阵列") |
| Speakers | **2** "super-linear" speakers |
| Camera | Sony IMX681, **12 MP** (3024 × 4032), f/2.25, 109° diagonal, with a camera indicator light |
| Sensors | **6-axis IMU**, proximity sensor, **wear detection** |
| Controls | **1 function key + 1 touchpad** ("功能键*1，触摸板*1"), on the temple |
| Wireless | **Wi-Fi 6**, **Bluetooth 5.3** |
| Battery | 210 mAh, charged through 5 V 1 A contacts |
| Size, rating | 143 × 44 × 160.5 mm, IPX4 splash resistance, 0–35 °C |

From Rokid's workshop slides: **49 g**; 24 h standby and about 6 h typical use (2 h of continuous translation, 4 h of calls, 6 h of music); a **magnetic battery pack** clips onto the arm.

### Display: what we actually design for

- **Logical canvas: 480 × 352.** Design in logical units, **not** the 480 × 640 physical panel. Rokid Glasses 1 and 2 (single green) and Rokid Color (full colour) share the 480 × 352 full-screen reference. Inside a chat card, the area is **448 × 150** (`aix preview --launch-target current`). (`6-design/visual/index`; `0-guide/framework/full-color`; `7-tools/cli`)
- **Panel layout:** fixed width **480 px**, height from **120 px** minimum to **352 px** maximum. Past that, content should scroll rather than grow. (`6-design/visual/monochrome`)
- **One colour, green:**
  - `primary` **`#40ff5e`** for titles and key data.
  - Opacity steps for hierarchy: **100% / 60% / 40% / 8%**. `primary-60` is secondary text and default borders, `primary-40` is light fills and muted dividers, `primary-08` is input and error backgrounds.
  - Background **`#000000`**, which shows as **see-through**.
  - **No second colour; errors stay green**, marked by weaker borders and fills.
  - Outlines rather than shadows. Cards are a black surface with a 2 px green outline and a 12 px corner radius.

  (`6-design/visual/monochrome`)
- **Fonts (monochrome type scale):**

  | Role | Font | Size | Weight |
  |---|---|---|---|
  | `display` (panel titles) | `monospace` | 24 px | 700 |
  | `heading` | `monospace` | 18 px | 700 |
  | `body` | `sans-serif` | 15 px | 400 |
  | `body-sm` | `sans-serif` | 13 px | 400 |
  | `label` (buttons, fields) | `sans-serif` | 13 px | 600 |
  | `caption` | `sans-serif` | 11 px | 400 |

  Monospace headings over sans-serif body copy is Rokid's recommended pairing. Spacing steps are 4, 8, 12, 18, 24 and 32 px. (`6-design/visual/monochrome`) Custom fonts can be bundled as assets (`1-framework/open-agent-format/assets/custom-fonts`).
- **Readability:** pure black is see-through and dark colours don't show, so keep visible content at **40% opacity or more**. Don't fix overflow by shrinking text; use a summary, pagination or scrolling. (`0-guide/faq`)

### Touchpad, button and head input

- The glasses have **one temple touchpad** and **one function key** (hardware specs).
- Rokid's interaction modes (`6-design/interaction`):
  - **Voice**, the core mode.
  - **Temple slide** for scrolling, switching pages or adjusting a value.
  - **Temple tap or click** to confirm or trigger an action.
  - **Head tracking**.
  - **Head gestures: nod and shake**, in a `normal` or `micro` (smaller movement) mode.
- Pages receive these as `bindtap` and `tap` events, `onKeyDown` / `onKeyUp` with `event.code`, `onVoiceWakeup` (`'Hi Rokid'`, or `'clickAiAssist'` for a touch wake), and `onHeadGesture` after `enableWorldAwareness()`. Exact key codes and whether a double tap exists: card 09. (`1-framework/open-agent-format/page-events`)
- Rokid's guidance: give clear feedback for every input, keep a non-head-gesture alternative, and **don't use ordinary head movement to authorize high-impact actions**. (`6-design/interaction`)

### Microphone, speakers and camera

- **Microphone:** a 4-mic directional array, exposed to agents through `getUserMedia` with modes `wearer` (default), `far-field`, `near-field` or `omnidirectional`. See the Capabilities section. The directional array explains the `wearer` default: it's tuned to the wearer's mouth, so **a judge's question across the room is the case to test**.
- **Speakers:** 2, reached through text-to-speech (`speechSynthesis`) and audio players. Subtext stays silent, so we don't use them during a pitch.
- **Camera:** 12 MP with an indicator light. Subtext doesn't need it.

### How the glasses talk to the phone and the internet

- **Bluetooth 5.3** to the phone app (**Hi Rokid**, or Rokid AI App in China). With Wi-Fi off, the glasses' `fetch` and `wx.request` calls are **automatically sent through the phone's data connection**, with no setup. (`0-guide/basic/network/usage`)
- **Wi-Fi 6** on the glasses themselves, which costs battery. (Hardware specs; `0-guide/basic/network/usage`)
- **The Hi Rokid app** handles pairing, **Developer Options › AIUI › Update glasses resource** (loading our agent), developer-mode logs, and the network proxy. (`0-guide/debug/real_device_debug`)
- **ADB** (for `aix install`) needs the 5-pin dev cable or wireless ADB. See Debug and ship.

### Other ways to build for these glasses (not our path, for reference)

From the SDK page (`developerdoc.rokid.com/sdk`):

| Kit | Runs on | Needs Rokid AI App | Access | Latest |
|---|---|---|---|---|
| **CXR-L SDK** | phone (Android + iOS) | yes | **public**, via the Rokid Maven repo | 1.1.2 (Sept 8, 2026) |
| **CXR-M SDK** | phone (Android) | no | **business contact only** (Glasses.BD@rokid.com) | 1.1.0 |
| **Bare-metal ("裸机") app** | the glasses | no | public | 1.0.0 |

- **CXR-L** lets a phone app use the glasses' **image, audio, display and key** features through the Rokid AI App, and exchange commands with it.
- **CXR-M** adds a live audio/video stream, Wi-Fi P2P, custom glasses screens, TTS and notifications. It **can't run alongside the Rokid AI App** on the same phone.
- **Bare metal** is a standard Android project that runs on the glasses directly. YodaOS-Sprite is **AOSP Android Go, API 31**.
- Weiqi said the hackathon uses **AIUI**, and that CXR-M/L are for commercial work. We stay on AIUI. CXR-L would only matter if we later wanted a native phone app.

### What changes from Even Realities G2 to Rokid Glasses for our cue layout

Our G2 lens (`glasses-app/src/lens/layout.ts`) is four one-line text slots on a **576 × 288** canvas. Each slot is **552 px** wide (12 px side margins), with a 27 px line pitch, sitting in the lower part of the lens (y 136–276) to keep the room visible. Brightness runs 2–4, and there's a custom bitmap font (`g2-font.png`). A firmware "capture" container receives taps.

| | Even G2 | Rokid Glasses | What we change |
|---|---|---|---|
| Canvas | 576 × 288 | **480 × 352** logical (480 × 640 panel, but don't design to it) | Narrower and taller: **552 → about 456 px** of text width with 12 px margins, so roughly 17% fewer characters per line. Re-tune `fit.ts`'s width, or let CSS ellipsis do it. |
| Layout engine | Firmware text containers placed by pixel coordinates, text fitted by us | WXML/WXSS (flexbox), CSS-like | Rebuild the four slots as a flex column of `<text>` elements. Keep "one line each, no wrapping" with `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`, and keep our own fitting for meaning-preserving shortening. |
| Hierarchy | Brightness levels 2 / 3 / 4 | Opacity **100 / 60 / 40%** of `#40ff5e` | label → 60%, cue → 100%, mate → 60–100%, status → 40%. Stay at 40% or more so nothing disappears. |
| Font | Custom G2 bitmap font, about 27 px line | Platform `monospace` and `sans-serif`; body 15 px, heading 18 px, display 24 px | Cue line as `display` (24 px monospace bold) or `heading` (18 px); label and status as `body-sm`/`caption`. Check legibility at 30° FOV on the real glasses. |
| Position | Lower half (y 136–276), top kept clear | Free layout inside 480 × 352 | Keep the same idea: a cue block anchored to the **lower part of the canvas**, with the top left empty so the room stays visible. |
| Colour | Green, brightness only | Green only (`#40ff5e`), opacity ladder | Same idea. No red for CHECK or TIME warnings; use an outline or bold weight instead. |
| Taps | Ring or temple → firmware capture container → our `normalize.ts` | Temple touchpad + function key → `onKeyDown`/`onKeyUp`, `tap`; head nod/shake via `onHeadGesture` | Map in card 09. Tap = hide, double tap = recall if a double tap exists; nod and shake as a hands-free option. |
| Phone link | Even's own app and bridge | Hi Rokid over Bluetooth 5.3; network goes through the phone automatically | Our backend must be reachable on the **internet over HTTPS/WSS** (Railway), not on the laptop's local network. |

## Q1 Microphone

**Question:** can an AIUI agent get live microphone audio from the glasses, in what format and sample rate, and how: raw audio, built-in speech recognition, or the Agora voice agent?

**Weiqi's answer:** none yet. Gmail was checked on December 4, 2026, and our email to weiqi@rokid.com (sent December 4, 00:53 UTC) has no reply. This answer comes from the docs alone.

**Sources:** `documentation/` in `yodaos-project/AIUI` (commit `c3cd000`): `3-api/media/media-capture` (Media Capture), `3-api/ai/speech-recognition` (Speech Recognition), `3-api/media/web-audio` (Web Audio), `3-api/permissions`, `0-guide/basic/ai/asr`, `0-guide/performance/runtime`, and `1-framework/open-agent-format/app-json`.

### Short answer

**Yes.** A page can open the glasses' microphone and receive a **continuous live stream of audio chunks**, by default **raw 16 kHz mono PCM every 250 ms**. That's the format our speech service already uses for Even G2, so it can go straight up our WebSocket to Deepgram. Rokid's own on-glasses speech recognition is a second option. **Agora isn't mentioned anywhere in the AIUI docs.**

### Option A: raw audio from the mic (recommended)

**wx-style recorder (best fit for us):** `wx.media.getRecorderManager()` → `start({ sampleRate, numberOfChannels, format, frameSize })`. (`3-api/media/media-capture`, RecorderManager)

| Option | Default | Choices |
|---|---|---|
| `sampleRate` | **16000** | a requested rate |
| `numberOfChannels` | **1** | a requested channel count |
| `format` | **`'pcm'`** | `'pcm'` or `'opus'` |
| `frameSize` | **250** ms | any positive value; the interval between audio callbacks |

- `onFrameRecorded(({ frameBuffer }) => …)` delivers each chunk as an `ArrayBuffer` holding **only that chunk**. "In PCM mode, `frameBuffer` contains a raw PCM chunk with the WAV container header removed. In Opus mode, it contains the Opus payload." (Media Capture)
- In Opus mode, `onHeader(format, headerBuffer)` delivers the stream's initialization header first.
- `onStop` reports `duration` and `fileSize`. No temp file is written (`tempFilePath` is always `''`). `isLastFrame` isn't used, so rely on `onStop`. (Media Capture)
- **Not stated in the docs: the PCM bit depth.** The docs say "raw PCM" and "WAV header removed" but never "16-bit". Rokid's own speech-recognition examples feed 16 kHz mono PCM as `sampleFormat: 's16'` (Speech Recognition), which suggests 16-bit signed little-endian. **Verify on the device:** a 250 ms chunk of 16 kHz mono s16 should be **8,000 bytes**.

**Web-style recorder (works too):** `navigator.mediaDevices.getUserMedia({ audio: {...} })` → `new MediaRecorder(stream, { mimeType })` → `start(250)` → `dataavailable` events with an encoded `Blob` each. (Media Capture)
- Supported `mimeType`s: **`audio/wav`** (the default) and **`audio/ogg;codecs=opus`**. An unsupported value throws a `TypeError`, so check first with `MediaRecorder.isTypeSupported()`. (Media Capture)
- `getUserMedia` audio constraints include `sampleRate`, `channelCount`, `echoCancellation`, `captureSource` (`'microphone'` or `'system-audio'`) and **`microphoneMode`**. Constraints are requests, so read what was actually granted with `track.getSettings()`. (Media Capture)
- **No AudioWorklet or ScriptProcessor** is documented. Web Audio can analyse microphone input (`createMediaStreamSource` + `AnalyserNode`) but offers no documented raw-sample tap. So raw PCM comes from the **wx RecorderManager**, and the Web route gives WAV or Opus blobs. (`3-api/media/web-audio`)

**Microphone mode (important for judges' questions):** `microphoneMode` can be **`'wearer'`** (the default, "prioritizes the device wearer's voice"), **`'far-field'`** ("captures distant speech or sounds"), `'near-field'` or `'omnidirectional'`. An unsupported mode rejects with `OverconstrainedError`. (Media Capture)
- Subtext needs the wearer **and** a judge a few metres away. **Test `wearer` against `far-field` and `omnidirectional`** on the real glasses with someone asking from across a room.
- The docs show `microphoneMode` only on `getUserMedia`, not on `RecorderManager.start()`. **Not stated** whether the wx recorder can choose a mode, or which mode it uses. If it can't, use the Web route (`getUserMedia` with a mode → `MediaRecorder`, WAV or Opus) for far-field.

**Requirements and limits:**
- Declare **`"permissions": ["RECORD_AUDIO"]`** in `app.json`. Permission is checked with `navigator.permissions.query({ name: 'microphone' })` and asked for by the capture call itself. If it's refused, the promise rejects. (`3-api/permissions`; `app-json`)
- Capture is available once the agent is in the **`_blank`** (full-screen) target, with no extra tap or focus needed. It's **unavailable when `app.config.lifetime === 'cut'`**, and `getRecorderManager()` returns `undefined` then, as well as on wasm32 or when recording is unavailable. (Media Capture)
- Capture runs **in a page, not an Agent Worker.** Workers can't capture media. (`1-framework/.../agent-worker`)
- **Stream chunks as they arrive and cap the queue.** Rokid's example stops recording after 8 pending chunks. Send audio as binary `ArrayBuffer`, never base64. Watch `socket.bufferedAmount`. (`0-guide/performance/runtime`)

### Option B: Rokid's built-in speech recognition

- **Simple:** `new SpeechRecognition()` → `start()` → `onresult` gives `transcript` and `confidence`. This is for one voice input at a time, and opens the mic itself. (`0-guide/basic/ai/asr`; Speech Recognition)
- **Continuous, fed by us:** `new SpeechRecognitionSession({ lang: 'en-US', interimResults: true, segmentation, … })`, then write recorder chunks into `session.audio.getWriter()`. It "does not open the microphone directly"; you pass it `MediaRecorder` output or raw PCM declared as `{ mimeType: 'audio/pcm', sampleRate: 16000, channelCount: 1, sampleFormat: 's16' }`. It supports **interim results**, **custom phrases** (for slide terms), **VAD / auto / semantic segmentation** with a silence threshold, and **context updates**. Formats and features vary by service, so check **`SpeechRecognitionSession.getCapabilities()`** (`audioFormats`, `interimResults`, `segmentationModes`, `vadSilenceDuration`). Rokid prefers Ogg/Opus input to save bandwidth. (Speech Recognition)
- **Not stated in the docs:** whether recognition runs on the glasses or in Rokid's cloud, which languages are guaranteed (the examples use `'en-US'`), latency, and cost. To check on the device with `getCapabilities()`.
- **Trade-off for Subtext:** our cue engine relies on Deepgram features (word timings, Nova-3 keyterms for the talk's names and numbers, our endpointing). Rokid's recognizer has custom phrases and segmentation, but its accuracy and timing are unknown. **Use it as a fallback**, for example if streaming audio through the phone turns out too slow, not as the main path.

### Option C: the Agora voice agent

- **Not in the AIUI docs at all.** A search of the whole documentation folder finds no mention of Agora.
- It comes only from the workshop. Weiqi suggested Agora's packaged voice agent for audio input and output, and the starter kit lists an Agora event (the "Physical AI Hackathon Korea", December 6, Seoul).
- We don't need it: Option A already gives us live audio in a format our service takes. It's in our email to Weiqi in case he recommends it for latency reasons.

### How it plugs into our existing backend

Our speech service already takes exactly this audio. The Even G2 audio frame (`glasses-app/src/contract/audio-frame.ts`) is a **32-byte header followed by PCM s16le, 16 kHz, mono** (`SAMPLE_RATE = 16000`, `BYTES_PER_SAMPLE = 2`), sent as binary on the session WebSocket. Deepgram streaming (nova-3) consumes it in `speech-service/src/live/transcriber.ts`.

**Plan:**
1. Declare `RECORD_AUDIO` and `INTERNET`.
2. On the cue page: `getRecorderManager().start({ sampleRate: 16000, numberOfChannels: 1, format: 'pcm', frameSize: 250 })`.
3. In `onFrameRecorded`, prepend our 32-byte header (`source = glasses`, `seq`, `sample_offset`) and `socket.send(buffer)` to `wss://<railway>/…`.
4. Cap the queue, watch `bufferedAmount`, and reconnect with backoff.
5. In `onUnload`, `recorder.stop()` and `socket.close()`.
6. **If far-field is needed and the wx recorder can't take a mode:** `getUserMedia({ audio: { microphoneMode: 'far-field' } })` → `MediaRecorder` with `audio/wav` or `audio/ogg;codecs=opus`. Then either add WAV/Opus decoding on the server, or send Opus to Deepgram directly (Deepgram accepts Ogg/Opus).

### Still to verify on real glasses

1. The PCM bit depth: 8,000 bytes per 250 ms means s16.
2. Which microphone mode the wx recorder uses, and whether a judge's question from about 3 m away is picked up in `wearer` mode.
3. End-to-end delay from glasses to phone to Railway to Deepgram to cue.
4. Battery drain over a 5-minute pitch.
5. What `SpeechRecognitionSession.getCapabilities()` reports, for the fallback.

## Q2 Server

**Question:** can an AIUI agent call our own HTTPS server and keep a WebSocket open to it, both from the glasses and through the phone? Are there allowlist, manifest permission, CORS, timeout or background limits?

**Sources:** `documentation/` in `yodaos-project/AIUI` (commit `c3cd000`): `3-api/network` (Network), `3-api/network/https` (HTTPS), `3-api/network/websocket` (WebSocket), `3-api/network/event-source` (Event Source), `3-api/navigator` (Navigator), `0-guide/basic/network/usage` (Network Usage Guide), `0-guide/basic/network/lan`, `1-framework/open-agent-format/page-events` (Events), `1-framework/open-agent-format/app-json`, `1-framework/open-agent-format/agent-worker`, `0-guide/performance/runtime`, and `4-tutorials/data/connect-a-websocket`.

### Short answer

**Yes to both.**
- A page or an Agent Worker can call any internet **HTTPS** server with `fetch` or `wx.request`.
- It can keep a **WebSocket** (`wss://`) open for the life of the page, sending binary (`ArrayBuffer`) and text both ways.
- When the glasses have no Wi-Fi but are paired to the phone app, requests are **automatically routed through the phone's connection** with no code changes.
- Nothing in the docs says a hackathon debug build needs a domain allowlist or a CORS setup.
- The real limits: **HTTPS/WSS only in production**, an **allowlist only for the Agent Store**, **no background running**, **no LAN**, and **connections can drop when the network route changes**.

### HTTPS to our server

- **`fetch(input, options)`** supports `method`, `headers`, `body` (string, `Blob`, `FormData`, `URLSearchParams`, `ArrayBuffer`, typed array or `ReadableStream`), **`timeout`** (per request, in ms) and **`signal`** (`AbortController`).
- `fetch()` resolves once the **headers** arrive. Bodies can be read whole (`json`, `text`, `arrayBuffer`) or streamed with `response.body.getReader()` or `response.textStream()`. (HTTPS)
- **`wx.request(options)`** offers the same in callback style, with `timeout`. Its `RequestTask` has `abort()`, `onHeadersReceived` and **`onChunkReceived`** for streamed replies. (HTTPS)
- **Our auth fits:** custom headers like `Authorization: Bearer …` are allowed. "Some headers are protected" and can't be changed. The docs recommend handling authentication consistently in headers. (HTTPS)
- The runtime sends its own **`User-Agent`** header, the same value as `navigator.userAgent`, which is useful in our server logs. (Navigator)
- **HTTPS is required in production.** (Network Usage Guide)

### WebSocket to our server

- **Web style:** `new WebSocket('wss://…', protocols?)`. Only `ws:` and `wss:` URLs are allowed. It supports `open`, `message`, `close` and `error` events, `send(string | binary)`, `close(code, reason)`, `readyState` and **`bufferedAmount`**. **`binaryType` is fixed to `arraybuffer`.** (WebSocket)
- **wx style:** `wx.connectSocket({ url, header })` returns a `SocketTask` with `onOpen`, `onMessage`, `onClose`, `onError`, `send` (String, `ArrayBuffer` or `Uint8Array`) and `close`. **It can send connection headers** (except `Referer`). The Web `WebSocket` constructor can't set headers, so **to authenticate the socket, either use `wx.connectSocket` with an `Authorization` header, or put a short-lived token in the URL or the first message.** (WebSocket)
- Rokid's guidance: send only after `open`; use a typed message format (`type`, `payload`, `sessionId`); plan reconnects; add a **heartbeat** for long connections; close on page unload; tell auth failures apart from network errors. (WebSocket; Connect a WebSocket tutorial)
- **Backpressure:** check `socket.bufferedAmount` before each send (Rokid's example cap is 256 KB). Send audio as an `ArrayBuffer`, not base64. Reconnect with growing, randomized delays, and don't retry auth failures forever. (Runtime performance)
- **Server-sent events** (`new EventSource(url)`, or `wx.createEventSource({ url, header })` with headers) are also available for one-way pushes, but our audio goes up and cues come down, so WebSocket fits. (Event Source)

### Through the phone versus from the glasses

- **Phone route:** "When Rokid glasses are connected to a mobile app such as Rokid AI App or Hi Rokid through Bluetooth, the glasses can use the phone's data connection to access the internet." When Wi-Fi is off and the app is online, "all network requests (`fetch` / `wx.request`) are automatically forwarded through the link between the glasses and the phone". It's "transparent to developers". (Network Usage Guide)
- **Direct route:** the glasses' own Wi-Fi (Wi-Fi 6 per the hardware specs) when it's on.
- **Seeing which route is in use:** `navigator.connection.transport` is **`'direct'`** (the device's own network) or **`'proxy'`** (through the phone). Requests over Bluetooth can report connection `type: 'bluetooth'`. `navigator.onLine` and the `connection` `change` event give status. (Navigator)
- **Pages also get `onNetworkStatus(event)`** with `online`, `networkType`, `validated` and `transport`. (Events)
- **Route switches break live connections:** "a change can interrupt pending requests, WebSockets, or EventSource connections. Handle each operation's failure or close event and recreate needed connections". (Events; Navigator)
- **Not stated in the docs:** whether **WebSocket** traffic goes through the phone the same way. The phone-route text names `fetch` and `wx.request`. The network overview says "HTTPS requests can travel through the phone's Bluetooth connection". The Navigator page says new remote operations, which would include sockets, use the current route. **Test on the device** by opening our `wss://` socket with Wi-Fi off and reading `navigator.connection.transport` and `.type`. (Network Usage Guide; Network; Navigator)
- **No LAN:** "AIUI does not currently expose a stable public LAN communication capability." The glasses can't reach a server on the laptop's local Wi-Fi, so **our backend must be on the public internet** (the Railway "subtext" project). (`0-guide/basic/network/lan`)

### Rules and limits

| Topic | What the docs say | Source |
|---|---|---|
| **Manifest permission** | Declare `INTERNET` for network features. "Not every network API currently checks this declaration." Declare it anyway. | app.json |
| **Domain allowlist** | Needed **before publishing to the Agent Store**: register request domains in the developer console, like WeChat mini-programs. **Not mentioned for debug or development builds.** | Network Usage Guide |
| **CORS** | **Not mentioned anywhere** in the docs: no rules on Origin, preflight or Access-Control. The agent is a native runtime, not a browser page. Whether it sends an `Origin` header or enforces CORS isn't documented. | none (searched the whole `documentation/` folder) |
| **HTTPS / WSS** | Required in production. WebSocket URLs must be `ws:` or `wss:`. | Network Usage Guide; WebSocket |
| **Timeouts** | Per-request `timeout` (ms) on `fetch` and `wx.request`, plus `AbortSignal`. **No default timeout value is documented.** WebSocket has no built-in timeout, so use our own heartbeat. | HTTPS; WebSocket |
| **Background running** | Agent Workers can hold `fetch` and `WebSocket`, but only with `lifetime: 'foreground'`, meaning **while a page or widget is open**. `background` is reserved and unsupported. When the cue page closes, the socket goes. | agent-worker |
| **Long synchronous code** | Over 2,000 ms of blocking JavaScript kills the instance. Network waits don't count. | `0-guide/runtime/js` |
| **Route changes** | A switch between direct and proxy can drop sockets. Reconnect. | Events; Navigator |

### What our servers need

- **speech-service** (`speech-service/src/server.ts`): a Node HTTP server with a WebSocket server on the same port (`new WebSocketServer({ server: http })`), and JSON responses sent with `access-control-allow-origin: *`. **Fine as is** for the glasses, behind Railway's HTTPS (giving `wss://`).
- **notes-service** (`notes-service/src/api.ts`): allows CORS only for configured origins (`NOTES_CORS_ORIGINS`) and needs `Authorization: Bearer <owner token>`. **The glasses agent shouldn't need notes-service directly**: cues and teammate notes can come down the speech-service WebSocket, as in our G2 design. If the agent ever calls notes-service, log the `Origin` the glasses send (if any), because CORS behaviour isn't documented.
- **Socket auth on glasses:** use `wx.connectSocket({ url, header: { Authorization: 'Bearer …' } })`, or a one-time session token in the URL query that our server checks and expires.

### Plan for Subtext

1. Deploy speech-service to the Railway "subtext" project (HTTPS, so `wss://` works). Only with the user's OK.
2. Cue page: `wx.connectSocket({ url: 'wss://<subtext>.up.railway.app/…', header: { Authorization } })`. Send our binary audio frames up; receive cue JSON down; `setData`.
3. Heartbeat every few seconds; reconnect with backoff when the socket closes or `onNetworkStatus` reports a route change; cap the send queue with `bufferedAmount`.
4. Declare `INTERNET` and `RECORD_AUDIO`. No allowlist needed for the hackathon build; register the domain only if we ever publish to the Agent Store.

### Still to verify on real glasses

1. A `wss://` socket to Railway **stays open with Wi-Fi off** (phone route), with `transport === 'proxy'`.
2. Round-trip time over the phone route versus the glasses' Wi-Fi.
3. Whether the glasses send an `Origin` header (log it on the server).
4. What happens to the socket when the phone briefly loses signal, and how fast we can reconnect.

## Q3 Display

**Question:** how does an agent draw 1–2 short lines of text on the lens? What are the usable area, font sizes and colours, and how fast and how often can text update? How do our G2 cues map onto it?

**Sources:**
- From `documentation/` in `yodaos-project/AIUI` (commit `c3cd000`): `6-design/visual/monochrome` (Monochrome), `1-framework/open-agent-format/target` (Target), `1-framework/wxss/property` (WXSS properties), `1-framework/wxss/animation` (WXSS animation), `0-guide/framework/ui` (UI Development), `0-guide/runtime/mechanism` (Runtime Mechanism), `0-guide/performance/runtime` (Runtime Performance), `0-guide/faq`, `7-tools/cli`, and `8-changelog/latest` (Changelog).
- Our G2 code: `glasses-app/src/lens/{layout,view,scheduler,glance}.ts`, `glasses-app/src/session/derive.ts` and `speech-service/src/live/session.ts`.

### How text gets on the lens

- A page's `<page>` markup holds `<view>` and `<text>` elements bound to page data, such as `<text class="cue">{{ cue }}</text>`. The logic calls **`this.setData({ cue: '…' })`**, and "the runtime updates the associated interface content using the new data". (UI Development; Runtime Mechanism)
- **Don't** change `this.data` directly; it isn't guaranteed to update the screen. (Runtime Mechanism)
- Hiding a line: `ink:if="{{ cue }}"`, or bind a class or opacity. (UI Development)
- **One line, never wrapping:** `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` on a width-constrained `<text>`. Ellipsis works on single lines only; there's **no multi-line clamping**. (WXSS properties)
- **Where it shows:** in the **`_blank`** target, "the full-screen container entered by double-tapping from the conversation flow". In **`_current`**, the page is a small card inside Rokid's chat. Subtext should run in `_blank`, which media capture needs anyway (Q1). CSS can tell them apart with `@media (target: _blank)`, and pages get `onTargetChanged(target, previous)`. (Target; `3-api/media/media-capture`)

### Usable area

- **Full screen (`_blank`): 480 × 352** logical px, the reference for Rokid Glasses 1 and 2. A card inside chat (`_current`) previews at **448 × 150**. (Monochrome; `7-tools/cli`)
- Panels are a fixed **480 px** wide, between **120 px** and **352 px** tall, and should scroll rather than grow past the cap. (Monochrome)
- The viewport is also **750 rpx** wide, so 1 rpx = 0.64 px at 480 px. (UI Development)
- Keep important content inside the comfortable field of view. Don't fix overflow by shrinking text. (`6-design/interaction`; FAQ)
- **Usable text width:** 480 − 2 × 12 px margins = **456 px**, versus **552 px** on G2.

### Layout height: 352, 640 or the viewport (Step 2, card 09)

**What the docs say:**
- The full-screen (`_blank`) **reference** is **480 × 352**, and `aix preview`'s blank target is 480 × 352. (Monochrome; `7-tools/cli`)
- `352px` is the monochrome **`height-max`** token for a card panel. Content past it should scroll, not grow. (Monochrome, Canvas and layout)
- But the docs repeatedly say **adapt to the actual container instead of fixing a height**: "Adapt layouts to the actual container width and height; do not fix card height to 352." (Full Color; FAQ)
- `target` "should not replace … the exact viewport size". (Target)
- Pages can read the real size from `window.innerWidth` / `innerHeight` (Window), and WXSS supports `vh` (WXSS value types).
- Keep core content "within the user's comfortable field of view" (Interaction, safe area). There's no pixel safe-area value.

**What Studio's simulator showed (Step 1):** a **480 × 640 portrait** frame, with the cue in the middle. **Corrected in card 11:** Studio draws the agent page on a **480 × 352** canvas (960 × 704 at 2×) placed mid-way down that 640 px frame, so the page's own viewport is 352 there too. The cue is at the bottom of the page; Studio puts the page mid-frame.

**What aix preview showed (this card):** I rendered all 26 demo frames with `LENS_HEIGHT` 352 and 640 (`docs/rokid/shots/step2/height-352/` and `height-640/`).
- **The two sets came out pixel-identical.** The preview screen is 352 tall, and **Ink shrinks a too-tall flex child to fit the viewport**, so a 640 px block is squeezed to 352 and its bottom-anchored lines land in the same place.
- A 200 px test height moved the block up to y ≈ 200, which confirmed the setting does take effect.
- `height: 100vh` also matched the 352 shots exactly.

| Setting | aix preview (352 tall) | Studio simulator (page 352 tall, card 11) | Risk |
|---|---|---|---|
| `352` | bottom | bottom of the page (page mid-frame) | wastes the lower part if a real lens is taller |
| `640` | bottom (shrunk to fit) | bottom of the page (shrunk to fit) | depends on Ink's shrinking; harder to reason about |
| **`100vh` (viewport)** | bottom | bottom of the page (checked in card 11) | the bottom of a tall screen might sit outside the comfortable view |

**Decision for now:** `LENS_HEIGHT = 'viewport'` (`height: 100vh`) in `glasses-rokid/pages/cue/index.ink`. It follows whatever full-screen container the host gives, as the docs ask. A number still pins it (for example `352`) if the bottom of a taller lens turns out to be hard to read.

**To confirm on the real glasses:**
1. What `window.innerHeight` reports in `_blank`: 352, 640, or something else.
2. Whether text at the very bottom of the lens is comfortable to read at 30° field of view, or the block should sit higher (a fixed `352`, or extra bottom padding).

Card 11 checked `100vh` in Studio: the page is 352 tall there too, and the block sits at its bottom.

### Fonts and sizes

(Monochrome)

| Token | Font | Size | Weight | Use in Subtext |
|---|---|---|---|---|
| `display` | monospace | **24 px** | 700 | the cue line |
| `heading` | monospace | 18 px | 700 | the cue line if 24 px doesn't fit |
| `body` | sans-serif | 15 px | 400 | teammate note |
| `body-sm` | sans-serif | 13 px | 400 | spare |
| `label` | sans-serif | 13 px | 600 | the "NEXT · SLIDE 3" label |
| `caption` | sans-serif | 11 px | 400 | status ("Listening", "20 s left…"). 11 px may be too small; check on the device |

**Measured line lengths in 456 px** (aix preview, Ink runtime 0.21.1, December 4, 2026). I drew test strings on a scratch page and read the widths with the preview's own canvas `measureText`; the rendered ellipsis matched the numbers exactly (30 digits + "…" at 24 px). The preview's `sans-serif` has Helvetica/Arial widths and no kerning. **The glasses' own fonts may differ: re-measure on the device.**

| Line | Font | Characters per 456 px line |
|---|---|---|
| cue | 24 px monospace bold | **31** (every glyph 14.45 px; 30 + "…" when cut) |
| cue, smaller | 18 px monospace bold | 42 |
| label | 13 px sans-serif 600 | 63 digits; 61 characters of `SPEAKER NOTES · SLIDE 12 · REVISED…` capitals |
| status | 13 px sans-serif 400 | 63 digits; 81 characters of an ordinary sentence |
| teammate | 15 px sans-serif 400 | 54 digits; 71 characters of an ordinary sentence |

So the cue line is the tight one. Lowercase sentences fit more than digits or capitals.

**How Subtext uses this:** `glasses-rokid/lib/fit.ts` shortens each line in code before it's drawn. It's a port of G2's `fit.ts`, with these Rokid widths, a 4 px safety margin, "…" as the ellipsis, and a connective after a number no longer protected. It never drops numbers, negations or qualifiers. CSS `text-overflow: ellipsis` stays as the safety net. With these widths the G2 `worst-case` fixture fits unchanged (the teammate note is about 441 px), and `too-long` becomes `Paying cust. · 13, up from 4` (Step 2, card 03).

Our G2 cues are written as two short phrases joined by " · " (for example "First customer · 48 hours", 25 characters), so the 24 px cue line usually fits.

### Colours

(Monochrome; FAQ)
- One green, **`#40ff5e`**, on **`#000000`** (black, which is see-through).
- Hierarchy comes from opacity: **100%** (primary), **60%** (secondary text, borders), **40%** (fills, muted), **8%** (input and error backgrounds). Keep visible content at **40% or more**.
- **No second colour; errors and warnings stay green.** Emphasis comes from weight, an outline or a light fill.

### How fast and how often text can update

- **The docs give no numbers** for screen refresh rate or for the delay between `setData()` and the frame appearing. They only say updating data and the frame appearing "are also different moments: don't assume the new frame has already appeared just because `setData()` was called". `onReady` marks when the first frame was actually shown. (Runtime Mechanism)
- **Rokid's update rules:** combine fields that change together into **one `setData()`**; update only the changed path (`'cue.text'`); for fast-changing values, keep only the latest and send it **on the next frame** with `requestAnimationFrame`. Every message must still be **processed** in order, even though screen updates can be merged. (Runtime Performance)
- `requestAnimationFrame` "take[s] advantage of the highest available frame rate on the device". The actual rate isn't given. (Changelog)
- Animations should use `transform` and `opacity` only. Size and font changes force a layout pass. A `textchange` trigger can replay a short animation when a `<text>`'s content changes, which is handy for a subtle fade-in of a new cue. (WXSS animation)
- **Compared with G2:** on G2 every text change was a BLE write taking **about 83 ms per slot**, one write at a time (`glasses-app/src/lens/scheduler.ts`). On Rokid, the page renders on the glasses, and our cue arrives over the WebSocket (Q2) and is applied with one local `setData`. **Expect each update to be faster than G2's 4 × 83 ms**, but measure on the device: the time from a cue message arriving to the frame showing, using `performance.now()` around `setData` and `onReady`-style timing.
- **How often:** cues change at most every few seconds (at pauses), and the status line about once a second (the time countdown). That's far below any frame rate, so **no throttling is needed** beyond "latest value wins" per line.

### Our G2 cue model

The G2 lens draws four one-line slots (`glasses-app/src/lens/layout.ts`), from `LensView` (`glasses-app/src/lens/view.ts`):

| Slot | G2 position, brightness | What goes in it |
|---|---|---|
| `label` | y 136, brightness 2 | cue kind and source, e.g. `NEXT · SLIDE 3`, `DECK · SLIDE 4` |
| `cue` | y 164, brightness 4 (brightest) | the fact, e.g. `Traction · School pilot` |
| `mate` | y 202, brightness 3 | teammate note, shown as `Sender · text` |
| `status` | y 248, brightness 2 | timing or connection: `Listening`, `20 s left · move to ask` |

The speech service builds the label as `PREFIX · SOURCE` (`speech-service/src/live/session.ts`, `label()`), where SOURCE is `DECK · SLIDE n`, `DOC · …`, `NOTES · …` or `CORRECTED · …`.

### Mapping each cue onto the Rokid lens

Proposed styles: **label** = `label` token (13 px, 600) at 60%; **cue** = `display` (24 px monospace bold) at 100%; **mate** = `body` (15 px) at 100% with the sender at 60%; **status** = `caption` / `body-sm` at 40–60%. All in one column, **anchored to the bottom** of the 480 × 352 canvas with the top left empty so the room stays visible (as on G2).

| Cue (source in our code) | label line | cue line | Extra treatment on Rokid |
|---|---|---|---|
| **NEXT** (`session.ts` next: `label('NEXT', src)`, text `joinTitle(section, point)`) | `NEXT · SLIDE 6` | `The ask · two introductions` | Plain cue style. |
| **ANSWER** (`label('ANSWER', src)`, `answerText`); no-figure case `ANSWER` + `<subject> · no figure in materials` | `ANSWER · SLIDE 5` | `Up to 30 paying customers` | Same style. The no-figure case stays green, cue text at 60% so it doesn't read as a number. |
| **CHECK** (contradiction: `label('CHECK', src)`, text `<Deck/Notes/Doc> says · <value>`) | `CHECK · SLIDE 4` | `Deck says · 48 hours` | **No red.** Give the cue line a 2 px green outline (`card-highlight`: 40% fill + green outline) so a correction stands out from a normal cue. |
| **BACK TO** (resume: `label('BACK TO', src)`, `joinTitle`) | `BACK TO · SLIDE 4` | `First customer · 48 hours` | Plain cue style. |
| **TIME** (timing: label `TIME`, text `N s left · move to <section>` or `Time up · <section>`) | none (or `TIME`) | none | On G2 this sits on the **status** line. Keep it there at 60%, bold for "Time up". It never replaces the main cue. |
| **Teammate note** (`mate: { sender, text }`) | none | none | Own line under the cue: `Adhvik` at 60% + `· Slow down, look at the judges` at 100%, 15 px. |
| **Listening state** (`STATUS.listening = 'Listening'` in `session/derive.ts`; also `Connecting`, `Reconnecting`, `Mic disconnected`, `Cues offline`, `Ended · review on phone`) | none | none | Status line at 40%, `caption` size. With no cue, only this line shows, so the lens is almost empty while you talk. A subtle opacity pulse is optional. |

**Sketch of the cue page** (WXML/WXSS per UI Development, WXSS properties and Monochrome; **not yet built or run**, that's card 11):
```html
<page>
  <view class="lens">
    <view class="block" ink:if="{{ cue }}">
      <text class="label">{{ label }}</text>
      <text class="cue {{ kind === 'check' ? 'check' : '' }}">{{ cue }}</text>
    </view>
    <text class="mate" ink:if="{{ mate }}"><text class="who">{{ mate.sender }}</text> · {{ mate.text }}</text>
    <text class="status" ink:if="{{ status }}">{{ status }}</text>
  </view>
</page>
<style>
.lens { display: flex; flex-direction: column; justify-content: flex-end; gap: 6px;
        height: 352px; padding: 0 12px 16px; background: #000; }
.label, .cue, .mate, .status { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.label  { font: 600 13px sans-serif; color: rgba(64,255,94,0.6); }
.cue    { font: 700 24px monospace; color: #40ff5e; }
.check  { border: 2px solid #40ff5e; border-radius: 12px; padding: 2px 8px; background: rgba(64,255,94,0.08); }
.mate   { font: 400 15px sans-serif; color: #40ff5e; }
.who    { color: rgba(64,255,94,0.6); }
.status { font: 400 13px sans-serif; color: rgba(64,255,94,0.4); }
</style>
```
- Each server message → one `setData({ label, cue, kind, mate, status })` with only the changed fields.
- A tap hides the cue (`cue: null`) or the note (card 09).

### What changes from the G2 code

1. **Drop the per-pixel slot placement and the BLE scheduler.** Keep `LensView` and `derive.ts` (the state-to-view logic) as they are, and render with WXML + `setData`.
2. **Line fitting:** set `fit.ts`'s width to about 456 px with Rokid's fonts, or rely on CSS ellipsis plus our meaning-preserving shortening for the cue line. Measure actual glyph widths on the device; the G2 bitmap font metrics (`g2-font.json`) don't apply.
3. **Brightness 2/3/4 becomes opacity 40/60/100%.**
4. **CHECK gets an outline, since there's no red.**
5. Keep the **top of the lens empty** and the cue block at the bottom.

### Still to verify on real glasses

1. Readability of 24 px monospace and 13 px labels at 30° FOV and 1500 nits, indoors and in bright light.
2. Characters per line at each size.
3. Delay from WebSocket message to visible text.
4. Whether `_blank` full screen covers the whole 480 × 352, or the system reserves a status area.

## Q4 Input

**Question:** which touch, tap, swipe, button and head-gesture events can an agent read, and how? How do they map to Subtext (tap hides the cue, double tap brings it back), and how does that compare with `glasses-app/src/input/normalize.ts` on G2?

**Sources:**
- From `documentation/` in `yodaos-project/AIUI` (commit `c3cd000`): `1-framework/open-agent-format/page-events` (Events, including its "Rokid Glasses" key section), `1-framework/open-agent-format/focus` (Focus / Navigation mode), `1-framework/open-agent-format/target` (Target), `3-api/framework/page` (Page API), `6-design/interaction` (Interaction Design), `7-tools/editor` (AIUI Editor), `0-guide/performance/full-color`, `0-guide/basic/device/imu`, and the YodaOS-Sprite hardware specs.
- Rokid's samples in the same repo: `samples/realtime-voice-intelligence`, `samples/nes`, `samples/capabilities`.
- Our code: `glasses-app/src/input/normalize.ts`, `input/adapter.ts`, `main.ts`.

### What the glasses have

- **One temple touchpad and one function key** (hardware specs). There's **no ring** like Even's R1; the docs don't mention a Rokid Ring for these glasses.
- Rokid's interaction modes: **voice**; **temple slide** (scroll, switch page, adjust a value); **temple click or tap** (confirm or trigger); **head tracking**; **head gestures** (nod or shake). (Interaction Design)
- AIUI Studio's simulator has buttons for "**back, single click, and forward/backward swipes**". (AIUI Editor)

### Events a page can read

| Event | How | What it is | Built-in behaviour if not intercepted |
|---|---|---|---|
| **`Enter`** | `onKeyDown` / `onKeyUp`, `event.code === 'Enter'` | "confirming or activating the current target", the **temple click or tap** | On `keyup`: enters navigation mode or activates the focused element |
| **`ArrowUp` / `ArrowDown`** | same | up and down, the **temple swipes** | On `keyup`: scrolls the root view |
| **`Backspace`** | same | "a back action" | On `keyup`: goes back one level, or **asks to close the app** |
| **`GlobalHook`** | same | "a touch event from the **button on the glasses temple**" (the function key) | None documented: "suitable for device-specific shortcut interactions" |
| **`tap`** | `bindtap` / `catchtap` on an element, or `addEventListener('tap')` | a completed touch or click, or navigation activation on an element. Drags of more than 8 px don't count | Activates the control |
| **Voice or touch wake** | `onVoiceWakeup(event)`; `event.keyword` is `'Hi Rokid'`, `'乐奇'` or `'clickAiAssist'` (touch wake) | the system wake word or the assistant touch gesture | Starts Rokid's assistant. The docs' example calls `event.preventDefault()` here to take it over |
| **Head gesture** | `this.enableWorldAwareness({ mode: 'normal' \| 'micro' })` in `onLoad`, then `onHeadGesture(event)` | **`nod`** or **`shake`**, with `confidence` from 0 to 1, `duration`, and `dominantAxis` `pitch`/`yaw` | None. Turns off automatically when the page unloads |
| Head gesture progress | `onHeadGestureStateChange(event)` | `start`, `update`, `end`, `cancel`, plus `displacement`, `peakVelocity`, `stable` | None |
| Raw motion | `Accelerometer`, `Gyroscope`, `AbsoluteOrientationSensor` at around 30–60 Hz | raw IMU data | None |

(Events; Focus; Target; `0-guide/basic/device/imu`)

- **Taking over a built-in behaviour:** call **`event.preventDefault()` in `onKeyUp`**, and the host skips its default action. Listeners can also be added with `addEventListener('keydown' | 'keyup', fn, { capture, signal })`. (Events)
- **Focus matters:** keys and navigation reach the page only while it **has host focus**. Unfocused pages are limited. (Focus)
- **Rokid's warnings:**
  - "Do not assume that temple input mappings match another model. Verify interaction on the target device." (`0-guide/performance/full-color`)
  - Don't treat ordinary head movement as authorization for a high-impact action, and always offer a non-head alternative. (Interaction Design)

### What the docs do *not* say

- **The exact physical mapping.** Which temple gesture produces which `event.code` isn't spelled out. The usual reading, supported by the simulator's "back, single click, forward/backward swipes" and the Focus page, is: **click/tap → `Enter`**, **swipe forward/back → `ArrowDown`/`ArrowUp`** (which way is which isn't stated), **back gesture → `Backspace`**, **function key → `GlobalHook`**. **Log `event.code` on the device** to confirm.
- **There's no double-tap event for pages.** The only double tap in the docs is the host's: double-tapping a card in chat opens the page full screen (`_blank`). (Target) **There's no long-press event** either. A long press may be what fires the touch wake (`'clickAiAssist'`), but that isn't stated.
- **Not documented:** whether the function key sends `keydown`/`keyup` pairs on every host ("Some host integrations also report" `GlobalHook`), and key-repeat timing.

### How Rokid's own samples handle keys

From the samples:
- `realtime-voice-intelligence` (a live-listening agent, the closest to Subtext): page-level **`onKeyUp`**, where "arrows move the cursor, **Enter confirms**, `preventDefault()` when handled", and **"Enter exits"** the live screen. It listens with **far-field** by default.
- `nes`: `onKeyUp` for `ArrowUp`/`ArrowDown` (move selection) and `Enter` (open). `Escape`/`Backspace` → `wx.navigateBack()` with `preventDefault()`.
- `capabilities/recorder` and `scanner`: `onKeyDown` with **`Enter`** to start or stop recording, or capture.

So **Enter is the main "do it" key** in practice, and the arrows are for moving.

### Our G2 input today

`glasses-app/src/input/normalize.ts` maps the Even Hub SDK's raw events to intents:
- **Event types** mirrored from `OsEventTypeList`: `CLICK`→`tap`, `DOUBLE_CLICK`→`double_tap`, `SCROLL_TOP`→`swipe_up`, `SCROLL_BOTTOM`→`swipe_down`, `LONG_PRESS`/`LONG_PRESS_RELEASE`, foreground enter/exit, and system or abnormal exit. IMU samples are ignored.
- **Sources:** `TEMPLE_R` (1), `RING` (2), `TEMPLE_L` (3).
- **Quirks:** a missing `eventType` means CLICK (protobuf drops zeros), and taps are read from `sysEvent`, `textEvent` or `listEvent`.

`input/adapter.ts` drops duplicates, and when a `double_tap` arrives right after a `tap` it marks `rollbackTap`. Hardware sends a click before the double click, so the first tap's hide is undone. `main.ts` then applies:
- **`tap` → `session.dismiss()`** (hide the focused line).
- **`double_tap` → `session.recall()`**, undoing that preceding dismiss if needed. In the end phase, it opens the exit dialog instead.

Taps from the right temple, left temple and ring all count the same.

### Proposed mapping for Subtext on Rokid

| Subtext action | G2 (today) | Rokid (proposed) | Notes |
|---|---|---|---|
| **Hide the cue or note** | `tap` | **`Enter` on `keyup`**, single press. Call `preventDefault()`. | Keeps our "one tap hides". Without `preventDefault()`, Enter would start Rokid's navigation mode. |
| **Bring it back** | `double_tap` | **Two `Enter` presses within about 350 ms**, detected by us | No platform double tap, so we time it ourselves. Apply the hide on the first press (instant), and undo it plus recall on the second, like G2's `rollbackTap`. One tap never feels delayed. |
| Bring it back (backup) | none | **`GlobalHook`** (temple button) | A one-press recall with no timing involved. Handy if double taps are unreliable. |
| Previous / next cue (optional) | `swipe_up`/`swipe_down` (unused) | **`ArrowUp`/`ArrowDown`** with `preventDefault()` | Could step back to the last cue. Our page doesn't scroll, so take these over to stop Rokid scrolling the root view. Leave them out of v1 unless they're useful. |
| End the pitch, back out | double tap in the end phase → exit dialog | **`Backspace`**: `preventDefault()`, then our own "End talk?" confirm on the lens (second Backspace = yes) | Stops a stray back swipe from closing Subtext mid-pitch. |
| Don't let the assistant take over | none | **`onVoiceWakeup`**: `preventDefault()` while a talk is live | Stops "Hi Rokid" or the touch-wake gesture from opening Rokid's assistant over the cues. Check it's allowed and behaves on the device. |
| Hands-free hide / recall (optional) | none (IMU ignored) | **`onHeadGesture`**: `shake` → hide, `nod` → recall, only with `confidence ≥ 0.8`, `mode: 'normal'` | **Off by default:** presenters nod and shake their heads naturally while speaking, so false triggers are likely. Rokid also warns against using head movement as the only path. Maybe a setting for practice runs. |

**Correction (December 4, from Studio's simulator; see "Studio simulator" below):** the simulator sends **`GlobalHook` before every gesture**, then `Enter` for a tap, **`Backspace` for a double tap**, `ArrowDown` for a forward swipe and `ArrowUp` for a backward swipe. So `GlobalHook` can't mean "recall", and the double tap is `Backspace`, not two `Enter`s. The cue page now uses: `Enter` = hide; `Backspace` on a hidden cue = show (and kept from closing the app); `Backspace` on a showing cue = Rokid's back, which exits; `GlobalHook` swallowed. The "End the pitch" row above needs rethinking, because `Backspace` is now the recall gesture.

### How the code would change

- **Keep:** the intent vocabulary (`tap`, `double_tap`, `swipe_up`/`swipe_down`) and the session actions (`dismiss`, `recall`, `undoLastDismiss`, the exit flow) in `session/` and `main.ts`. They're already independent of the device.
- **Replace `normalize.ts` for Rokid** with a small `normalizeRokidKey(event)`:
  - `Enter` → `tap`
  - `GlobalHook` → `double_tap` (the explicit recall)
  - `ArrowUp`/`ArrowDown` → `swipe_up`/`swipe_down`
  - `Backspace` → a new `back` intent
  - Then a Rokid adapter turns two `tap`s within the window into a `double_tap` with `rollbackTap`, mirroring `input/adapter.ts`.
- Source becomes `'temple'` (one touchpad and one key) instead of `temple_r`/`temple_l`/`ring`.
- Handle input in **`onKeyUp`** (where `preventDefault()` cancels the defaults), plus a quick `onKeyDown` for instant feedback if needed.

### Voice and touch wake on the cue page (Step 2, card 08)

- **What the docs say:** `onVoiceWakeup(event)` runs for **voice wake** (`event.keyword` `'乐奇'` or `'Hi Rokid'`) **and touch wake** (`'clickAiAssist'`), and "to intercept the host's default behavior, call `event.preventDefault()`". The page doesn't need to check the keyword. Nothing on the page limits this to a target, so it should work in our full-screen `_blank` page. If the page doesn't stop it, the event also reaches the App-level `onVoiceWakeup`. (Events, https://open.rokid.com/aiui/framework/open-agent-format/page/events, read December 4, 2026; `3-api/framework/page`; `3-api/framework/app`)
- **What Subtext does:** the cue page calls `event.preventDefault()` on every wake while it's open (`WAKE_GUARD` in `pages/cue/index.ink`), so "Hi Rokid" or a touch wake can't cover the cues mid-pitch. With `DEBUG` on, the debug line shows `key wake <keyword>`.
- **Not tested yet:** aix preview has no wake button, and the Studio simulator's voice input wasn't tried. **Still to verify on the glasses** that `preventDefault()` really keeps the assistant away in `_blank`, for the voice and the touch wake.

### Still to verify on real glasses

1. Log every `event.code` (`onKeyDown` and `onKeyUp`) for a tap, a double tap, a forward and a back swipe, a long press, and a press of the function key.
2. Whether a fast double tap arrives as two `Enter`s, or the host swallows or merges them.
3. That `preventDefault()` on `Enter`, `ArrowUp`/`ArrowDown` and `Backspace` really stops the defaults in `_blank`.
4. Whether `onVoiceWakeup` + `preventDefault()` keeps Rokid's assistant from covering the cue page (built in card 08, `WAKE_GUARD`; see above).
5. False-trigger rate for nod and shake during a real pitch, if we offer it.

## Hello-lens skeleton (Step 1, card 11)

Built December 4, 2026 in `glasses-rokid/` (see its README).

- Scaffolded with `npx @yodaos-pkg/create-aiui-agent@2.1.3`, which gives `AGENTS.md`, `app.js`, `app.json`, `package.json` and `pages/index/index.ink`. The starter template itself handles `Enter` and `GlobalHook` in `onKeyUp`, which matches Q4.
- `aix check` (CLI 0.13.0): **0 diagnostics**. `aix pack` → `subtext.aix`, **3.78 KB**. `aix preview --dev` ran on **Ink runtime 0.21.1**, with simulated temple keys **← (back), Enter, ↑, ↓** on the right.
- **Checked in the preview:** the cue renders at the bottom in green; one Enter hides it; a double Enter brings it back; the debug line shows `key Enter`.
- **Quirk found:** AIUI's TypeScript rejects mixed type/value imports (`import { a, type B }`) at runtime ("Unsupported TypeScript feature: mixed type/value imports"), and `aix check` doesn't catch it. Use separate `import type` lines.
- **Quirk found:** macOS `.DS_Store` gets packed unless it's in `.aixignore`.

## Studio simulator (Step 1, card 12)

Tested December 4, 2026 in AIUI Studio Global **1.4.0** (web bundle `international-rizon-web` 1.7.12, file `assets/index-7CTBuG8z.js`). These facts come from using Studio and from reading that bundle, not from the AIUI docs, which don't cover them.

### Getting the agent in

- **The account must be linked to Hi Rokid first.** See "Our `EXECUTION_FAILED` error" above.
- **The GitHub import works**, and it needs no folder picker: New Agent → Import from GitHub → `https://github.com/abhijandyala/Subtext_Heads_Up_Hackathon/tree/abhijandyala/glasses-rokid`. Studio downloads the branch's zip from GitHub and opens the folder as an in-memory project. It's **read-only**: Studio never writes back to GitHub, and new commits need another import.
- **Studio bug in English mode:** a link with a branch *and* a folder fails with "GitHub ref not found: abhijandyala/glasses-rokid". Studio tries each split of `<ref>/<path>`, longest first, and should move on when a ref isn't found. But it recognises "not found" by comparing the error to the untranslated Chinese text "GitHub 引用不存在：", and in English the error has already been translated, so it stops at the first try. **Workaround:** switch Studio to 中文 (account menu → Language), import, then switch back. A commit hash doesn't work either: Studio only looks up branches and tags.
- Studio named the imported agent after the repo owner ("abhijandyala…"), with a "Pending" (待上传) badge.

### How the simulator shows the page

- The simulator shows a **480 × 640 portrait** frame of the glasses' screen, but draws the agent page on a **480 × 352** canvas placed mid-way down it (corrected in card 11, below). Which height the real lens gives a page still needs checking on the glasses.
- The page picker lists the page as **"page-Subtext"**. The simulator boots to the glasses' home screen ("Wake the AI assistant by saying 乐奇"), and choosing the page opens it.
- The cue renders as designed: label at 60 % green, 24 px monospace cue at 100 %, status at 40 %.

### Temple controls: what the simulator sends

From the function that handles the simulator's Temple Controls buttons (in the bundle above), each button sends a key down and key up of **`GlobalHook`**, then:

| Simulator button | Key the page gets |
|---|---|
| Click (单击) | `Enter` |
| Double-click (双击) | `Backspace` |
| Swipe forward (向前滑动) | `ArrowDown` |
| Swipe backward (向后滑动) | `ArrowUp` |

- **First run, old code:** Click hid the cue (`key Enter` on the debug line). Double-click **closed Subtext** and went back to the home screen, because `Backspace` wasn't handled.
- **After the fix (commit 592ffa1):** Click hides; Double-click brings the cue back with `key Backspace` on the debug line and **the app stays open**, so `preventDefault()` on `Backspace` works in the simulator; a second Double-click on the visible cue exits to the home screen, as designed.
- Studio's own system screen treats a double tap as "clear the conversation and reset". On real glasses, `Backspace` (double tap) is probably the system "back" too.

### Step 2 lens in Studio (card 11, December 4, 2026)

**How it got in:** pushed commit 52dbbb9, then New Agent → Import from GitHub with Studio in 中文 (opening `https://aiui-global.rokid.com/?lang=zh-CN` switches it directly), then back to English from the account menu. The import kept working after the switch. Nothing else was uploaded and Submit wasn't used. Then Simulator → page picker → **page-Subtext**, which logs "Subtext started".

**All 26 demo frames** were stepped through with **Swipe forward**, from NEXT to Ended, and each was zoom-screenshotted into `docs/rokid/shots/step2/studio/<frame id>.png` (359 × 264, the size Studio displays). Swipe backward goes back one frame, and Swipe forward on Ended stays on Ended.

**Temple Controls**, checked by reading the page canvas's pixels (one band of green per text line):

| Frame | Action | Result |
|---|---|---|
| teammate | Click | label and cue gone; note, status, hint and debug stay |
| teammate | Click again | note gone |
| teammate | Double-click | note back |
| teammate | Double-click | label and cue back: identical to the start |
| teammate | Double-click with nothing hidden | no change, **Subtext stays open** |
| teammate-focus | (arrive) | label 60 % (green 153), cue 60 % (153), note **100 % (255)**: the focus swap |
| teammate-focus | Click | the **note** hides first; the cue goes back to 100 % |
| ended | Click | no change |
| ended | Double-click | **Subtext closes**; the log says "Returned to system simulation" |

**aix preview compared with Studio:**

| Aspect | aix preview | Studio simulator | Ours to fix? |
|---|---|---|---|
| Page size | 480 × 352 | **480 × 352** canvas (960 × 704 at 2×), drawn mid-way down a 480 × 640 glasses frame | No. `100vh` = 352 in both, and the block sits at the bottom of the page. |
| Fonts and widths | 24 px mono digit 14.45 px; 15 px sentence 382.7 px | the same, measured in Studio's page | No: both use the host Chrome's fonts. Real glasses may differ. |
| Opacity | 255 / 153 / 102 for 100 / 60 / 40 % | the same | No |
| CHECK card | 2 px outline, 8 % fill, rounded | the same | No |
| Position | block at the bottom of 352 | the same within the page | No |
| Keys | buttons send the key only (Enter, ←=Backspace, ↑, ↓) | every control sends `GlobalHook` first, then the key; the debug line shows the second | No: `GlobalHook` is swallowed |
| Exit | double tap on Ended: preview goes blank | double tap on Ended: back to the glasses' home screen | No |

**Fixed:** nothing in the page. Studio rendered the same as the preview, so there was nothing to re-import. Our own docs were wrong, though: they said Studio gives the page 640 px. I corrected the `LENS_HEIGHT` comment in `pages/cue/index.ink`, the README and the Layout height note.

### More Ink facts from the Step 2 fixes (card 13, December 4, 2026)

Checked in aix preview and again in Studio's simulator, re-imported from GitHub at commit 8b8434c.
- **`ink:elif` works** in an `ink:for` block, as the Conditional Rendering page says ("Keep `ink:if` / `ink:elif` / `ink:else` branches adjacent"). The status row with the "1 hidden" marker uses it. (`1-framework/wxml/conditional-rendering`)
- **`setTimeout` / `clearTimeout` work in page logic.** The half-second flash of the status line is a timer, a second `setData`, and a cleanup in `onUnload`. In Studio, the status line read 255 (100 %) for one sample, then went back to 102 (40 %). (`0-guide/runtime/js`)
- **Child `<text>` inherits the row's colour.** A flex-row `<view>` with an opacity class (`op-40`, `op-100`) colours the `<text>`s inside it unless they set their own colour. The teammate and marker rows rely on this.
- **Before Start, an unconsumed `Backspace` closes the agent in Studio**, as on Ended: "Returned to system simulation".
- **Studio's language** can be switched straight to Chinese with `https://aiui-global.rokid.com/?lang=zh-CN`, which is handy for the GitHub-import bug. Switching back from the account menu keeps the imported agent.

### Still to check on real glasses

1. Do the glasses send the same keys (`GlobalHook` first, `Backspace` for a double tap)?
2. Does `preventDefault()` on `Backspace` keep Subtext open on the device, as it does in the simulator?
3. Where does a 352 px page sit on the real lens, and is 640 px of height usable?


## Backend facts for the agent (Step 3, Dec 4, 2026)

From building and testing the Railway backend (details in [step3-backend-plan.md](step3-backend-plan.md)):
- **Token:** speech-service accepts `SUBTEXT_TOKEN` as `Authorization: Bearer <token>` on the WebSocket upgrade, which suits `wx.connectSocket({ header })`, or as `?token=<token>`, which suits the Web `WebSocket`, since it can't set headers. Without it the upgrade gets HTTP 401 with the body "Unauthorized: missing or wrong token". `/health` is open and leaks no talk ids.
- **Limits with a token set:**
  - At most 1 MB per WebSocket message; 250 ms of 16 kHz s16le is 8,000 bytes plus the 32-byte header.
  - A live session that gets no audio frames for 120 s is ended, so the agent must keep streaming (silence included) while a talk runs.
  - 30-minute sessions; 5 sessions at once.
  - A WebSocket ping every 30 s, and sockets that don't answer are dropped. **Unknown:** whether Rokid's socket (`wx.connectSocket` / `WebSocket`) answers protocol pings. Check on the device.
- **Cue timing:** the server sends `cue_show` at the moment of a pause, just before `pause_start` and without a `pause_id`. Locally the cue reaches the client 2–62 ms after the pause began, which is about 1.0–1.06 s after the speaker went quiet (the 1 s pause rule plus processing). The Railway numbers come with card 08's run.
- **Studio import:** a git-ignored config file (server URL and token) is **not** in a Studio GitHub import. Use a local-folder import or `aix install` for anything that needs the token.

## Runtime facts from Step 4 (aix preview, December 9, 2026)

- **TypeScript Ink can't run.** Ink strips types, but leaves these in. QuickJS then refuses the whole module, and the page doesn't load, with only "Exception generated by QuickJS":
  - class member modifiers `private` / `readonly` / `public` / `protected` ("expecting ';'");
  - optional parameters `f(a?: number)` ("Unexpected token '?'");
  - `declare const x` (kept as a `const` with no value).

  These all work: classes, typed class fields, `as`, generics, the non-null `!`, `?.`, `?.()`, `??`, `catch {}`, default parameters, `**`. `glasses-rokid/lib/ink-syntax.test.ts` checks every shipped file.
- **To get the real error:** load the module with a dynamic `import(path).catch(e => console.log(String(e)))` from the page. Dynamic import works, and the `catch` gets the `SyntaxError` with a line number.
- **`SocketTask.send` takes the data itself:** `task.send(arrayBuffer)` or `task.send(string)`. WeChat's `task.send({ data })` throws "TypeError: Expected String or ArrayBuffer/Uint8Array". `onMessage` gives `{ data }`.
- **aix preview runs sockets on the browser's WebSocket,** so `wx.connectSocket({ header })` fails with "WebSocket custom headers are not supported by browser WebSocket". Use `?token=` there. The glasses' native runtime is documented to send headers (still to confirm on the device).
- **What aix preview offers in the page:** `wx.connectSocket`, `wx.createSocket`, `wx.request`, `wx.media.getRecorderManager()` (returns an object), `wx.media.createCameraContext`, `wx.speech`, storage, `WebSocket`, `fetch`, `navigator.mediaDevices.getUserMedia`. There's no `MediaRecorder`. It reached `wss://…up.railway.app` and `http://127.0.0.1:<port>`.
- **Dev-mode reloads lag:** wait about 2 s after saving before reloading, or the preview may still serve the old files.
- **Live mode** (Step 4): see [step4-result.md](step4-result.md).
