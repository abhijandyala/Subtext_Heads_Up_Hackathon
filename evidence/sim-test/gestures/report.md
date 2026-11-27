# G13 input adapter: every simulator gesture (2026-11-27T02:41:19.375Z)

Each action is POSTed to the simulator automation API during a live session; the app
reports the intent its InputAdapter produced (dev_input). Expect exactly one intent per
action, and no separate tap before a double tap. Delay = automation POST → app handler
(same machine clock).

| Round | Action | Expected | App produced | Source | Delay | |
|---|---|---|---|---|---|---|
| 1 | click | tap | tap | temple_r | 5 ms | PASS |
|   | raw | | `{"sys":{"eventSource":1},"text":null,"list":null}` | | | |
| 1 | double_click | double_tap | double_tap | temple_r | 2 ms | PASS |
|   | raw | | `{"sys":{"eventType":3,"eventSource":1},"text":null,"list":null}` | | | |
| 1 | up | swipe_up | swipe_up | unknown | 2 ms | PASS |
|   | raw | | `{"sys":null,"text":{"eventType":1,"containerName":"status"},"list":null}` | | | |
| 1 | down | swipe_down | swipe_down | unknown | 1 ms | PASS |
|   | raw | | `{"sys":null,"text":{"eventType":2,"containerName":"status"},"list":null}` | | | |
| 1 | long_press | long_press | long_press | unknown | 1 ms | PASS |
|   | raw | | `{"sys":{"eventType":9},"text":null,"list":null}` | | | |
| 1 | long_press_release | long_release | long_release | unknown | 0 ms | PASS |
|   | raw | | `{"sys":{"eventType":10},"text":null,"list":null}` | | | |
| 2 | click | tap | tap | temple_r | 1 ms | PASS |
| 2 | double_click | double_tap | double_tap | temple_r | 1 ms | PASS |
| 2 | up | swipe_up | swipe_up | unknown | 1 ms | PASS |
| 2 | down | swipe_down | swipe_down | unknown | 1 ms | PASS |
| 2 | long_press | long_press | long_press | unknown | 1 ms | PASS |
| 2 | long_press_release | long_release | long_release | unknown | 1 ms | PASS |
| 3 | click | tap | tap | temple_r | 3 ms | PASS |
| 3 | double_click | double_tap | double_tap | temple_r | 2 ms | PASS |
| 3 | up | swipe_up | swipe_up | unknown | 2 ms | PASS |
| 3 | down | swipe_down | swipe_down | unknown | 3 ms | PASS |
| 3 | long_press | long_press | long_press | unknown | 2 ms | PASS |
| 3 | long_press_release | long_release | long_release | unknown | 1 ms | PASS |

**18/18 pass.**
