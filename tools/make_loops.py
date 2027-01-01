"""Cuts the desk's screen loops out of the original films, following "loops" in src/content/desk-layout.json.

    pip install opencv-python-headless numpy
    python tools/make_loops.py            all of them
    python tools/make_loops.py "on court" just that one

Needs ffmpeg. Writes public/desk/loops/<name>-720.mp4, -480.mp4 and .jpg (its first frame).
"""
import json, math, subprocess, sys
from pathlib import Path
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public/desk/loops"
FILMS = {"adidas": "ADIDAS COLLAB", "varun": "VARUN R1 V2 ", "karan": "Karan Johar Q&A(v18)", "hype": "HYPE CREATION", "amin": "AMIN X NYKAA V3",
         "nba": "NBA x BUDX ( bts ) ", "t20": "T20 CAMPAIGN 01", "hackathon": "Hackathon Reel", "fitness": "Fitness influencer work", "hyrox": "0729 (2)(2)"}
W, H, FPS, SRC = 1280, 720, 30, 30
LIMIT = {720: 600_000, 480: 300_000}

def shot(loop):
    """The frames of the shot, cropped to the screen."""
    x, y, w, h = loop["crop"]
    vf = f"fps={SRC},crop=iw*{w}:ih*{h}:iw*{x}:ih*{y},scale={W}:{H}:flags=lanczos,setsar=1,hqdn3d=2:1.5:3:3"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(loop["from"]), "-t", str(loop["to"] - loop["from"] + 0.04), "-i", str(ROOT / "videos" / (FILMS[loop["film"]] + ".mp4")),
                          "-vf", vf, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)

def grade(x, level, mean):
    """One look for all of them: dark blue shadows, warm orange light, other colours held back."""
    x = x.astype(np.float32) / 255
    y = x @ np.float32([0.299, 0.587, 0.114])
    # mostly turned down as a whole, so faces against a bright wall do not sink into black
    bent = 0.3 * np.power(np.clip(y, 1e-4, 1), math.log(level) / math.log(mean)) + 0.7 * y * level / mean
    bent = bent / (1 + np.maximum(bent - 0.7, 0))
    c = (x - y[..., None]) * (np.clip(bent / np.maximum(y, 0.02), 0, 1.5))[..., None]
    axis = np.float32([0.74, 0.04, -0.67])
    along = c @ axis
    c = 0.38 * c + 0.62 * along[..., None] * axis
    c *= 0.95
    dark = np.square(1 - np.clip(bent, 0, 1))[..., None]
    lit = np.clip(bent, 0, 1)[..., None]
    out = bent[..., None] * 0.97 + c + dark * np.float32([-0.004, 0.012, 0.055]) + lit * (1 - lit * 0.5) * np.float32([0.07, 0.008, -0.085])
    return (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)

def between(a, b, flow, back, k, gx, gy):
    """The moment k of the way from frame a to frame b, found by following what moved."""
    one = cv2.remap(a, gx - k * flow[..., 0], gy - k * flow[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    two = cv2.remap(b, gx - (1 - k) * back[..., 0], gy - (1 - k) * back[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return cv2.addWeighted(one, 1 - k, two, k, 0)

def make(name, loop):
    src = shot(loop)
    mean = float((src[:: max(1, len(src) // 6)].astype(np.float32) @ np.float32([0.299, 0.587, 0.114])).mean() / 255)
    src = [grade(f, loop["level"], mean) for f in src]
    small = [cv2.cvtColor(cv2.resize(f, (W // 2, H // 2)), cv2.COLOR_RGB2GRAY) for f in src]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    big = lambda f: cv2.resize(cv2.GaussianBlur(f, (0, 0), 3), (W, H)) * 2
    flows = [(big(dis.calc(a, b, None)), big(dis.calc(b, a, None))) for a, b in zip(small, small[1:])]
    gx, gy = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
    n = round(loop["seconds"] * FPS)
    out = []
    for i in range(n // 2 + 1):
        k = 0.5 - 0.5 * math.cos(2 * math.pi * i / n)
        at = k * (len(src) - 1)
        j = min(int(at), len(src) - 2)
        f = between(src[j], src[j + 1], *flows[j], at - j, gx, gy)
        z = 1 + (loop.get("zoom", 1) - 1) * k
        if z != 1:
            f = cv2.warpAffine(f, np.float32([[z, 0, (1 - z) * W / 2], [0, z, (1 - z) * H / 2]]), (W, H), flags=cv2.INTER_CUBIC)
        out.append(f)
    out += out[-2:0:-1]
    assert len(out) == n
    data = b"".join(f.tobytes() for f in out)
    slug = name.replace(" ", "-")
    for height, limit in LIMIT.items():
        crf = 23
        while True:
            to = OUT / f"{slug}-{height}.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                            "-vf", f"scale=-2:{height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1", "-c:v", "libx264", "-preset", "slow", "-crf", str(crf), "-profile:v", "high",
                            "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-g", "60", "-movflags", "+faststart", str(to)], input=data, check=True)
            if to.stat().st_size <= limit:
                break
            crf += max(1, round(6 * math.log2(to.stat().st_size / limit)))
        print(f"{to.name}: {to.stat().st_size // 1000} KB, crf {crf}")
    cv2.imwrite(str(OUT / f"{slug}.jpg"), cv2.cvtColor(cv2.resize(out[0], (960, 540), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 80])

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    loops = json.loads((ROOT / "src/content/desk-layout.json").read_text())["loops"]
    for name, loop in loops.items():
        if isinstance(loop, dict) and (len(sys.argv) < 2 or name in sys.argv[1:]):
            make(name, loop)
