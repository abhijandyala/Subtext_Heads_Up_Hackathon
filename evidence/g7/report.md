# G7 glyph and width audit

Run: 2026-11-24T15:46:06.075Z · simulator lens screenshots (LVGL framebuffer)

## Summary
- 222 characters measured; **214 draw ink**, **8 take space but draw nothing** (` ¨ ¯ ´ µ ¸ ✓ ✗), **0 have zero width**.
- The simulator font is broader than the hardware font described in community notes, so the app's sanitizer uses a hardware-safe allowlist (ASCII + Latin-1 minus ¨ ¯ ´ µ ¸) rather than this list.
- Line pitch: **27px** (rows start at 6, 33, 60, 87, 114, 141).
- Brightness → mean alpha in the screenshot: 0: 131, 1: 179, 2: 197, 3: 230, 4: 255.
- One unbroken line fits: padding 0 → 144× "|" (576px of advance, ink 0–572); padding 8 → 140× "|" (560px, ink 8–564).
- Non-capture overflow: ink inside its 30px container 106-126; ink drawn below it: none.
- Capture-container overflow: inside 256-276; outside: none.

## Width check (sum of advances vs measured)
| Text | Predicted px | Measured px | Diff |
|---|---|---|---|
| First customer · 48 hours | 222 | 216 | -6 |
| Recurring revenue · $30/month | 281 | 270 | -11 |
| Adhvik · Mention the pilot | 224 | 218 | -6 |
| 20 s left · move to ask | 202 | 194 | -8 |
| DECK · SLIDE 4 | 131 | 125 | -6 |
| Margin · no figure in materials | 265 | 252 | -13 |
| AVATAR Type WAVE Yo | 206 | 191 | -15 |
| You're next · customer results | 265 | 254 | -11 |

## Missing (silently dropped) characters
none

## Advance widths (px)
`0` 12 · `1` 7 · `2` 12 · `3` 12 · `4` 11 · `5` 12 · `6` 12 · `7` 11 · `8` 12 · `9` 12 · `␠` 7 · `!` 4 · `"` 6 · `#` 13 · `$` 13 · `%` 14 · `&` 15 · `'` 4 · `(` 7 · `)` 7 · `*` 8 · `+` 10 · `,` 5 · `-` 10 · `.` 5 · `/` 7 · `:` 4 · `;` 5 · `<` 10 · `=` 10 · `>` 10 · `?` 12 · `@` 17 · `A` 12 · `B` 12 · `C` 11 · `D` 12 · `E` 10 · `F` 10 · `G` 12 · `H` 12 · `I` 6 · `J` 8 · `K` 12 · `L` 9 · `M` 16 · `N` 12 · `O` 12 · `P` 12 · `Q` 12 · `R` 12 · `S` 12 · `T` 10 · `U` 12 · `V` 12 · `W` 16 · `X` 14 · `Y` 12 · `Z` 13 · `[` 7 · `\` 7 · `]` 7 · `^` 10 · `_` 9 · ``` 4 · `a` 10 · `b` 11 · `c` 10 · `d` 11 · `e` 11 · `f` 8 · `g` 11 · `h` 11 · `i` 4 · `j` 4 · `k` 9 · `l` 4 · `m` 16 · `n` 11 · `o` 11 · `p` 11 · `q` 11 · `r` 7 · `s` 9 · `t` 6 · `u` 11 · `v` 10 · `w` 14 · `x` 10 · `y` 10 · `z` 8 · `{` 9 · `|` 4 · `}` 9 · `~` 16 · `NBSP` 7 · `¡` 4 · `¢` 12 · `£` 13 · `¤` 11 · `¥` 12 · `¦` 4 · `§` 12 · `¨` 4 · `©` 18 · `ª` 8 · `«` 12 · `¬` 12 · `SHY` 7 · `®` 13 · `¯` 4 · `°` 7 · `±` 10 · `²` 8 · `³` 8 · `´` 4 · `µ` 4 · `¶` 15 · `·` 5 · `¸` 4 · `¹` 6 · `º` 8 · `»` 12 · `¼` 15 · `½` 15 · `¾` 16 · `¿` 12 · `À` 12 · `Á` 12 · `Â` 12 · `Ã` 12 · `Ä` 12 · `Å` 12 · `Æ` 17 · `Ç` 11 · `È` 10 · `É` 10 · `Ê` 10 · `Ë` 10 · `Ì` 6 · `Í` 6 · `Î` 6 · `Ï` 6 · `Ð` 12 · `Ñ` 12 · `Ò` 12 · `Ó` 12 · `Ô` 12 · `Õ` 12 · `Ö` 12 · `×` 10 · `Ø` 13 · `Ù` 12 · `Ú` 12 · `Û` 12 · `Ü` 12 · `Ý` 12 · `Þ` 12 · `ß` 11 · `à` 10 · `á` 10 · `â` 10 · `ã` 10 · `ä` 10 · `å` 10 · `æ` 15 · `ç` 10 · `è` 11 · `é` 11 · `ê` 11 · `ë` 11 · `ì` 5 · `í` 5 · `î` 6 · `ï` 6 · `ð` 12 · `ñ` 11 · `ò` 11 · `ó` 11 · `ô` 11 · `õ` 11 · `ö` 11 · `÷` 10 · `ø` 12 · `ù` 11 · `ú` 11 · `û` 11 · `ü` 11 · `ý` 10 · `þ` 11 · `ÿ` 10 · `…` 10 · `–` 15 · `—` 15 · `‘` 5 · `’` 5 · `“` 8 · `”` 8 · `•` 9 · `€` 15 · `→` 17 · `←` 17 · `↑` 14 · `↓` 14 · `✓` 4 · `✗` 4 · `●` 20 · `○` 20 · `■` 20 · `□` 20 · `▲` 20 · `▼` 20 · `›` 8 · `‹` 8 · `′` 5 · `″` 8 · `≈` 12 · `≤` 11 · `≥` 11 · `™` 14 · `√` 12 · `∞` 18
