# Q5: speaker conflict cards on real Telegram: PASS

Nov 28, 2026, around 05:12–05:17 ET. Abhi's own Telegram account, through Telegram Web and the dev bot `@speaking_cues_dev_bot`. The stack came from `npm run demo:up -- --no-sim`, using the real speech service (OpenAI and Deepgram).

The test talk was `talk-q3`, "Q3 check · sample pitch". Its conflict is "paying customers this month", found by the real speech service:
- 13 customers in the sample deck, slide 3
- 30 customers in the sample script, para 6

## What happened

| # | Step | What we saw | Screenshot |
|---|---|---|---|
| 1 | Phone Team tab → speaker invite; `/start spk_…` in Telegram → **Link** | "Linked. You're the speaker of "Q3 check · sample pitch"". The conflict card arrives straight away. `GET /talks/talk-q3/speaker` shows `linked: true`, presenter `p-abhi-q3`. | [1](1-linked-and-card.jpg) |
| 2 | **Telegram → phone.** Tapped "Use 30 customers", then **Confirm** on the read-back. | The card says "✅ Using 30 customers (Sample script · para 6), decided in Telegram. In use · live prompts use it". The phone's record shows `via: telegram`, `option_index: 1`, `status: in_use`. | [2](2-decided-in-telegram.jpg) |
| 3 | In Telegram: **Change → Use 13 customers**. The read-back stayed open, not confirmed. | "Use 13 customers for "paying customers this month" in this talk? (from Sample pitch deck · slide 3)", with **Confirm** and **Back**. | [3](3-telegram-readback-open.jpg) |
| 4 | **Phone → Telegram.** The phone decided "Don't use", having seen version 1 (`POST /talks/talk-q3/corrections`). | Within about 3 s the Telegram card **replaced the open read-back** with the phone's decision. The stale Confirm was gone, so it couldn't be pressed. | [4](4-phone-decided-card-follows.jpg) |
| 5 | Bug found in step 4, fixed, stack restarted | The card had said "✅ Using not used… live prompts use it". It now says "✅ Not used in this talk, decided on your phone. In use · live prompts leave it out". The phone had the same bug: [6](6-phone-not-used-fixed.png). | [5](5-wording-fixed.jpg) |
| 6 | **Telegram → phone again**, on screen: Change → Use 30 → Confirm | Telegram shows "decided in Telegram". The phone's Conflicts screen shows "Using 30 customers (Sample script · para 6) · In use · Decided in Telegram 6 s ago". | [7](7-telegram-use-30-again.jpg), [8](8-phone-decided-in-telegram.png) |

The shared record afterwards (`GET /talks/talk-q3/prep`, `corrections`). One record, three versions, and only the latest is used:

```
v1 telegram use_option 30  replaced
v2 phone    exclude        replaced
v3 telegram use_option 30  in_use
```

## The stale-press refusal

On real Telegram, the card is edited the moment the phone decides, so the old Confirm disappears (step 4). A stale press could only happen in the short window before that edit lands, for example on a slow connection.

That case is still refused, with "This changed on your phone a moment ago". It's tested on the fake Telegram, where a press can be sent from an old card: `notes-service/tests/speaker.test.ts`, the "Q3 one record" test. We couldn't force that race through Telegram's own servers.

## Not shown here
- The phone screen is the glasses app in a desktop browser at phone size, not inside the Even app. The same screens are driven by taps in Even's simulator in `evidence/p9/`.
- The screenshots show Abhi's own Telegram chat with the dev bot.
