"""T13: compose the real-Telegram demo: the lens (left) beside the teammate's
real Telegram (right), captions + `say` narration, idle stretches cut and
labelled. Usage: compose-telegram.py <work_dir> <out_dir>
Needs <work_dir>/timeline.json (record-telegram.ts) and <work_dir>/phone.json:
[{"file": "<abs path to a Telegram Web screenshot>", "t": <epoch ms>}]."""
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

work, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
tl = json.load(open(os.path.join(work, "timeline.json")))
phone = sorted(json.load(open(os.path.join(work, "phone.json"))), key=lambda p: p["t"])
frames, events = tl["frames"], tl["events"]
sender = tl["note"]["sender"]

# What each beat says (on screen, then spoken).
CAPTIONS = {
    "cue prepared during speech": ("Adhvik presents in the G2 glasses. An AI cue (simulated) is ready, and it waits for a pause.", "Adhvik is presenting. The AI cue waits for a pause."),
    "note arrives during speech": (f"{sender} sends a real Telegram message. Adhvik is still speaking, so it waits.", f"{sender} sends a real Telegram message. It waits."),
    "pause": (f"At the pause it shows beside the cue, with {sender}'s name. Seconds later, the card in Telegram says Shown.", "At the pause, it shows beside the cue."),
    "tap 1: cue hidden": ("A tap hides the AI cue.", "Tap."),
    "tap 2: note hidden": ("A second tap hides the note. The card says hidden, which doesn't mean ignored.", "Tap again."),
    "double tap: note back": ("A double tap brings it back.", "Double tap brings it back."),
    "edit arrives": (f"{sender} edits the message in Telegram. The line updates in place.", "An edit updates the line."),
    "withdrawn": ("Withdraw on the card takes it off the lens.", "Withdraw clears it."),
}

W, H, FPS = 1280, 720, 10
LENS_X, LENS_Y, LENS_SCALE = 32, 64, 1.25
PH_X, PH_Y, PH_W = 800, 64, 448
FONT = "/System/Library/Fonts/Helvetica.ttc"
cap_font = ImageFont.truetype(FONT, 25)
small = ImageFont.truetype(FONT, 16)
AMBER, GREY, WHITE, BLUE = (255, 184, 77), (140, 150, 140), (235, 240, 235), (120, 170, 255)

# Narration first: its length sets how long each beat stays on screen.
voice = {}
for i, ev in enumerate(events):
    if ev["what"] not in CAPTIONS:
        continue
    path = os.path.join(work, f"say{i}.aiff")
    subprocess.run(["say", "-v", "Samantha", "-r", "195", "-o", path, CAPTIONS[ev["what"]][1]], check=True)
    secs = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]).decode().strip())
    voice[i] = (path, secs)

# Keep a window around each beat; cut the idle time between (my typing, Telegram's round trip).
windows = []
for i, ev in enumerate(events):
    secs = voice.get(i, (None, 1.0))[1]
    start = ev["t"] - (1200 if ev["what"] in ("note arrives during speech", "edit arrives", "withdrawn") else 400)
    windows.append([start, ev["t"] + max(2600, secs * 1000 + 500)])
windows[0][0] = min(windows[0][0], frames[0]["t"])
windows[-1][1] = min(windows[-1][1], frames[-1]["t"])
windows.sort()
merged = [windows[0]]
for w in windows[1:]:
    if w[0] <= merged[-1][1] + 800:
        merged[-1][1] = max(merged[-1][1], w[1])
    else:
        merged.append(w)

timeline = []  # (output ms, real epoch ms, ms cut just before this segment)
for j, (a, b) in enumerate(merged):
    cut = 0 if j == 0 else a - merged[j - 1][1]
    t = a
    while t < b:
        timeline.append((len(timeline) * 1000 / FPS, t, cut if t == a else 0))
        t += 1000 / FPS
duration = len(timeline) * 1000 / FPS


def real_to_out(real):
    for o, r, _ in timeline:
        if r >= real:
            return o
    return duration


def latest(items, t, key="t"):
    best = items[0]
    for it in items:
        if it[key] <= t:
            best = it
        else:
            break
    return best


def wrap(d, text, font, width):
    words, lines, line = text.split(), [], ""
    for w in words:
        trial = f"{line} {w}".strip()
        if d.textlength(trial, font=font) <= width:
            line = trial
        else:
            lines.append(line)
            line = w
    return lines + ([line] if line else [])


lens_cache, phone_cache = {}, {}
vid = os.path.join(work, "video")
os.makedirs(vid, exist_ok=True)
last_cut_at, last_cut = -1e9, 0
for k, (o, real, cut) in enumerate(timeline):
    if cut:
        last_cut_at, last_cut = o, cut
    f = latest(frames, real)
    if f["file"] not in lens_cache:
        lens = Image.open(os.path.join(work, f["file"])).convert("RGBA")
        black = Image.new("RGBA", lens.size, (0, 0, 0, 255))
        lens_cache[f["file"]] = Image.alpha_composite(black, lens).convert("RGB").resize((int(576 * LENS_SCALE), int(288 * LENS_SCALE)), Image.LANCZOS)
    p = latest(phone, real)
    if p["file"] not in phone_cache:
        im = Image.open(p["file"]).convert("RGB")
        phone_cache[p["file"]] = im.resize((PH_W, int(im.height * PH_W / im.width)), Image.LANCZOS)
    img = Image.new("RGB", (W, H), (0, 0, 0))
    lw, lh = lens_cache[f["file"]].size
    img.paste(lens_cache[f["file"]], (LENS_X, LENS_Y))
    ph = phone_cache[p["file"]]
    img.paste(ph.crop((0, 0, PH_W, min(ph.height, H - PH_Y - 12))), (PH_X, PH_Y))
    d = ImageDraw.Draw(img)
    d.rectangle([LENS_X - 1, LENS_Y - 1, LENS_X + lw, LENS_Y + lh], outline=(30, 42, 30))
    d.text((LENS_X, 22), "ADHVIK'S G2 LENS · OFFICIAL SIMULATOR", font=small, fill=GREY)
    tag = "AI CUE: SIMULATED"
    d.text((LENS_X + lw - d.textlength(tag, font=small), 22), tag, font=small, fill=AMBER)
    d.text((PH_X, 22), f"{sender.upper()}'S TELEGRAM · REAL (TELEGRAM WEB)", font=small, fill=BLUE)
    ev = None
    for e in events:
        if e["t"] <= real and e["what"] in CAPTIONS:
            ev = e
    if ev:
        y = LENS_Y + lh + 26
        for line in wrap(d, CAPTIONS[ev["what"]][0], cap_font, lw)[:3]:
            d.text((LENS_X, y), line, font=cap_font, fill=WHITE)
            y += 34
    if o - last_cut_at < 1500:
        label = f"cut: {last_cut / 1000:.0f} s of waiting skipped"
        d.text((LENS_X, H - 40), label, font=small, fill=GREY)
    img.save(os.path.join(vid, f"{k:05d}.png"))

# Narration at each beat's place in the cut timeline, never overlapping the previous one.
placed, cursor = [], 0.0
for i, (path, secs) in sorted(voice.items(), key=lambda x: events[x[0]]["t"]):
    at = max(real_to_out(events[i]["t"]), cursor)
    placed.append((path, int(at)))
    cursor = at + secs * 1000 + 150
cmd = ["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS), "-i", os.path.join(vid, "%05d.png")]
for path, _ in placed:
    cmd += ["-i", path]
filters = [f"[{j + 1}:a]adelay={t}|{t}[a{j}]" for j, (_, t) in enumerate(placed)]
filters.append("".join(f"[a{j}]" for j in range(len(placed))) + f"amix=inputs={len(placed)}:normalize=0,apad[aout]")
cmd += ["-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[aout]", "-t", f"{max(duration, cursor) / 1000:.2f}"]
cmd += ["-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", os.path.join(out, "demo.mp4")]
subprocess.run(cmd, check=True)

# A still per beat (1.5 s in), and the report.
stills = []
for n, e in enumerate([e for e in events if e["what"] in CAPTIONS]):
    k = min(len(timeline) - 1, int((real_to_out(e["t"]) + 1500) / 1000 * FPS))
    name = f"step-{n}.png"
    Image.open(os.path.join(vid, f"{k:05d}.png")).save(os.path.join(out, name))
    stills.append((e["what"], name))
cuts = [round((merged[j][0] - merged[j - 1][1]) / 1000, 1) for j in range(1, len(merged))]
t0 = events[0]["t"]
report = [
    "# T13: section demo with a real Telegram exchange",
    "",
    f"**[demo.mp4](demo.mp4)** ({duration / 1000:.0f} s). Left: the real glasses app in Even's official simulator, worn by",
    "Adhvik, lens captured about 10 times a second. Right: the teammate's **real Telegram** (Abhi's account in Telegram Web,",
    "talking to the dev bot through Telegram's servers), screenshots with the page clock. The AI cue comes from the fake",
    "gateway and is labelled simulated on screen. Narration is macOS `say`.",
    "",
    f"Waiting time is cut between beats ({', '.join(f'{c} s' for c in cuts) or 'none'}), and each cut is labelled in the video.",
    "Every beat was gated on what the service and the lens actually did:",
    "",
    "| Beat (real time from start) | |",
    "|---|---|",
    *[f"| {e['what']} (+{(e['t'] - t0) / 1000:.1f} s) | |" for e in events],
    "",
    "| Lens check | Result | Lens showed |",
    "|---|---|---|",
    *[f"| {c['what']} | {'PASS' if c['pass'] else '**FAIL**'} | {c['got']} |" for c in tl["checks"]],
    "",
    f"What the service recorded for the note ({tl['note']['id']}, {tl['note']['chars']} characters): {tl['note']['states']}.",
    "",
    "Stills: " + ", ".join(f"[{w}]({n})" for w, n in stills) + ".",
    "",
]
open(os.path.join(out, "README.md"), "w").write("\n".join(report))
print(f"[compose] wrote {os.path.join(out, 'demo.mp4')} ({duration / 1000:.1f} s, {len(placed)} narration clips, cuts {cuts})")
