# G10 render scheduler: simulator measurements (2026-11-24T16:11:09.683Z)

Real Lens → RenderScheduler → SDK → simulator path. "Hardware-speed" adds 83 ms
before every write (community-measured textContainerUpgrade cost over BLE);
the simulator itself answers a write in ~1–4 ms. Real-glasses numbers still
need measuring (G20).

## Simulator speed

| Burst | Final cue on lens | Writes | Time to current |
|---|---|---|---|
| 20 updates, 5 ms apart (100 ms) | Update 20 of 20 | 23 | 115 ms |
| 20 updates in the same tick | Update 20 of 20 | 1 | 1 ms |
| 50 updates, 2 ms apart | Update 50 of 50 | 51 | 213 ms |

| Change (15 rounds) | p50 | p95 | max |
|---|---|---|---|
| Only the cue changes (1 write) | 0 ms | 1 ms | 1 ms |
| Whole frame changes: cue visible (written first) | 0 ms | 1 ms | 1 ms |
| Whole frame changes: all 4 slots done | 1 ms | 2 ms | 2 ms |

## Hardware-speed (83 ms per write)

| Burst | Final cue on lens | Writes | Time to current |
|---|---|---|---|
| 20 updates, 5 ms apart (100 ms) | Update 20 of 20 | 6 | 512 ms |
| 20 updates in the same tick | Update 20 of 20 | 1 | 86 ms |
| 50 updates, 2 ms apart | Update 50 of 50 | 5 | 424 ms |

| Change (15 rounds) | p50 | p95 | max |
|---|---|---|---|
| Only the cue changes (1 write) | 86 ms | 91 ms | 91 ms |
| Whole frame changes: cue visible (written first) | 86 ms | 88 ms | 88 ms |
| Whole frame changes: all 4 slots done | 343 ms | 350 ms | 350 ms |

All bursts ended on the last update: yes
