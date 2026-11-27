# Speaking cues for Even G2

A private memory jog for prepared speakers. After about a second of silence, the G2 glasses show a few
words grounded in the speaker's own material, plus an optional line from a teammate via Telegram.
Built for the DoraHacks Heads Up hackathon (Nov 2026).

## Layout
| Path | What |
|---|---|
| `glasses-app/` | Even Hub web app: lens, gestures, mic capture, gateway client (Abhi). See its README. |
| `notes-service/` | Telegram bot + notes storage for live teammate notes (Abhi, section 2). See its README. |
| `docs/phase-cards/` | Build plan for each section. |
| `docs/contract.md` | Event contract between the app and the AI/speech service (draft, pending review). |
| `docs/notes-relay.md` | Notes relay between our notes-service and the glasses app (section 2). |
| `docs/sdk-notes.md` | Verified Even Hub SDK and simulator behaviour. |
| `evidence/g21/demo.mp4` | **45 s section demo** of the glasses half in Even's simulator (AI cues simulated, labelled). |
| `evidence/t13/demo.mp4` | **27 s section 2 demo**: a real Telegram message reaches the lens, then tap, double tap, edit and Withdraw, with the real status card beside the lens. |
| `evidence/` | Simulator screenshots that back up each phase. **Start with [`evidence/sim-test/`](evidence/sim-test/README.md)**: one unattended run of every check, with a screenshot after every step. |

The AI, listening and speech service is built separately by Adhvik and talks to the app through `docs/contract.md`.

## Quick start (glasses app)
```
cd glasses-app
npm install
npm run dev
npm run sim:auto
npm run gateway -- --sim http://127.0.0.1:9898
npm test
npm run sim-test   # all simulator checks, unattended → evidence/sim-test/
```
