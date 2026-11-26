# notes-service (section 2: Telegram live notes)

A small Node service we own. It runs the Telegram bot that teammates message. It keeps talks, invites,
pairings and notes in SQLite. Later (T4) it sends notes to the glasses app over a WebSocket. The bot
token stays here: never in the glasses app, never in git. Plan: [`docs/phase-cards/02-telegram-live-notes.md`](../docs/phase-cards/02-telegram-live-notes.md).

## Set up a bot (you do this, once per bot)
1. In Telegram, open **@BotFather** and send `/newbot`. Pick a name and a username ending in `bot`.
2. Copy the token into `notes-service/.env` (copy `.env.example`). `.env` and `.env.demo` are gitignored.
   **Never paste the token into chat, an issue, or a commit.** If it leaks, send `/token` to BotFather to rotate it.
3. Make **two bots**: a dev bot (`.env`) for tests and rehearsals, and the demo bot (`.env.demo`).
4. Optional in BotFather: a profile picture. The service sets the commands menu, description and
   about text itself from [`src/copy.ts`](src/copy.ts).

## Run
```
cd notes-service
npm install
npm run dev            # dev bot (.env)
npm run demo           # demo bot (.env.demo)
npm test               # 52 tests, fake Bot API, no network
npm run typecheck
npm run secret-scan    # no token-shaped string anywhere git can see; .env files ignored
npm run invite -- --to Abhi --title "Pitch · Speaking cues" [--name Adhvik] [--minutes 15]
                       # dev stand-in for the phone: prints a single-use invite link (T10 adds the API + QR)
```
`GET http://127.0.0.1:8790/health` returns the bot username, polling state, last update time and the
number of connected glasses apps (always 0 until T4). It returns 503 if polling has stopped.

## How it behaves (T0, T1)
- **Long polling, not a webhook.** It needs no public URL, so it runs on the laptop next to the
  simulator. On boot it calls `deleteWebhook` **without** dropping pending updates, because queued
  updates are teammates' notes.
- **Exactly one poller per bot:**
  - A lock file (`data/bot-<id>.db.lock`) stops a second copy on the same machine, and a lock left
    by a dead process is taken over.
  - A 409 from Telegram (another machine polling) stops polling with a clear message, and `/health`
    turns 503.
  - Never run the bot on the laptop and a server at the same time.
- **One database per bot** (`data/bot-<id>.db` by default). The poll offset and pairings belong to
  one bot, and opening a database with another bot's token is refused.
- **Restarts don't re-handle anything:**
  - The poll offset is saved after every update.
  - Every update is also claimed in `processed_updates` before it is handled. A redelivered update,
    even with a lost offset, does nothing: no rows and no second reply.
- **Zero repeated sends:**
  - A 429 is retried after Telegram's `retry_after`, because Telegram didn't act on it.
  - A 5xx or a network error on a send is **not** retried, because the message may have gone
    through. The service logs it and moves on.
- **The token is redacted** from every log line, including error text that carries a request URL.
- **Private chats only** for now; group mode is the T15 stretch. Blocking the bot ends that user's
  pairing.

### Pairing (T2)
1. The speaker makes an invite. The phone will do this in T10; for now, run `npm run invite`.
   - The token is 22 random base64url characters, which fits Telegram's deep-link rules.
   - It works **once** and expires after **15 minutes**.
   - The link is `https://t.me/<bot>?start=<token>`.
2. The teammate opens the link and Telegram sends `/start <token>`. The bot replies with a card
   showing:
   - the **talk title**
   - **who the notes go to**, and whether they wear the G2
   - how the teammate's name will look on the lens
   - **Join** and **Not me** buttons
   Nothing is paired yet.
3. **Join** pairs the teammate's Telegram `from.id` with that talk and recipient, and the card turns
   into "You're in…".
   - The bot answers every button press before doing anything else, so the teammate never sees a
     spinner.
   - The invite is checked again on Join, because the card may have sat for a while. Using it and
     pairing happen in one transaction.
4. **Not me** cancels the link, because it reached the wrong person.

Refusals, each with its own plain message ending in "ask the presenter for a new one":
- an unknown or malformed link
- an expired link
- a link that's already been used: whoever used it is told they're already in
- a cancelled link
- the second of two people pressing Join on the same link

Other cases:
- **Re-pairing:** a link for another talk says "Joining moves you to this talk", then "You've left …".
- **A double press or a redelivered press** pairs once and edits the card once.
- **The name on the lens** is the speaker's override (`--name`), otherwise the Telegram first name.
  It is cleaned of control characters and cut to its first word if it is longer than 16 characters.
- **Blocking the bot** ends the pairing.
- `removeTeammate()` (for the phone, T10) ends it and tells the teammate politely, once.

### What the bot does today
- `/start` with no link: says how to get invited, or shows the pairing if there is one. With a link:
  see Pairing above.
- `/help`: explains notes, how to correct them, and how to withdraw them. It also explains that
  deleting a message does nothing, because Telegram doesn't tell bots about deletions.
- `/status`: the talk, the recipient and the name on the lens. The note list arrives in T6.
- `/withdraw`: nothing to withdraw yet (T7).
- A message from someone unpaired: "You're not paired with a talk yet".
- A message from a paired teammate before the talk starts: "“<talk>” hasn't started yet". Turning
  messages into notes is T3.
- Photos, stickers or voice from a paired teammate get "Text only for now".

### Data model (T1)
All of it is in [`src/store.ts`](src/store.ts), and every write is idempotent:

| Table | Holds |
|---|---|
| `talks`, `presenters` | the talk title, and who presents and wears the glasses (the phone owns these, T10) |
| `invites` | single-use, expiring pairing tokens (T2) |
| `pairings` | one active talk per Telegram user (`from.id`, never the username); the name shown on the lens |
| `sessions` | live / ended, mirrored from the glasses app (T4) |
| `notes` | one per Telegram message (`tg-<chat_id>-<message_id>`): current revision, text, state, status card message |
| `note_revisions` | every text a note has had; the newest wins |
| `delivery_events` | append-only log of every state change and who reported it (for the phone and the review) |
| `processed_updates` | Telegram `update_id`s already handled |
| `kv` | poll offset, owning bot ID, profile hash |

Note states ([`src/states.ts`](src/states.ts)):
- **On the way:** `received` → `delivered` → `shown`. A note that can't be delivered right now is
  `pending`.
- **On the lens:** `shown` ↔ `hidden`. Hidden means the wearer tapped it away. It is **not** "used".
- **Final:** `spoken` (Adhvik), `withdrawn` (the sender), `expired` (never shown) and `rejected`
  (refused on arrival).

The rules:
- A repeated report, a report about an older revision, or a move the state machine doesn't allow
  changes nothing.
- A correction starts the new revision at `received` again. Final notes can't be revised.
- The tests kill a writer process with SIGKILL mid-session and check that every note and its state
  survive.

## Checked for real
On Nov 26, with the dev bot **@speaking_cues_dev_bot**:
- **T0:** `/start` got a reply, and a restart re-handled nothing
  ([`evidence/t0/`](../evidence/t0/README.md)).
- **T2:** a real invite → card → Join paired the account with "Pitch · Speaking cues"
  ([`evidence/t2/`](../evidence/t2/README.md)). Everything else is
tested against the fake Bot API ([`tools/fake-telegram.ts`](tools/fake-telegram.ts)), which T11 grows
into the scripted fake.
