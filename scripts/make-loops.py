"""Makes public/media/loop/<slug>.mp4 from videos/, one short silent loop per film.

Run from the repo root: python3 scripts/make-loops.py [slug ...]

Each loop is 8 seconds at 30 fps with square pixels, 2 MB or less. Start times come from make-stacks.py, so a loop
and the same film on its building in the street are always on the same frame.
"""
import os, runpy, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
stacks = runpy.run_path(os.path.join(HERE, "make-stacks.py"))
SRC, SHORT, OUT = stacks["SRC"], stacks["SHORT"], stacks["OUT"]
SIZE = {"hackathon-reel": (960, 720), "nba-x-budx-bts": (960, 720), "hype-creation": (1440, 720)}
TALL = (540, 960)
LIMIT = 2_000_000  # bytes


def make(slug):
    name, start = SRC[slug]
    w, h = SIZE.get(slug, TALL)
    short = slug in SHORT
    # a short film has one clean stretch of 4 seconds, and plays it twice
    twice = ",loop=loop=1:size=120:start=0,setpts=N/30/TB" if short else ""
    source = ["-ss", str(start), "-t", "4" if short else "8", "-i", os.path.join("videos", name)]
    picture = ["-vf", f"fps=30,scale={w}:{h}:flags=lanczos,setsar=1{twice}", "-frames:v", "240", "-an",
               "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-preset", "slow", "-g", "30",
               "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
    out = f"{OUT}/{slug}.mp4"
    run = lambda *args: subprocess.run(["ffmpeg", "-v", "error", "-y", *source, *picture, *args], check=True)
    run("-crf", "20", "-movflags", "+faststart", out)
    rate = 1900
    while os.path.getsize(out) > LIMIT:
        with tempfile.TemporaryDirectory() as tmp:
            passes = ["-b:v", f"{rate}k", "-maxrate", f"{rate * 2}k", "-bufsize", f"{rate * 2}k", "-passlogfile", f"{tmp}/log"]
            run(*passes, "-pass", "1", "-f", "null", os.devnull)
            run(*passes, "-pass", "2", "-movflags", "+faststart", out)
        rate -= 80
    print(slug, f"{w}x{h}", f"{os.path.getsize(out) / 1e6:.2f} MB", flush=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for slug in sys.argv[1:] or SRC:
        make(slug)
