"""G21: turn captured lens frames + captions into demo.mp4 (1280x720, 30 fps)
with a macOS `say` narration. Usage: compose.py <work_dir> <out_dir>"""
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

work, out = sys.argv[1], sys.argv[2]
tl = json.load(open(os.path.join(work, "timeline.json")))
frames, captions, duration = tl["frames"], tl["captions"], tl["durationMs"]

W, H, FPS = 1280, 720, 10
LENS_X, LENS_Y, SCALE = 64, 52, 2
FONT = "/System/Library/Fonts/Helvetica.ttc"
caption_font = ImageFont.truetype(FONT, 26)
small = ImageFont.truetype(FONT, 17)
AMBER, GREY, WHITE = (255, 184, 77), (140, 150, 140), (235, 240, 235)


def wrap(draw, text, font, width):
    words, lines, line = text.split(), [], ""
    for w in words:
        trial = f"{line} {w}".strip()
        if draw.textlength(trial, font=font) <= width:
            line = trial
        else:
            lines.append(line)
            line = w
    if line:
        lines.append(line)
    return lines


def caption_at(t):
    current = None
    for c in captions:
        if c["t"] <= t:
            current = c
    return current


def frame_at(t):
    best = frames[0]
    for f in frames:
        if f["t"] <= t:
            best = f
        else:
            break
    return best


vid = os.path.join(work, "video")
os.makedirs(vid, exist_ok=True)
lens_cache = {}
n = int(duration / 1000 * FPS)
for k in range(n):
    t = k * 1000 / FPS
    f = frame_at(t)
    if f["file"] not in lens_cache:
        lens = Image.open(os.path.join(work, f["file"])).convert("RGBA")
        black = Image.new("RGBA", lens.size, (0, 0, 0, 255))
        lens_cache[f["file"]] = Image.alpha_composite(black, lens).convert("RGB").resize((576 * SCALE, 288 * SCALE), Image.NEAREST)
    img = Image.new("RGB", (W, H), (0, 0, 0))
    img.paste(lens_cache[f["file"]], (LENS_X, LENS_Y))
    d = ImageDraw.Draw(img)
    d.rectangle([LENS_X - 1, LENS_Y - 1, LENS_X + 576 * SCALE, LENS_Y + 288 * SCALE], outline=(30, 42, 30))
    d.text((LENS_X, 18), "SPEAKING CUES · EVEN G2 LENS (OFFICIAL SIMULATOR)", font=small, fill=GREY)
    tag = "AI CUES: SIMULATED"
    d.text((LENS_X + 576 * SCALE - d.textlength(tag, font=small), 18), tag, font=small, fill=AMBER)
    c = caption_at(t)
    if c:
        y = LENS_Y + 288 * SCALE + 14
        for line in wrap(d, c["text"], caption_font, W - 2 * LENS_X)[:2]:
            d.text((LENS_X, y), line, font=caption_font, fill=WHITE)
            y += 34
    img.save(os.path.join(vid, f"{k:05d}.png"))

# Narration: one clip per caption, placed at its start; warn if it runs into the next.
voice, inputs, filters = [], [], []
for i, c in enumerate(captions):
    if not c.get("say"):
        continue
    path = os.path.join(work, f"say{i}.aiff")
    subprocess.run(["say", "-v", "Samantha", "-r", "190", "-o", path, c["say"]], check=True)
    secs = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]).decode().strip())
    nxt = next((x["t"] for x in captions[i + 1 :]), duration)
    if c["t"] + secs * 1000 > nxt:
        print(f"[compose] warning: narration {i} ({secs:.1f}s) overlaps the next caption")
    voice.append((path, c["t"]))

cmd = ["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS), "-i", os.path.join(vid, "%05d.png")]
for path, _ in voice:
    cmd += ["-i", path]
for j, (_, t) in enumerate(voice):
    filters.append(f"[{j + 1}:a]adelay={t}|{t}[a{j}]")
mix = "".join(f"[a{j}]" for j in range(len(voice)))
filters.append(f"{mix}amix=inputs={len(voice)}:normalize=0,apad[aout]")
cmd += ["-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[aout]", "-t", f"{duration / 1000:.2f}"]
cmd += ["-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]
cmd += [os.path.join(out, "demo.mp4")]
subprocess.run(cmd, check=True)

# A still per caption, at that step's first check (else 1.5 s in), for the README and review.
expects = tl.get("expects", [])
for i, c in enumerate(captions):
    nxt = next((x["t"] for x in captions[i + 1 :]), duration)
    at = next((e for e in expects if c["t"] <= e < nxt), c["t"] + 1500)
    k = min(n - 1, int((at + 100) / 1000 * FPS))
    Image.open(os.path.join(vid, f"{k:05d}.png")).save(os.path.join(out, f"step-{i}.png"))
print(f"[compose] wrote {os.path.join(out, 'demo.mp4')} ({duration / 1000:.1f} s, {len(voice)} narration clips)")
