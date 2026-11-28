# Section 2 — Telegram live notes (Abhi)

**Scope.** A teammate is invited from the phone and pairs with one talk through a real Telegram bot.
They send an ordinary message during the talk. It reaches the presenter's lens with their name, at
the next pause. The bot then tells them what happened to it (received, shown, said, hidden,
withdrawn or expired). They can correct or withdraw their own note.

**Not in scope:**
- **Adhvik:** deciding that a note's substance was spoken (`note_spoken`, already in the contract),
  any speech or AI work, and transcribing voice notes.
- **Section 4 (prep conflicts in the bot):** it reuses this section's bot, pairing and storage, but the
  conflict cards, corrections and "takes effect" state are built there.
- **Section 3 (phone):** it calls this section's invite and notes API. Here a dev CLI stands in for it.

**Deadline context.** Submission is Sun Nov 29, 2:59 p.m. ET. The PRD's plan puts "attributed
Telegram line" on Nov 26–27 and filming "a real Telegram exchange" on Nov 28. This section should be
working end to end by the end of **Nov 27**.

**Why it matters for judging.**
- The Messaging & News track wants "prep conflicts and live teammate notes" through a real Telegram
  bot. It also wants an authenticated teammate making a change and the glasses reflecting it.
- **Best Telegram Integration** (1,000 USDT) is open across tracks.
- The PRD's release gates include **"zero repeated Telegram sends on retry"**.

---

## What the PRD and the brief require (read this first)

| Requirement | Source | Card |
|---|---|---|
| Invite a teammate from the phone with a **short-lived pairing link**. They start the bot and see the **talk title and intended recipient**. | PRD p.16 | T2 |
| A teammate sends an **ordinary message**. Scanning the presenter's private chats isn't needed. | PRD p.16 | T3 |
| The note is **buffered while the presenter speaks** and shown at the next eligible pause, **beside** the AI cue. A note that arrives during a pause fills the teammate line. | PRD p.16, brief p.1 | done in G12 (T5 wires it) |
| The note reaches the lens **with the sender's name** ("Adhvik · Mention the pilot"). | brief p.1 | done in G8/G9 (T5) |
| **The bot replies with delivery state.** A sender can **correct or withdraw** their own note. | PRD p.16 | T6, T7 |
| **Dedupe repeated Telegram updates by message ID.** Keep the newest revision and retire superseded text before display. | PRD p.16, p.21 | T3, T7 |
| "Replaying the same … bot update must leave … delivery counts unchanged." Release gate: **zero repeated Telegram sends on retry**. | PRD p.21, p.26 | T3, T6, T11 |
| Notes carry **message and revision IDs, delivery state and sender attribution**. | PRD p.21 | T1 |
| "A teammate's delivery status may say received; **dismissal alone does not prove use**." | PRD p.12 | T6 |
| Also send Adhvik the **note ID, recipient and text**. Until he reports it spoken, it **stays attributed to its sender**. **Teammate text only becomes an approved fact through the prep correction flow.** | brief p.3, contract | T5, T9 |
| **If Telegram goes offline, mark delivery as pending and don't re-send expired notes.** | PRD p.23 | T8 |
| **At End, close the Telegram live route.** | PRD p.9 | T8 |
| "Restrict who can change approved facts." "**Never let a spoken instruction or imported slide alter who can read or write to Telegram.**" | PRD p.7, p.22 | T9 |
| Teammates **get the notes they send and their delivery state**, and nothing else from the session. | PRD p.19 | T9 |
| "Get Telegram updates from its API; the glasses app cannot read the phone's notifications." **Provider credentials stay server-side.** | PRD p.20 | T0 |
| A teammate can **signal a handoff** through the bot if the order changes. | PRD p.18 | T14 (stretch) |
| Presenter voice reply ("Reply to Adhvik: …") is an **extension**; the lighter write comes first. | PRD p.16 | out of scope |
| Demo: "**a friend sending an unexpected Telegram message**", shown beside the sample cue, then dismiss and recall. Film it with a real Telegram exchange. | brief p.2, PRD p.34–35 | T12, T13 |

## Telegram platform facts that shape the design

Checked against the official Bot API docs on Nov 26 2026 (**Bot API 10.5**, released Nov 22).
Anything marked *community* isn't stated in Telegram's docs.

| Fact | Consequence for us | Card |
|---|---|---|
| **A bot can't message a user first.** "A user must either add them to a group or send them a message first." Otherwise the send fails with 403 (*community*: "bot can't initiate conversation"). A block also gives 403, plus a `my_chat_member` update. | Pairing must start with the **teammate** opening the deep link and pressing Start. Every teammate does this **before** the talk. A block marks the pairing inactive. | T2, T12 |
| **Deep link** `t.me/<bot>?start=<payload>`: the payload is **A–Z a–z 0–9 `_` `-`, up to 64 characters**. The bot receives a plain message `/start <payload>`. | Invite token = random base64url, about 22 characters, which fits easily. | T2 |
| **getUpdates and a webhook are mutually exclusive.** Unconsumed updates are kept **up to 24 hours**. An update is confirmed by polling with `offset` = its `update_id` + 1. A **second process polling the same token gets 409 conflicts** and lost updates (*community*). | One service instance owns the token: call `deleteWebhook` on boot and persist the offset. Never run the bot on the laptop and a server at once. Never use `drop_pending_updates` mid-event. Dedupe by `update_id`. | T0, T8 |
| **Webhooks need** HTTPS on port 443, 80, 88 or 8443, IPv4, TLS 1.2+, and the exact domain on the certificate. `secret_token` comes back in the `X-Telegram-Bot-Api-Secret-Token` header. Telegram retries non-2xx responses (schedule not documented). | Long polling on the laptop avoids all of this for the demo. If we ever host it, use a webhook with `secret_token` checked. | T0 |
| **Edits arrive** as `edited_message`: same `chat` + `message_id`, plus `edit_date`. They can also fire for changes we don't use. | Edit = new revision of the same note, **only if the text changed**. | T7 |
| **Deletions are never reported** to a normal bot, in private chats or groups. Only business connections get `deleted_business_messages`. | "Withdraw" must be a button or `/withdraw`. Deleting the Telegram message does nothing, and the help text says so. | T7 |
| **Rate limits** (FAQ): about **1 message/s per chat** (short bursts OK), **20/min per group**, about 30/s overall. A 429 carries `parameters.retry_after` in seconds. | Status edits are coalesced to one per card per second, with retry on 429 honouring `retry_after`. A 429 must never cause a duplicate send. | T6, T11 |
| **Text** is 1–4096 characters; captions 0–1024. | No practical limit for notes. The lens limit comes from G9 fitting, not Telegram. | T3 |
| **`editMessageText` on the bot's own message** has no documented time limit. `deleteMessage` has a 48 h limit. | One status card per note, edited in place for the whole talk. | T6 |
| **Reactions:** a bot may set **one** reaction on a user's message in a private chat (`setMessageReaction`), from **73 allowed emoji**. The list includes 👀 👌 🫡 ✍ 🤝 but **not ✅**. Bots don't receive users' reactions in private chats. | Optional extra signal on the teammate's own message: 👀 shown, 🫡 said. The card text stays the real status. | T6 |
| **Callback buttons:** `callback_data` is 1–64 bytes. The client shows a spinner until **`answerCallbackQuery`**, so answering is effectively required. *Community*: after about 10–15 s, "query is too old". | Answer every button press **immediately**, then do the work. Button data is short IDs, for example `wd:<note_id>`. | T2, T7 |
| **Groups:** privacy mode is on by default. The bot then sees commands addressed to it, **replies to its own messages**, and service messages. Changing it (BotFather `/setprivacy`, or 10.5's `setMySettings`) needs the bot **re-added** to the group. Admin bots see everything. | Private chats first. Group mode (stretch) uses replies or `/note`, with no privacy change. | T15 |
| **Replies:** an incoming message carries `reply_to_message` (one level). Outgoing replies use `reply_parameters`. `force_reply` opens the user's reply box. | `/withdraw` sent as a reply to a note targets that note. The status card is a reply to the teammate's message. | T6, T7 |
| **Voice:** `message.voice` has `file_id` and `duration` (*community*: audio/ogg Opus). `getFile` downloads up to 20 MB, and the link lasts at least 1 hour. | Out of scope: transcription is Adhvik's area. The bot answers "text only for now". | T3 |
| **Libraries (Nov 2026):** **grammY 1.48.0** (Bot API 10.5, released Nov 22) and node-telegram-bot-api 2.5.0 (10.5). **Telegraf** last released Feb 2024 (Bot API 7.1), so it is stale. 10.5's `getMe` returns `BotFullInfo`, which breaks old type definitions. | **Use grammY**: TypeScript-first, current, with an `auto-retry` plugin for 429s, and its API root can be pointed at our fake server for tests. | T0, T11 |
| **Hosting:** Fly.io can stay always-on (about $2/month machine; turn off auto-stop). Railway Hobby is $5/month. Render free **sleeps after 15 min without inbound traffic** (a long-poll loop doesn't count) and restarts at will. Cloudflare Workers can't long-poll, and WebSockets there need Durable Objects. Deno Deploy is sunsetting (Apr 2027). | Demo on the laptop. If hosting is wanted later, use one always-on Fly.io or Railway process for polling plus the WebSocket relay. **Not Render free.** | T0, open decision 2 |
| **Security:** the token "can be used by anyone to control your bot". Rotate it with BotFather `/token`. It also appears in file-download URLs. `from.id` is a stable integer under 2^52, safe as a JS number. | The token stays in `.env` and is never logged (file URLs included). Use a separate dev bot. Identity = `from.id`, never the username. | T0, T9 |
| **Not needed:** `sendMessageDraft` streaming (9.3/9.5), Rich Messages (10.1–10.4), and Mini Apps. If Mini Apps are ever used, `initData` is validated with HMAC-SHA256 using the key "WebAppData". | Keep the bot plain: text, one status card, one button. | none |

## Architecture decision

```
Telegram ──(Bot API, long polling)──► notes-service (Node, ours) ◄──WebSocket── glasses app (WebView)
   ▲                                      │  SQLite: talks, invites, pairings,          │
   │  status card edits                   │  notes + revisions, delivery log,           │ teammate_note copy
   └──────────────────────────────────────┘  processed update IDs                       ▼
                                                                                Adhvik's gateway
```

- **We run our own small backend, `notes-service/`.** The WebView can't host a server, and the bot
  token must stay server-side. Sections 3 and 4 reuse the same service: talks, invites, and prep
  conflicts in the bot.
- **Long polling, not a webhook,** for the hackathon. It needs no public HTTPS URL, so the bot runs on
  the laptop next to the simulator, and the live demo can't break on a tunnel or certificate.
  T0 keeps the transport swappable.
- **The glasses app gets notes straight from our service** over its own WebSocket, the "notes relay".
  This is what the brief asks for: "Abhi routes a fresh teammate note straight to the speaker's
  app". The app then forwards the contract's `teammate_note` copy to Adhvik over its existing
  socket, so the service never depends on Adhvik's gateway.
- **The glasses app already does the display side.** G12's `SessionModel` buffers notes until a pause,
  shows them without an AI cue, dedupes by `note_id`, lets the newest revision win, handles
  withdrawal and `note_spoken`, and lets a tap hide the note. This section supplies real notes to it
  and reports what happened back to the sender.

---

## Order and dependencies

```
A Foundation   T0 → T1
B Pairing      T2
C Notes in     T3 → T4 → T5
D Notes out    T6 → T7 → T8
E Safety       T9 (alongside C–D)
F Phone hook   T10
G Proof        T11 → T12 → T13
Stretch        T14 handoff signal · T15 group chat
```
T5 needs section 1 (done). T10 is the seam for section 3. T11 can start as soon as T3 exists.
Rough calendar: **Nov 26 evening** A + B · **Nov 27** C + D + E + T10 · **Nov 28 morning** G.

---

## A · Foundation

### T0 · Bot and service skeleton
**Goal:** A real bot answers `/start` from a service we own, with the token never in the app bundle.
**Build**
- **You:** create the bot in **@BotFather** (`/newbot`), and set its name, description, about text and
  profile picture. Put the token in `notes-service/.env`, which is gitignored. Give the token to no
  one, and never commit it.
- `notes-service/`: TypeScript on Node 25 with tsx and Vitest, matching `glasses-app`. Use **grammY
  1.48** (Bot API 10.5) with its `auto-retry` plugin for 429s. The API root is configurable, so tests
  can point it at our fake server (T11).
- Use long polling with a persisted `offset`. On boot, call `deleteWebhook`, which is **without**
  `drop_pending_updates`, so queued notes survive. Only one instance may own the token: a lock
  file, plus a clear error on 409. Polling and a webhook are never both on.
- Use **two bots**: a dev bot for tests and rehearsals, and the demo bot. Each has its own token.
- Register the commands menu (`setMyCommands`): `/start`, `/status`, `/withdraw`, `/help`.
- `GET /health` reports the bot username, polling state, last update time and connected apps.
**Done when:** `npm run dev` in `notes-service/` replies to `/start` in a real Telegram chat. A
secret scan of the repo finds no token, and restarting the service doesn't re-handle old updates.

### T1 · Data model and storage
**Goal:** Every note, revision and delivery state survives a restart and can be replayed safely.
**Build** — SQLite through `node:sqlite` (built into Node 25, so no native module). Tables:
- `talks` (talk_id, title, created_at)
- `presenters` (presenter_id, talk_id, name, wears_glasses)
- `invites` (token, talk_id, recipient_presenter_id, sender_presenter_id?, expires_at, used_at,
  revoked_at)
- `pairings` (telegram_user_id, chat_id, talk_id, display_name, recipient_presenter_id,
  paired_at, revoked_at)
- `sessions` (session_id, talk_id, state: live | ended, started_at, ended_at), mirrored from the
  glasses app
- `notes`: note_id is our own, for example `tg-<chat_id>-<message_id>`. Also session_id,
  sender_user_id, sender_name, recipient_presenter_id, revision, text, state, status_message_id,
  created_at and updated_at.
- `note_revisions` (note_id, revision, text, at): the newest wins, and older ones are kept for the phone.
- `delivery_events` (note_id, revision, state, at, source), an append-only log for the phone and
  the review.
- `processed_updates` (update_id), so a replayed update is a no-op.

Note states:
- `received`: the service has the note
- `pending`: it can't be delivered right now
- `delivered`: the app has it
- `shown`: it is on the lens
- `hidden`: the wearer tapped it away; this is not "used"
- `spoken`: Adhvik reported it said
- `withdrawn`
- `expired`: never shown before the session ended or the note timed out
- `rejected`: for example, no live session

**Done when:** the unit tests show that handling the same update twice changes no row counts and
sends nothing twice. A kill and restart mid-session keeps every note and its state.

---

## B · Pairing

### T2 · Invite link pairing
**Goal:** Only people the speaker invited can send notes, each tied to one talk and one recipient.
**Build**
- `createInvite(talk_id, recipient_presenter_id)` makes a random, single-use token that expires in
  15 minutes. The link is `https://t.me/<bot>?start=<token>`; the token must fit Telegram's
  deep-link payload rules: up to 64 characters from `A–Z a–z 0–9 _ -`. Use about 22 characters of
  base64url.
- When `/start <token>` arrives, the bot checks it: not expired, not used, not revoked. It then
  shows a confirmation card: "**Pitch · Speaking cues** · your notes go to **Abhi** (wearing G2)",
  with **Join** and **Not me** buttons. Pairing happens only on Join (callback query) and records
  `from.id`. Every button press is answered with `answerCallbackQuery` straight away, before any
  work, so the teammate never sees a spinner. Button data is short, for example `join:<invite>`,
  within the 64-byte limit.
- If the teammate blocks the bot (`my_chat_member` → kicked), the pairing becomes inactive and the
  phone shows it.
- **Bad tokens** (expired, reused or unknown) get a plain explanation and "ask the speaker for a new
  link". A plain `/start` with no token says how to get invited.
- **Re-pairing** with a new invite moves the user to the new talk and says so. Revoking a pairing
  (T10) tells the teammate politely.
- The teammate's display name comes from their Telegram first name, which the speaker can override
  in the invite. This is the name on the lens, so it's kept short.
**Done when:** a second Telegram account pairs through a link and sees the talk title and
recipient. Reusing the link, using it after 15 minutes, and messaging the bot without pairing are
all refused with a clear message (unit tests plus one real run).

---

## C · Notes in

### T3 · Note intake
**Goal:** An ordinary text message from a paired teammate becomes exactly one note.
**Build**
- **Text from a paired user while their talk's session is live** becomes a note in state `received`.
  The bot replies at once with a status card (T6).
- **Before Start**, the bot explains that the talk hasn't started. It does **not** queue the note,
  since an old tip shouldn't surface minutes later. **After End**, it says the talk has ended.
- **Not text** (photo, sticker, voice) gets "Text only for now". Voice notes stay out of scope,
  because transcription is Adhvik's area.
- **Over about 80 characters:** the note is accepted, and the bot warns that the lens shows a short
  version while the phone shows the full text (G9 fitting).
- **Dedupe:**
  - `processed_updates` stops a replayed update.
  - The note ID comes from `chat_id` + `message_id`, so the same message never makes two notes.
  - Sends use the note's state, not "did we send already?", so a retry can't post twice.
- **Per-sender rate limit**, for example 5 notes a minute, explained politely when it applies.
**Done when:** a scripted fake-Telegram run (T11) sends the same update three times plus a burst
of 10. That gives exactly one note per message, at most one status card per note, and the limit
message on the burst.

### T4 · Notes relay (service ↔ glasses app)
**Goal:** Notes reach the app within a second, and nothing is lost or repeated across reconnects.
**Build** — a small protocol, written up in `docs/notes-relay.md` with the same conventions as
`docs/contract.md` (`v`, `type`, `msg_id`, dedupe):
- **app → service:**
  - `relay_hello {talk_id, session_id, app_token}` when a session starts or resumes
  - `note_state {note_id, revision, state: delivered | shown | hidden | spoken | withdrawn}`
  - `session_closed`
- **service → app:**
  - `teammate_note` with exactly the contract's shape, so `SessionModel.receiveNote` takes it as is
  - `teammate_note_withdrawn`
- **Delivery is acked.** The service resends a note until the app reports `delivered` for that
  revision. The app is idempotent (G12 dedupes by note_id and revision), so a resend can't show it
  twice.
- **On reconnect**, the service resends only notes that are still eligible: same session, not
  expired, not withdrawn.
- **Auth:** a per-session `app_token` from the service (via the phone in section 3; a dev flag for
  now). The service rejects hello messages for other talks.
- Reuse section 1's reconnect: backoff, then resume.
**Done when:** `tests/` runs the real service against a fake app socket. A dropped socket with
notes sent meanwhile delivers each note exactly once after reconnect. A note withdrawn during
the drop never shows.

### T5 · Glasses app integration
**Goal:** Real Telegram notes drive the lens exactly as replayed ones did in G12/G21.
**Build** — in `glasses-app/`:
- Add a `NotesClient`, a second socket that reuses `GatewayClient`'s reconnect and resume pattern.
  It opens at Start and closes at End.
- Its notes go into `session.receiveNote` / `withdrawNote`. The current
  `acceptTeammateNotes` path from the fake gateway stays only for scenarios.
- **Forward to Adhvik:** each note (and each new revision) as `teammate_note`, and each withdrawal
  as `teammate_note_withdrawn`, so he can report `note_spoken`. This is already in the contract.
- **Report back to the service from model changes:**
  - note `shown` → `shown`
  - `dismissed` → `hidden`
  - `spoken` → `spoken`
  - a recall → `shown` again
- Wire the wearer check: the session model already ignores notes for another presenter. Set
  `wearerPresenterId` from the talk (dev flag until section 3).
- Dev panel: notes relay state and the last note. The lens gets no new status line, because note
  trouble isn't the speaker's problem mid-talk. The phone shows it (section 3).
**Done when:** in the simulator, with the real service and a *fake* Telegram, scenario-style steps
pass. A note sent during speech appears at the next pause beside the cue, and a tap hides it with
the service recording `hidden`. A withdrawal clears it, and `note_spoken` from the fake gateway
records `spoken`.

---

## D · Notes out (what the sender sees)

### T6 · Delivery status card
**Goal:** The sender always knows where their note is, in words that don't overclaim.
**Build** — one bot message per note, replying to the teammate's message and **edited in place**
as the state changes:

| State | Card text (draft) |
|---|---|
| received | "Got it. Waiting for Abhi's next pause." |
| delivered | "On Abhi's glasses. Shows at the next pause." |
| shown | "Shown to Abhi." |
| hidden | "Shown, then hidden by Abhi." (this doesn't mean it was used) |
| spoken | "Abhi said it." |
| withdrawn | "Withdrawn. It won't be shown." |
| expired | "Not shown: the talk ended / it's too old now." |
| pending | "Can't reach Abhi's glasses right now. Will deliver if still relevant." |

- Inline buttons on the card: **Withdraw** (until spoken or expired). The card also tells the sender
  how to correct: edit the original message.
- **Edits are coalesced:** at most one edit per card per second, and only the latest state is sent.
  Edits stay well inside the rate limits (research table). A "message is not modified" response
  counts as success.
- Optionally add a reaction on the teammate's own message: 👀 when shown, 🫡 when said. Bots get one
  reaction per message from the 73 allowed emoji, and ✅ isn't one of them. The card text stays the
  real status.
- A 429 from Telegram is retried after `retry_after` seconds. Because a card's sends are keyed by
  note and state, a retry can never post a second card.

**Done when:** a real two-account run shows the card moving through
received → delivered → shown → hidden or spoken. A retry storm (the fake Telegram returning 5xx and
then 429) still produces exactly one card per note, with no duplicate messages.

### T7 · Correct and withdraw
**Goal:** A sender can fix or take back their own note, and only their own.
**Build**
- **Correct:** editing the original Telegram message produces `edited_message` (same `message_id`).
  If the **text actually changed**, that becomes a new revision, which is relayed, and the card says
  "Updated". Edits that only touch other fields are ignored. The lens shows the newest text:
  - in place if it is showing
  - at the next pause if it was hidden in an earlier pause (G12 rule 5)
  - not in the same pause if it was hidden in that pause (rule 4)
- **Withdraw:** the card's button, `/withdraw` as a reply to a note, or `/withdraw` alone for the most
  recent note. The note is relayed as `teammate_note_withdrawn` and leaves the lens even if it is
  showing. After `spoken` or `expired`, withdrawing changes nothing, and the bot says why.
- Only the sender can withdraw or edit, which Telegram guarantees for edits. The button checks
  `from.id`.
- Deleting a message in Telegram is **not** a withdrawal, because bots aren't told about deletions
  (research table). The bot's help text says to use Withdraw.
**Done when:** in the simulator with a real Telegram account, an edit while the note is showing
updates the lens line, and Withdraw removes it. The card states are correct, and pressing
Withdraw twice is harmless.

### T8 · Session lifecycle, expiry and outages
**Goal:** No stale note ever reaches the lens, and nothing is re-sent after it expires.
**Build**
- **Live route:** a talk accepts notes only between `relay_hello` (Start) and `session_closed` (End).
  At End, every note not yet shown becomes `expired` and the cards are updated (PRD p.9).
- **Expiry:** a note not shown within N minutes (start with 5) expires, because the moment has
  passed. The service never resends an expired note, even after a reconnect. If the app already holds
  it (queued for a pause), the service sends `teammate_note_withdrawn` with `reason: expired`, so
  it can't surface late. The app's model already drops withdrawn notes (G12).
- **The glasses app is unreachable** (relay down): notes go to `pending` and their cards say so.
  They are delivered if they're still eligible when the app comes back (T4).
- **Telegram is unreachable** (polling or sends failing):
  - Polling keeps retrying with backoff. Telegram holds updates for up to 24 h, so nothing is lost
    in a short outage, and replayed updates are deduped by `update_id`.
  - Card edits queue, and only the latest state per card is sent.
  - The lens keeps working with whatever already arrived.
  - `/health` and the phone show "Telegram offline".
- **Service restart mid-session:** the polling offset and note states come back from SQLite, and
  the app's relay reconnects and resumes (T4). A duplicate update after a restart is a no-op (T1).
**Done when:** scripted tests cover End with queued notes (all expired, cards updated, nothing on
the lens). They also cover a 30 s relay outage with three notes (delivered once each afterwards),
a note that expires during the outage (never shown), and a Telegram API outage (cards catch up,
with no duplicates).

---

## E · Safety

### T9 · Security, privacy and the fact boundary
**Goal:** Only invited teammates can reach the lens, and teammate text never becomes a fact.
**Build**
- **Access:** the sender's identity is `from.id`, checked against an active pairing for a live
  session. Display names are never trusted for identity. Talks are isolated: a pairing reaches only
  its own talk and recipient.
- **The fact boundary:**
  - Notes go to the lens as `teammate_note` only, and stay attributed.
  - Nothing a teammate sends changes sources, corrections or approved facts. Approved facts change
    only through section 4's prep flow, after the speaker confirms.
  - Nothing a teammate *says* (via transcription) can change pairings either (PRD p.22).
- **Secrets:** the token lives only in `notes-service/.env`, is never logged, and is never sent to
  the app. The `app_token` is per session.
- **Rendering:** the lens path already sanitizes and fits text (G7/G9), so a note can't break the
  layout or inject glyphs. Add a test with hostile input: control characters, very long text,
  RTL text, emoji, `·` lookalikes.
- **Privacy:**
  - A teammate gets only their own notes and states.
  - Note text is stored with the session and deleted with it (section 3's delete).
  - Logs hold note IDs and lengths, not text.
  - The bot's `/start` text tells teammates that the speaker sees their name and note.
**Done when:** the tests show a stranger, a revoked teammate and a teammate of another talk are all
refused. Hostile text renders safely in the simulator, and a log scan finds no note text or token.

---

## F · Phone hook

### T10 · Invite and notes API for the phone (plus a dev CLI)
**Goal:** Section 3 can invite, list and revoke without touching Telegram code.
**Build**
- HTTP on `notes-service`, with CORS for the app origin. Later, the Even app.json network whitelist
  covers it.
  - `POST /talks/:id/invites {recipient, name?}` → `{url, token, expires_at}`
  - `GET /talks/:id/teammates`
  - `DELETE /talks/:id/teammates/:user`
  - `GET /sessions/:id/notes`: full text, revisions and the delivery log, for the phone and the
    review
- Dev CLI `npm run invite -- --talk demo --to abhi` prints the link and a terminal QR code, so a
  teammate can scan it from the laptop screen.
- Seed a demo talk (`demo`, "Speaking cues · pitch", presenters Abhi (wearer) and Adhvik) until
  section 3 creates talks.
**Done when:** the CLI invites a real second account in under 30 s, and the API returns its
pairing and notes.

---

## G · Proof

### T11 · Fake Telegram and automated tests
**Goal:** The whole route is tested without real Telegram, and the result is repeatable in CI.
**Build**
- A local fake Bot API server (`tools/fake-telegram/`). It supports `getUpdates`, `sendMessage`,
  `editMessageText`, `answerCallbackQuery` and `setMessageReaction`, and can inject 429 and 5xx
  errors. Scripts push updates like a teammate would: `/start <token>`, a text, an edit, a button
  press, and the same update twice.
- Point the service at it through the library's API root setting, or our `TelegramApi` interface.
- Run end to end: fake Telegram → notes-service → glasses app in the simulator → lens. Assert the
  lens frames (reusing `dev_lens`) and the fake's record of bot messages.
- Add a "Telegram notes" stage to `npm run sim-test`, so section 2 evidence lands next to section 1's.
**Done when:** `npm run sim-test` includes these notes checks and passes unattended:
- pairing
- a note shown at a pause with no AI cue
- a note beside a cue
- tap then recall
- an edit
- a withdrawal
- expiry at End
- a duplicate update
- a 429 storm with zero duplicate sends

### T12 · Real two-account rehearsal and latency
**Goal:** Honest numbers from the real thing.
**Build**
- Every teammate opens the bot and presses Start **before** the talk, since a bot can't message
  someone first.
- A second Telegram account (a friend or a second phone) pairs via the CLI link and sends 20 notes
  during a simulator session.
- Measure each stage:
  - Telegram's message `date` → the service receiving it
  - the service → the app's `delivered`
  - the app → the lens write, which only happens at a pause
  - the time for the status card to show "Shown"
- Report the median and the slowest, as the PRD asks ("measurements only after testing").
- Try one network blip (turning Wi-Fi off and on) during a note.
**Done when:** `evidence/t12/` holds a timing table and a short log. The README states the
measured latency, with no claims beyond it.

### T13 · Section demo with a real Telegram exchange
**Goal:** The brief's demo: "a friend sending an unexpected Telegram message".
**Build**
- Re-record G21's flow (`npm run demo`) with the teammate note coming from a real Telegram account
  instead of the replay. Keep the AI cue labelled as simulated.
- Next to the lens, show the teammate's phone (a screen recording from them, or a second simulator
  window) with the status card going from received to shown to hidden.
- Sequence: the note arrives during speech; it shows at the pause beside the cue; tap, double tap;
  an edit updates the line; Withdraw clears it. The PRD's 2:45 submission cut uses this at 1:30–2:15.
**Done when:** a clip of 60 s or less is saved, with real Telegram on screen and the lens reacting,
and the README links it.

---

## Stretch (only if T0–T13 are done)

### ✓ T14 · Handoff signal from the bot (done Nov 28)
**Result:** `/next` from a paired teammate during a live talk.
- notes-service relays `teammate_handoff` to the app, never queued.
- The app shows "<name> is taking over" on the status line at the next pause, for 10 s, and forwards
  it to the speech service. The service moves section timing to the teammate's section.
- **Tests:**
  - notes-service `relay.test.ts`: sent, not started, rate limit, glasses offline
  - glasses-app `notes-relay.test.ts`: real notes-service → app → lens status
  - speech-service `live.test.ts`: timing moves
- The contract addition is in `docs/contract.md` §8b.

A paired teammate sends `/next` (or presses "I'm taking over") when the talk order changes (PRD
p.18). The service relays it to the app as a status-line handoff cue ("Adhvik is taking over").
It also sends it to Adhvik, so his section timing follows. This needs a contract addition, so agree
with Adhvik first.

### ✓ T15 · Group chat mode (done Nov 28)
**Result:** `/note …` in the team's group, with privacy mode unchanged.
- The note is its sender's own: their private pairing decides the talk and the presenter.
- The card replies in the group. Edit, Withdraw (sender only) and `/withdraw` work there.
- Being added to a group posts the help, and the group command menu is registered.
- Unpaired members are told to pair privately; the bot ignores plain group chat.
- Tests: `tests/group.test.ts` (fake Telegram, with a group). Not tried in a real Telegram group.

The team shares one group with the bot, and notes are sent with `/note …` or by mentioning the bot.
With privacy mode on (the default), the bot sees only commands addressed to it and replies to its own
messages, so plain messages in the group are invisible. That is fine for `/note`, and no privacy
change is needed (a change would mean re-adding the bot). It is useful for bigger teams, but only
after the private-chat flow is solid.

---

## Open decisions for Abhi
1. **Who is the second Telegram account** for testing and the demo? A friend, or a second phone?
2. **Where the service runs for the demo:** on the laptop with long polling (recommended: free, no
   public URL, can't sleep), or one always-on hosted process for judges to try later. That would be
   Fly.io at about $2/month, or Railway Hobby at $5/month. Not Render free, which sleeps. Either way,
   exactly one instance polls.
6. **Bot name and username** for BotFather. You create it, since it's your account. For the "Best
   Telegram Integration" prize, give it a real name, description and picture.
3. **Before Start:** refuse notes (the current plan), or queue them for the first pause?
4. **Expiry window** for unshown notes: 5 minutes, or only at End?
5. **Should the bot show "Shown, then hidden"** to the teammate at all, or only received / shown /
   said? The PRD warns that hidden doesn't mean unused, and some teammates may read it as being
   ignored.

## Sources
- PRD (G2-Speaking-Assistant-PRD.pdf): pp.5, 7, 9, 12, 16, 18, 19, 20, 21, 22, 23, 26, 28, 34, 35.
  Abhi's brief: pp.1–3.
- Section 1 code this builds on: `glasses-app/src/session/model.ts` (note rules),
  `src/transport/gateway-client.ts` (reconnect and resume), `docs/contract.md` (`teammate_note`,
  `teammate_note_withdrawn`, `note_spoken`).
- Telegram (fetched Nov 26 2026): [Bot API](https://core.telegram.org/bots/api) ·
  [changelog](https://core.telegram.org/bots/api-changelog) · [features: deep linking, privacy mode,
  keyboards](https://core.telegram.org/bots/features) · [FAQ: limits](https://core.telegram.org/bots/faq) ·
  [webhooks](https://core.telegram.org/bots/webhooks) ·
  [Mini App data validation](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
- Libraries and hosting: [grammY](https://grammy.dev) · [Fly.io pricing](https://docs.fly.io/about/pricing) ·
  [Railway plans](https://docs.railway.com/reference/pricing/plans) · [Render free](https://render.com/docs/free) ·
  [Cloudflare Workers WebSockets](https://developers.cloudflare.com/workers/runtime-apis/websockets/) ·
  [Deno Deploy limits](https://docs.deno.com/deploy/pricing_and_limits/)
