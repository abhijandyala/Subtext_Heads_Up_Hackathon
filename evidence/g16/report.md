# G16 session lifecycle in the simulator (2026-11-26T18:56:50.796Z)

- Started s-mwxwypie-xjjk
- Before reload: lens {"label":"DECK · SLIDE 4","cue":"First customer · 48 hours","mate":null,"status":"Listening","focus":"cue"}
- Forcing a reload of the app page mid-session (dev reload)
- After reload: lens {"label":null,"cue":null,"mate":null,"status":"Listening","focus":null}
- Gaps reported so far: [{"from_ms":5372,"to_ms":5456,"reason":"app_restarted"}]
- Foreground exit, then enter (dev sim_fg_exit / sim_fg_enter: the automation API cannot send these)
- After End ×2: lens {"label":null,"cue":null,"mate":null,"status":"Ended · review on phone","focus":null}
- Audio: frames=115 audio=11.5s timeline=11.8s lead-in=172ms gaps=84ms segments=3 issues=0 seq-skipped=50; issues 0; length check {"sessionMs":11719,"wavMs":11756,"diffMs":-37}
- All gaps: [{"from_ms":5372,"to_ms":5456,"reason":"app_restarted"}]
- Messages from the app: session_start, session_start, capture_gap, session_end

| Check | |
|---|---|
| the reloaded app resumed the same session_id (app_restart) | PASS |
| the restart gap was reported (app_restarted), not hidden | PASS |
| no cue from before the reload is shown | PASS |
| no new session was created by the reload | PASS |
| exactly one session_end | PASS |
| ended once and shows the ended status | PASS |
| still one session for the whole run | PASS |
| no audio continuity issues (seq/offset) | PASS |

Screenshots: `1-before-reload.png`, `2-after-reload.png`, `3-after-foreground.png`, `4-ended.png`.
