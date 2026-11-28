# S5: the real review on the phone: PASS (API checks)

Even's simulator, set up like a real phone, running the glasses app → speech-service (openai (gpt-5.5 prep, gpt-5.4-mini live); deepgram). After End, the app forwarded the speech service's `session_review` to notes-service; the phone's Review screen reads it from there. The mic was cut for 3 s mid-sentence (+22344–25346 ms).

| | Check | Expect | Got |
|---|---|---|---|
| ✓ | The review reaches the phone service | stored for this session by notes-service (forwarded by the app), not simulated | stored; simulated: false; 8 transcript lines |
| ✓ | Moment links | every item’s utterance_ids are lines of the transcript | 12 items, 13 moments; all link |
| ✓ | Source links | every cited source is one of the talk’s sources (notes-service IDs) | 12 citations; all known |
| ✓ | The mic drop | a gap near 22.3–25.3 s, shown as missing audio | 22.3–25.3 s (frames_stopped) |
| ✓ | Who spoke | the simulator can’t tell voices apart, so lines are “uncertain” (the phone says “Not sure who”) | uncertain |
| ✓ | The judge’s question | listed as answered, with the moment | "Is anyone paying?" answered at 00:19. |

## Timeline (ms from session_start)
| t (ms) | what |
|---|---|
| 238 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 2500 | spoken: “Speakers lose their place when a question changes the order of the talk.” |
| 6996 | transcript (final): “Speakers lose their place when a quest changes the order of the talk.” |
| 6997 | cue_show c-1 · next · NEXT · SLIDE 2 · “How it works” |
| 7470 | pause_start pz-1 |
| 7473 | lens: cue “How it works” · teammate “ ” · status “Listening” |
| 8241 | spoken: “Here is how it works. The glasses listen during the talk.” |
| 12200 | transcript (final): “Here is how it works. The glasses listen during the talk.” |
| 12201 | cue_show c-2 · recover · DECK · SLIDE 2 · “How it works · 1 second” |
| 12201 | cue_clear c-1 · spoken |
| 12204 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 12476 | spoken (Daniel, the judge): “Is anyone paying?” |
| 12653 | pause_start pz-2 |
| 12655 | lens: cue “How it works · 1 second” · teammate “ ” · status “Listening” |
| 14446 | transcript (final): “Is anyone paying?” |
| 14893 | pause_start pz-3 |
| 14893 | cue_show c-3 · answer · ANSWER · SLIDE 3 · “First customer · $30/month · 48 hours” |
| 14893 | cue_clear c-2 · superseded |
| 14896 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 14897 | lens: cue “First customer · $30/month · 48 hours” · teammate “ ” · status “Listening” |
| 16082 | spoken: “Yes. Our first customer pays thirty dollars a month.” |
| 20653 | pause_start pz-4 |
| 20653 | cue_show c-4 · next · NEXT · SLIDE 2 · “How it works · teammate notes” |
| 20653 | cue_clear c-3 · spoken |
| 20655 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 20655 | lens: cue “How it works · teammate notes” · teammate “ ” · status “Listening” |
| 20695 | transcript (final): “Yes. Our first customer pays $30 a month.” |
| 21942 | spoken: “The glasses show a short reminder after one second of silence.” |
| 23801 | lens: cue “How it works · teammate notes” · teammate “ ” · status “Mic disconnected” |
| 23857 | transcript (final): “The” |
| 25392 | lens: cue “How it works · teammate notes” · teammate “ ” · status “Listening” |
| 26366 | transcript (final): “Thighlands.” |
| 26797 | pause_start pz-5 |
| 26797 | cue_show c-5 · next · BACK TO · SLIDE 2 · “How it works · teammate notes” |
| 26797 | cue_clear c-4 · superseded |
| 26799 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 27518 | spoken: “And a teammate can add a note from Telegram.” |
| 27888 | lens: cue “How it works · teammate notes” · teammate “ ” · status “Listening” |
| 30630 | transcript (final): “And a teammate can add a note from telegram.” |
| 30630 | cue_show c-6 · next · NEXT · SLIDE 5 · “Clinic introductions” |
| 30630 | cue_clear c-5 · spoken |
| 30632 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 31150 | pause_start pz-6 |
| 31152 | lens: cue “Clinic introductions” · teammate “ ” · status “Listening” |
| 31860 | spoken: “Our ask is two introductions to clinic networks.” |
| 35513 | transcript (final): “Our ask is two introductions to clinic networks.” |
| 35514 | cue_show c-7 · next · NEXT · PARA 2 · “Clinic pilot” |
| 35514 | cue_clear c-6 · spoken |
| 35516 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 35959 | pause_start pz-7 |
| 35960 | lens: cue “Clinic pilot” · teammate “ ” · status “Listening” |
| 39360 | lens: cue “ ” · teammate “ ” · status “Listening” |
| 39362 | lens: cue “ ” · teammate “ ” · status “Ended · review on phone” |

Files: `review-as-stored.json` (what the phone reads), `messages.jsonl`, `transcript.txt`, `frames/`.

## On the phone (Nov 28)
Opened in the phone's Review screen (P8), from notes-service, the same way the phone reads it:
- **`phone-review-top.jpg`:** strengths with time links and slide links, pacing per section, and the
  question answered.
  - There's no SIMULATED banner: it's the real review.
  - A time link (00:19) highlights the transcript line it came from ("Yes. Our first customer pays $30
    a month.").
- **`phone-transcript-gap.jpg`:**
  - every line says "Not sure who" (the simulator gives no speaker role)
  - the mic drop shows as "Audio missing · 00:22–00:25: nothing was heard (frames stopped). Not filled
    in from your script."
- **`phone-source-link.jpg`:** a slide link opens the deck at slide 3.
  - **Fixed here:** the source screen scrolled to the slide but didn't mark it, so with a short deck
    the link seemed to do nothing. The linked slide or paragraph is now outlined.

The transcript is Deepgram's: around the 3 s drop it kept a fragment ("The", then "Thighlands."),
which is what it heard.
