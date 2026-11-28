# P13: correcting a conflict by voice

**Real Deepgram (nova-3, pre-recorded, `mip_opt_out=true`), with three clips spoken by macOS's Samantha.
The conflict's options were "13 customers" and "30 customers":**

| Clip | Heard | Proposal | Time |
|---|---|---|---|
| "Use thirty." | "Use 30." | use option 2 (30 customers) | 1,266 ms |
| "Make it thirty one customers." | "Make it 31 customers." | your value: "31 customers" | 298 ms |
| "Don't use it." | "Don't use it." | don't use | 155 ms |

**Through the stack:**
- `POST /talks/talk-q3/conflicts/<id>/voice` on the dev bot's notes-service, with
  `glasses-app/public/fixtures/say-use-thirty.wav`, returned
  `{"heard":"Use 30.","proposal":{"resolution":"use_option","option_index":1},"version":0}`.
- On the phone (`phone-readback.jpg`), the same clip, given through the "pick a recording" fallback,
  was read back as: "You said “Use 30”. Use 30 customers for “paying customers this month” in this
  talk? From Sample script · para 6", with Confirm and Cancel.
- I pressed Cancel, and nothing was saved.
