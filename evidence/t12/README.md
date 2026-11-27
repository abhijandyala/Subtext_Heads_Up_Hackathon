# T12: real Telegram rehearsal and latency (2026-11-27 03:34 UTC)

Real Telegram: the dev bot **@speaking_cues_dev_bot**, long polling from this laptop. One real teammate account (“Abhi”,
client: Telegram Web) sent the notes. The presenter side is the real glasses app in Even’s simulator; the gateway is
the fake one (no AI cue). The talk alternated 8 s of speech and 6 s of pause, so a note
arriving during speech waits for the next pause (by design). `npm run rehearsal` in `glasses-app/`.

**21 notes received, 20 shown on the lens.** Wanted 20. Abhi typed notes 1–5 (plus four more sent within the same
minute, which the bot refused with its 5-a-minute reply, so they are not notes). Claude sent notes 6–21 from Abhi’s
account in Telegram Web, at Abhi’s request, about 16 s apart. Every note is a real Telegram message through Telegram’s
servers.

## Latency
| Stage | Median | Slowest | Notes measured |
|---|---|---|---|
| Telegram `date` → service has it | 303 ms | 732 ms | 21 |
| service → app `delivered` | 2 ms | 7 ms | 21 |
| waiting for a pause (speech, not latency) | 0 ms | 7754 ms | 21 |
| pause or delivery → app reports `shown` (lens written) | 3 ms | 9 ms | 20 |
| `shown` → card says “Shown” | 1552 ms | 1703 ms | 20 |
| Telegram `date` → on the lens (end to end) | 709 ms | 8494 ms | 20 |
| Telegram `date` → card says “Shown” (end to end) | 2269 ms | 8832 ms | 20 |
| **Telegram `date` → on the lens, notes sent during a pause** (no waiting: the delay itself) | **159 ms** | **719 ms** | 11 |

How each stage is measured (one laptop clock, except Telegram’s):
- **Telegram `date` → service:** the message’s own `date` from Telegram is in **whole seconds**, so this stage reads up
  to 1 s high. It includes Telegram’s servers, the long poll and this laptop’s network.
- **Service → app `delivered`:** the relay to the glasses app and its acknowledgement (both on this laptop).
- **Waiting for a pause** is the presenter speaking, not delay: notes only show at pauses.
- **Pause or delivery → `shown`:** from the later of the pause start and delivery, to the app reporting the note
  shown. The app reports right after it writes the lens.
- **`shown` → card “Shown”:** the bot edits the teammate’s status card (coalesced to one edit a second per card).
- **Clock note:** three notes read slightly negative (−76, −57, −33 ms) on the first stage. Telegram’s `date` is cut to the
  second, so a true value can’t be negative: this laptop’s clock is about 0.1 s behind Telegram’s. Read that stage as
  ±1 s, and the end-to-end rows the same way. The other stages use one clock.

## Each note
| # | Note | Chars | Arrived during | Tg → service | → app | wait for pause | → lens | → card | Tg → lens | Final | |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | tg-9275201490-7 | 6 | speech | 678 ms | 6 ms | 3545 ms | — | — | — | expired |  |
| 2 | [tg-9275201490-9](01-tg-9275201490-9.png) | 6 | speech | 697 ms | 2 ms | 1530 ms | 9 ms | 1116 ms | 2238 ms | shown |  |
| 3 | [tg-9275201490-11](02-tg-9275201490-11.png) | 6 | pause | 154 ms | 2 ms | 0 ms | 2 ms | 1570 ms | 158 ms | shown |  |
| 4 | [tg-9275201490-13](03-tg-9275201490-13.png) | 6 | pause | 306 ms | 4 ms | 0 ms | 3 ms | 1554 ms | 313 ms | shown |  |
| 5 | [tg-9275201490-15](04-tg-9275201490-15.png) | 6 | pause | 152 ms | 6 ms | 0 ms | 1 ms | 1559 ms | 159 ms | shown |  |
| 6 | [tg-9275201490-22](05-tg-9275201490-22.png) | 7 | pause | 716 ms | 2 ms | 0 ms | 1 ms | 1561 ms | 719 ms | shown |  |
| 7 | [tg-9275201490-24](06-tg-9275201490-24.png) | 7 | speech | 227 ms | 5 ms | 1314 ms | 4 ms | 1332 ms | 1550 ms | shown |  |
| 8 | [tg-9275201490-26](07-tg-9275201490-26.png) | 7 | speech | 405 ms | 1 ms | 1272 ms | 8 ms | 393 ms | 1686 ms | shown |  |
| 9 | [tg-9275201490-28](08-tg-9275201490-28.png) | 7 | pause | 1 ms | 1 ms | 0 ms | 1 ms | 1603 ms | 3 ms | shown |  |
| 10 | [tg-9275201490-30](09-tg-9275201490-30.png) | 7 | pause | 6 ms | 3 ms | 0 ms | 1 ms | 1599 ms | 10 ms | shown |  |
| 11 | [tg-9275201490-32](10-tg-9275201490-32.png) | 7 | pause | 130 ms | 1 ms | 0 ms | 1 ms | 1703 ms | 132 ms | shown |  |
| 12 | [tg-9275201490-34](11-tg-9275201490-34.png) | 7 | pause | 303 ms | 2 ms | 0 ms | 1 ms | 1583 ms | 306 ms | shown |  |
| 13 | [tg-9275201490-36](12-tg-9275201490-36.png) | 7 | pause | 691 ms | 7 ms | 0 ms | 1 ms | 1581 ms | 699 ms | shown |  |
| 14 | [tg-9275201490-38](13-tg-9275201490-38.png) | 7 | speech | 732 ms | 2 ms | 7754 ms | 6 ms | 338 ms | 8494 ms | shown |  |
| 15 | [tg-9275201490-40](14-tg-9275201490-40.png) | 7 | pause | -76 ms | 2 ms | 0 ms | 1 ms | 1549 ms | -73 ms | shown |  |
| 16 | [tg-9275201490-42](15-tg-9275201490-42.png) | 7 | speech | -33 ms | 6 ms | 6944 ms | 4 ms | 307 ms | 6921 ms | shown |  |
| 17 | [tg-9275201490-44](16-tg-9275201490-44.png) | 7 | speech | 364 ms | 3 ms | 4603 ms | 7 ms | 339 ms | 4977 ms | shown |  |
| 18 | [tg-9275201490-46](17-tg-9275201490-46.png) | 7 | speech | 576 ms | 6 ms | 2457 ms | 5 ms | 361 ms | 3044 ms | shown |  |
| 19 | [tg-9275201490-48](18-tg-9275201490-48.png) | 7 | speech | -57 ms | 2 ms | 3313 ms | 6 ms | 302 ms | 3264 ms | shown |  |
| 20 | [tg-9275201490-50](19-tg-9275201490-50.png) | 7 | speech | 3 ms | 1 ms | 1398 ms | 4 ms | 1260 ms | 1406 ms | shown |  |
| 21 | [tg-9275201490-52](20-tg-9275201490-52.png) | 7 | pause | 678 ms | 2 ms | 0 ms | 1 ms | 1577 ms | 681 ms | shown |  |

## What this run showed
- **When a note arrives during a pause, it is on the lens in 159 ms (median) and 719 ms at the slowest**, measured from
  Telegram’s own timestamp. Almost all of that is Telegram and the long poll. Our relay and lens write take under
  10 ms.
- **A note sent while the presenter speaks waits for the next pause**, which is the design. Here that took up to 7.8 s,
  because the scripted talk paused every 14 s.
- **The status card says “Shown” about 1.5 s after the lens.** The card was edited for “delivered” moments earlier, and
  edits to one card are spaced a second apart so they stay under Telegram’s per-chat limit. For a note that waited for a
  pause, the gap is about 0.3 s.
- **One note was never shown (note 1).** It arrived during speech, and note 2 followed 2 s later. The newest note takes
  the lens line, and an older one waits for a free moment. With a new note every ~15 s and nobody tapping the line
  away, note 1 never got one, so it expired after 5 minutes. Meanwhile its card said “It shows at the next pause”.
  That is a real gap for a busy teammate: the card promised a pause that never came.
  **Fixed after this run:** a note nobody has seen now beats one already read in an earlier pause, and the card says
  “waiting for a pause” instead of promising the next one. That is checked in the simulator (`npm run notes-e2e`,
  “Two notes during speech”) and by a unit test, but it has **not** been re-measured on real Telegram.
- **No duplicates and no errors:** every note got one card, and the service log has no failures.

## Network blip
**Not tried.** Abhi couldn’t turn the laptop’s Wi-Fi off for this run. The service saw no outage. Outage handling (cards
catching up, health showing offline, nothing sent twice) is covered by the automated tests (T8, T11), not measured
here.

Each note links to a screenshot of the lens taken when the app reported it shown. Note text is not in this report or the log.
