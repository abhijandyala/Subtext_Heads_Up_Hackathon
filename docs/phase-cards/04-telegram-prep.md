# Section 4 — Prep conflicts in the Telegram bot (Abhi)

**Scope.** During prep, the bot shows the speaker the conflicts the assistant found ("Paying customers
this month: 13 on slide 3, 30 in the script"). The speaker settles each one with buttons or a typed
value, and sees when the correction takes effect. The phone and the bot share **one** record: a
decision in either place updates the other, and a choice made on an out-of-date screen is refused with
the latest one shown.

**Already built, and reused here:**
- **The bot (section 2):** pairing, cards edited in place, buttons, rate limits, the fake Telegram.
- **The conflict record and versioned decisions** (section 3 P1, P5): `POST /talks/:id/corrections`
  with a `version`, 409 + the latest, status Saved → Sent → In use.
- **The assistant's conflicts:** today the stand-in; after section 5 (S0), Adhvik's real service.

**Not in scope:** live teammate notes (section 2, done), and voice corrections (P13, stretch).

## What the PRD and the brief require

| Requirement | Source | Card |
|---|---|---|
| "During prep, your bot displays conflicts Adhvik finds and returns the speaker's correction. **Show when that correction takes effect.**" | brief p.1 | Q1, Q2, Q3 |
| "The phone and paired prep bot read the same conflict record. The speaker can correct it in either place. **Restrict who can change approved facts.** A live teammate tip stays attributed and separate from approved material." | PRD p.8 | Q0, Q3, Q4 |
| "Resolve 13 versus 30 on the phone while the bot still has the old prompt open. **A stale Telegram selection must prompt a refresh** and preserve the speaker's latest decision." | PRD p.8 | Q3 |
| "Before the talk, the bot can surface conflicting source facts and relay a correction to the phone." | PRD p.5 | Q1, Q3 |
| "Implement the lighter write first: prep conflict correction updates the shared record and the Telegram bot edits its card." | PRD p.16 | Q2, Q3 |
| 25% read and write: "Resolve a factual collision by voice or touch and **update a shared bot card**. Demonstrate that the confirmed decision **arrives at the actual service**." | PRD p.30 | Q5 |
| "Never let a spoken instruction or imported slide alter who can read or write to Telegram." | PRD p.22 | Q4 |

## Telegram facts that matter (from section 2's research, Bot API 10.5)
- **Callback data is 1–64 bytes.** Conflict IDs can be longer, so buttons carry a short numeric card
  handle.
- **Answer every button press at once** (the spinner).
- **`force_reply`** opens the user's reply box. Use it for "Other value".
- **About 1 edit per second per chat.** Card edits are coalesced, as section 2's status cards are.
- **A bot can't message someone first.** The speaker must open the bot from a link before any card can
  arrive (Q0).

## Design
```
assistant ── conflicts ──► notes-service ──► speaker's Telegram: one card per conflict
                              ▲   │                 │ buttons / reply
         phone (P5) ── decide ┘   └── correction ◄──┘   (same versioned record, same 409 rule)
                                     │
                                     └─► correction_confirmed ─► assistant ─► "In use"
```
- **A new module, `src/speaker-bot.ts`,** handles the speaker's link, the conflict cards and their
  buttons.
  - It is the only bot code that can write a correction, and only for a Telegram account linked as
    that talk's **speaker**.
  - Teammates' handlers never reach it. The T9 boundary test is extended to check this.
- **Speaker links** (`speaker_links`: telegram_user_id, talk_id, presenter_id, linked_at, revoked_at)
  are separate from teammate pairings. One account may be both.
- **Cards:**
  - `conflict_cards` (handle, talk_id, conflict_id, chat_id, message_id, shown_version)
  - The text is rebuilt from the record on every change, so the card is always the record.

---

**Status, Nov 28:**
- **Q0–Q4 are built and pass on the fake Telegram** (`notes-service/tests/speaker.test.ts`, 9 tests,
  plus the boundary test).
- The phone's Team tab has the speaker link.
- The test talk `talk-q3` on the dev bot got its 13 vs 30 conflict from the real speech service.
- **Real Telegram check: paused.** Telegram Web showed a new-login security notice on your account
  (Chrome on macOS, Naaldwijk, Netherlands), and that's yours to confirm first. The rest is Q5.

**Status, Nov 28 (early morning): Q5 done on real Telegram** (`evidence/q5/README.md`). The account was secured
first. Proved in both directions:
- Telegram → phone, on screen.
- Phone → Telegram: the card replaced an open read-back, so the stale Confirm was gone.
- One record, three versions.

Found and fixed: a "Don't use" decision read "Using not used… live prompts use it", in both the card and the phone.

### Q0 ★ · Link the speaker's Telegram
- The phone's Team tab (P6) gets **"Get conflicts in Telegram"**. It shows a single-use link
  (`/start s_<token>`, 15 minutes), the same way as teammate invites.
- **Opening it:** the bot explains what it will send (prep conflicts only, for this talk) and asks the
  speaker to confirm. The speaker is linked as the talk's wearer presenter.
- Unlinking works from the phone, or `/stop` in the chat.
- **Phone API:**
  - `POST /talks/:id/speaker-invite`
  - `GET /talks/:id/speaker`
  - `DELETE /talks/:id/speaker`

**Done when:** in the fake Telegram and in real Telegram, your account links as the speaker of the demo
talk, and the phone shows it.

### Q1 ★ · Conflict cards arrive
- When a stored `conflicts` result has an **unresolved** conflict the speaker hasn't been sent, the bot
  sends one card. Once per conflict, never twice: the dedupe rule from T3.
  - **Card text:** "Paying customers this month · 13 (slide 3: 'Traction. 13 paying customers…') ·
    30 (Script para 6: 'Today we have 30…')"
  - **Buttons:** **Use 13** · **Use 30** · **Other value** · **Don't use**
- **`/conflicts`** lists what's open, and re-sends a missing card.
- **When material changes** and a conflict disappears (the sources now agree), its card says so and
  loses its buttons.

**Done when:** after the sample deck and script are added on the phone, one card arrives in the
speaker's chat with both excerpts.

### Q2 ★ · Decide in Telegram, with a read-back
- **A button press** edits the card into a read-back: "Use **30** for paying customers this month in
  this talk? (from Script para 6)". The buttons become **Confirm** and **Back**.
- **Confirm** saves through the same correction path, with the version the card showed, `via:
  'telegram'`, and the linked presenter as author.
- **"Other value":** a `force_reply` asking "What's right for paying customers this month?". The reply
  goes through a read-back, then Confirm.
- **Don't use:** a read-back, then Confirm.

**Done when:** each of the four decisions is saved from Telegram and the phone shows it ("Decided in
Telegram").

### Q3 ★ · One record: sync, stale refusal, "takes effect"
- **A decision anywhere** (phone or bot) edits the bot's card to the decision. The card then shows its
  status as it moves: **Saved → Sent → In use**.
  - "In use" comes from `applied_corrections` (section 5 S1).
  - Edits are coalesced, at most one per second per card.
- **Stale:** the card was showing version N, and the phone decided meanwhile. Pressing a button gives a
  callback answer "This changed on your phone a moment ago". The card is edited to the latest decision,
  with **Change** to reopen the choices. Nothing is overwritten (PRD p.8).
- **The other direction:** a decision in Telegram refreshes the phone's Conflicts screen, which already
  auto-refreshes and shows "Decided in Telegram".

**Done when:** the PRD p.8 acceptance case passes in the fake Telegram (tests) and in real Telegram.
That is: resolve 13 vs 30 on the phone while the card is open → the Telegram tap is refused → the card
shows the phone's decision.

### Q4 ★ · Who may change facts
- **Only a linked speaker** can decide.
  - A teammate's account, or an unlinked one, pressing a forged `cf:` callback gets "Only the speaker
    can change facts" and nothing is saved.
  - Tests forge the callback.
- **A teammate's note never becomes a fact.** T9's boundary test is extended: `bot.ts`, `relay.ts`,
  `pairing.ts` and `cards.ts` still can't reach the correction path, and only `speaker-bot.ts` can.
- **Imported slides and spoken words can't change links.** Links are made only from the phone's
  owner-authorized invite.
- **Logs** keep IDs and lengths, never values or excerpts (the T9 rule).

**Done when:** the security tests cover a forged callback, a teammate trying to decide, and a revoked
link.

### Q5 ★ · Proof
- **Tests on the fake Telegram:**
  - link
  - card
  - each decision
  - stale refusal
  - sync with the phone
  - "In use"
  - the safety cases
- **Real Telegram with your account:** link, receive the card, decide, and see the phone update; decide
  on the phone, and see the card update. Screenshots go in `evidence/q5/`.
- **For the final video's opening beat (PRD p.34, 0:00–0:35):** show the disputed number on the phone,
  correct it once, and the bot's card follows. Or the reverse.

**Done when:** `evidence/q5/README.md` holds both directions, captured from real Telegram.

---

## Stretch
- **Group-chat mode** for prep (section 2 T15).
- **Voice correction with a read-back** (P13). Needs section 5's recognizer on the phone mic.

## Open decisions for Abhi
1. **Which Telegram account is the speaker for the demo?** Yours, recommended: the teammate in the demo
   can be Adhvik's account or a friend's.
2. **Should cards also go to presenters other than the wearer?** Recommended: no. Only the speaker who
   approves facts.

## Sources
- Abhi's brief p.1.
- PRD pp.5, 8, 16, 22, 30, 34.
- `docs/phase-cards/02-telegram-live-notes.md` (Telegram facts, T2, T6, T9).
- `docs/phase-cards/03-phone.md` (P1, P5).
