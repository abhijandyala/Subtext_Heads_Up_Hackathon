# Notes relay (section 2): notes-service ↔ glasses app

A WebSocket between our own **notes-service** (the Telegram bot) and the **glasses app**. It
carries real teammate notes to the lens, and reports back what the lens did with each one, so
the bot can tell the sender. It is separate from Adhvik's gateway: the service never depends on
his side, and the app forwards its own copy of each note to him (contract `teammate_note`).

```
Telegram ─► notes-service ──relay──► glasses app ──gateway──► Adhvik
                 ▲                      │  teammate_note copy, teammate_note_withdrawn
                 └── note_state ────────┘  (and note_spoken comes back from him)
```

- **URL:** `ws://<host>:8790/relay`, the same port as `GET /health`.
- **App URL parameters:**
  - `notes=` sets the relay address (localhost only).
  - `notes_token=` sets the token. `npm run app-url` in `notes-service/` prints a ready URL.
  - Without a token the relay is off, and scenarios still work.
- **Code:**
  - [`notes-service/src/relay.ts`](../notes-service/src/relay.ts)
  - [`glasses-app/src/transport/notes-client.ts`](../glasses-app/src/transport/notes-client.ts)
  - wiring in [`glasses-app/src/main.ts`](../glasses-app/src/main.ts)

## Conventions
These follow `docs/contract.md`:
- JSON text frames, each with `v: 0`, `type` and a sender-unique `msg_id`.
- The app does **not** dedupe notes by `msg_id`, because a resend uses a new one. It dedupes by
  `note_id` + `revision` in `SessionModel` (G12 rule 6).

## App → service
| type | fields | meaning |
|---|---|---|
| `relay_hello` | `talk_id`, `session_id`, `app_token`, `resumed?`: `reconnect` \| `app_restart` | Start (or resume) the talk's **live route**. Sent first on every socket. |
| `note_state` | `session_id`, `note_id`, `revision`, `state`: `delivered` \| `shown` \| `hidden` \| `spoken` | What happened to that revision. |
| `session_closed` | `session_id` | End. The service closes the live route. |

The `delivered` ack is sent for **every** `teammate_note` received, repeats included. The other
states come from model changes (`src/session/note-report.ts`):

| Model change | Reported as |
|---|---|
| note `shown` | `shown` |
| note `dismissed` (a tap) | `hidden`, which **never** means "used" |
| note `recalled` (a double tap) | `shown` |
| note `cleared` because of Adhvik's `note_spoken` | `spoken` |
| note `updated` (a correction) while showing | `shown` for the new revision |
| note `updated` while hidden in this pause | `hidden` for the new revision |

Reports made while the socket is down are queued in order and sent after the next `relay_ready`.

## Service → app
| type | fields | meaning |
|---|---|---|
| `relay_ready` | `session_id`, `talk_id` | Hello accepted. Queued reports may now be sent. |
| `teammate_note` | **exactly the contract's shape:** `session_id`, `note_id`, `revision`, `sender {name}`, `recipient_presenter_id`, `text`, `sent_wall` | A note or a new revision. `SessionModel.receiveNote` takes it as is. |
| `teammate_note_withdrawn` | `session_id`, `note_id`, `reason?: 'expired'` | Take it off the lens, or never show it. |
| `teammate_handoff` | **the contract's shape:** `session_id`, `name`, `presenter_id?`, `sent_wall` | T14: a paired teammate sent `/next`. The status line says "<name> is taking over" at the next pause, and the app forwards it to the speech service. It's sent only while the app is connected, and never queued (an old "taking over" would mislead). |
| `relay_error` | `reason` | Refused. The socket closes and the app does **not** reconnect. |

Close codes for refusals:

| Code | Reason |
|---|---|
| 4001 | bad token |
| 4002 | message before hello |
| 4003 | message for another session or talk |
| 4004 | unknown talk |
| 4010 | the session has already ended |
| 4400 | malformed message |
| 4000 | a newer socket for the same session replaced this one |

## Rules
1. **Acked delivery.** A note in `received` or `pending` is resent every 2 s until the app reports
   `delivered` for its current revision. A resend can't show a note twice: the model ignores a
   revision it already has.
2. **Reconnect and resume.**
   - The app reconnects with the gateway's backoff (250 ms doubling to 2 s) and says
     `relay_hello` again.
   - The service then sends every **non-final** note of the session once (`received`, `pending`,
     `delivered`, `shown` or `hidden`). An app that restarted has them again; for an app that never
     lost them, it's a no-op.
   - It also sends `teammate_note_withdrawn` for every withdrawn or expired note.
   - **A note withdrawn while the app was away is never sent as a note.**
3. **Pending.** A note that arrives while no app is connected, or that is unacked when the app
   drops, becomes `pending`. That's what T6's card will say. It is delivered on reconnect if
   it's still eligible.
4. **Only the session's own notes.** A `note_state` for an unknown note, or an older revision, is
   ignored. A report for another session closes the socket.
5. **A lost ack is implied.** `shown`, `hidden` or `spoken` for a note the service still has as
   `received` or `pending` first records `delivered`.
6. **Live route.**
   - `relay_hello` opens it, because the talk's session becomes `live`. The bot only turns
     messages into notes while a session is live: "hasn't started yet" before, "has ended" after.
   - `session_closed` ends the session. **Every note not yet shown becomes `expired`** (PRD p.9)
     and is never resent.
   - A `relay_hello` with a new `session_id` for the same talk ends a session the app never
     closed.
   - If the socket is down at End, the app keeps trying for up to 30 s to deliver `session_closed`.
   - **Expiry (T8):** a note not shown within 5 minutes of its newest text expires. If the app
     already holds it, it gets `teammate_note_withdrawn` with `reason: 'expired'`. It is never sent
     as a note again.
7. **Auth (T9).**
   - `app_token` is **per talk**. The phone gets it from `POST /talks/:id/app-token` (T10), and
     in dev `npm run app-url` makes one.
   - It is stored hashed, expires after 12 h, can be revoked, and opens only its own talk.
   - The token is checked before the talk is looked up, and is never logged.
   - `NOTES_APP_TOKEN` is an operator override for tests and the dev harness only.
   - The service listens on 127.0.0.1 unless `NOTES_HOST` says otherwise. A phone on the LAN needs
     `0.0.0.0` (T12).
8. **Note trouble never reaches the lens.** The relay state and the last note are on the phone
   dev panel only.

## Not decided here
- Status card wording, corrections and withdraw paths are bot-side: see `notes-service/README.md`
  (T6–T8).
- Tokens are per talk, not per session, because the app creates its session ID at Start, after
  the phone has handed over the token.

On real hardware, `app.json` must allow the network host of the notes service, as it must for the
gateway (see the glasses-app README).
