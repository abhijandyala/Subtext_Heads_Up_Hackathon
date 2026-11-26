# T0: real Telegram check (Nov 26 2026)

Dev bot **@speaking_cues_dev_bot**, created by Abhi in @BotFather. The token is only in the gitignored
`notes-service/.env`.

| Check | Result |
|---|---|
| `npm run dev` boots against the real Bot API | `commands and profile text updated`, then `@speaking_cues_dev_bot polling` |
| `/start` from a real Telegram account | Bot replied "Hi! I pass your notes to a presenter’s glasses while they speak. To start, open the invite link the presenter sent you." (18:27 local) |
| `/health` after the reply | `{"ok":true,"bot":"@speaking_cues_dev_bot","polling":"running","updates_handled":1,"apps":0,"error":null}` |
| Stop (SIGTERM) | lock file removed; `poll_offset` saved in `data/bot-9247543733.db`; 1 row in `processed_updates` |
| Restart | `polling (… offset 163849038)`: resumed at the saved offset, **0 updates re-handled**, no second reply, profile not re-sent (unchanged) |
| Token in logs | none (the log was grepped for the token) |
| `npm run secret-scan` | clean; `.env` files ignored |

The screenshot of the chat isn't committed because it shows other private chats. Unit and process
tests for the same behaviour: `notes-service/tests/` (36 tests, fake Bot API).
