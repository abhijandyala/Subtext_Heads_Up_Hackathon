# G16 session lifecycle in the simulator (2026-11-26T20:22:36.089Z)

- Started s-mwy00zmr-apmm
- Before reload: lens {"label":"DECK · SLIDE 4","cue":"First customer · 48 hours","mate":null,"status":"Listening","focus":"cue"}
- Forcing a reload of the app page mid-session (dev reload)
- After reload: lens {"label":null,"cue":null,"mate":null,"status":"Listening","focus":null}
- Gaps reported so far: []
- No audio time was lost across the reload (within frame jitter), so no gap message; the restart is marked by the resumed session_start and a new segment
- Foreground exit, then enter (dev sim_fg_exit / sim_fg_enter: the automation API cannot send these)
- After End ×2: lens {"label":null,"cue":null,"mate":null,"status":"Ended · review on phone","focus":null}
- Audio: frames=116 audio=11.6s timeline=11.8s lead-in=204ms gaps=0ms segments=3 issues=0 seq-skipped=50; issues 0; length check {"sessionMs":11717,"wavMs":11804,"diffMs":-87}
- All gaps: []
- Messages from the app: session_start, session_start, session_end

| Check | |
|---|---|
| the reloaded app resumed the same session_id (app_restart) | PASS |
| the restart is explicit, not a fake continuation (resumed: app_restart + new audio segment, lost time reported) | PASS |
| no cue from before the reload is shown | PASS |
| no new session was created by the reload | PASS |
| exactly one session_end | PASS |
| ended once and shows the ended status | PASS |
| still one session for the whole run | PASS |
| no audio continuity issues (seq/offset) | PASS |

Screenshots: `1-before-reload.png`, `2-after-reload.png`, `3-after-foreground.png`, `4-ended.png`.
