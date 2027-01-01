import { LinearFilter, Texture, VideoTexture } from "three";

const files = (name: string, height: number) => {
  const at = `desk/loops/${name.replace(/ /g, "-")}`;
  return { video: `${at}-${height}.mp4`, still: `${at}.jpg` };
};

/** One screen's loop. Its still shows until it plays, and for good if the browser will not let it. */
export function createLoop(name: string, height: number) {
  const { video, still } = files(name, height);
  const image = new Image();
  const picture = new Texture(image);
  picture.minFilter = LinearFilter;
  picture.generateMipmaps = false;
  const loaded = new Promise<void>((done) => {
    image.onload = () => {
      picture.needsUpdate = true;
      done();
    };
    image.onerror = () => done();
  });
  image.src = still;

  const el = document.createElement("video");
  el.muted = el.loop = el.playsInline = true;
  el.preload = "none";
  const film = new VideoTexture(el);
  film.minFilter = LinearFilter;
  let wanted = false;

  const tiny = document.createElement("canvas");
  tiny.width = tiny.height = 4;
  const brush = tiny.getContext("2d", { willReadFrequently: true })!;
  const playing = () => el.readyState >= 2 && el.videoWidth > 0;
  return {
    name,
    loaded,
    el,
    play() {
      if (wanted && !el.paused) return;
      wanted = true;
      if (!el.src) el.src = video;
      el.play().catch(() => {});
    },
    pause() {
      wanted = false;
      if (!el.paused) el.pause();
    },
    texture: () => (playing() ? film : picture) as Texture,
    source: () => (playing() ? el : image),
    /** Seconds into the loop; the still is its first frame. */
    time: () => (playing() ? el.currentTime : 0),
    /** Its colour all told, as light: linear red, green and blue. */
    average(out: { set: (r: number, g: number, b: number) => unknown }) {
      const from = playing() ? el : image;
      if (from === image && !image.naturalWidth) return;
      brush.drawImage(from, 0, 0, 4, 4);
      const d = brush.getImageData(0, 0, 4, 4).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < 64; i++) if (i % 4 < 3) sum[i % 4] += (d[i] / 255) ** 2.2 / 16;
      out.set(sum[0], sum[1], sum[2]);
    },
    dispose() {
      el.pause();
      el.removeAttribute("src");
      el.load();
      film.dispose();
      picture.dispose();
    },
  };
}
export type LoopPlayer = ReturnType<typeof createLoop>;
