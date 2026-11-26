# T2: real pairing check (Nov 26 2026)

Dev bot **@speaking_cues_dev_bot**, invite made with `npm run invite -- --to Abhi --title "Pitch · Speaking cues"`
(single use, 15 minutes).

| Step | Result |
|---|---|
| Open the invite (Telegram Web: the t.me page's **Start bot** button needs the desktop app, so `/start <token>` was typed into the bot chat, which sends exactly the same update) | Card with the talk title, "Your notes go to Abhi (wearing G2 glasses)", and **Join** / **Not me** |
| Press **Join** | Card replaced by "You’re in. Your notes go to Abhi during “Pitch · Speaking cues”…", and the buttons are gone (18:50 local) |
| Service log | `[pair] user <id> joined demo → demo:abhi as "Abhi"` |
| Database | one active pairing (`talk demo`, recipient `demo:abhi`, display name `Abhi`); the invite is marked used, TTL 900 000 ms |
| `/health` | `polling: running`, 2 updates handled, no error |

Here Abhi plays the teammate, so the sender and recipient names match. The rest of the done-when
list is covered by tests against the fake Bot API (`notes-service/tests/pairing.test.ts`):
- a reused link
- a link after 15 minutes
- a link that expires while its card sits unanswered
- two people pressing Join on the same link
- double and redelivered presses
- **Not me**
- re-pairing
- blocking the bot

**Still to do with a second Telegram account:** someone else opening a link that's already been
used, and an unpaired account sending a message.

Tip for the demo: on a computer with only Telegram Web, open invite links with **Open in Web**, or
paste `/start <token>` into the bot chat. On phones the link opens the app directly.
