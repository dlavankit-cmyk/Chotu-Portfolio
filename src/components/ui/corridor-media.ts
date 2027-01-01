import { LinearFilter, Texture, VideoTexture } from "three";

/**
 * A screen's still and film. Each file is streamed straight into its element. If the browser
 * refuses that (a sandboxed frame may), it is fetched whole and handed over as a blob instead.
 */
export function createMedia(poster?: string, video?: string) {
  const urls: string[] = [];
  let dead = false;
  const blobUrl = async (src: string) => {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`${res.status} ${src}`);
    const url = URL.createObjectURL(await res.blob());
    if (dead) URL.revokeObjectURL(url);
    else urls.push(url);
    return url;
  };

  const still = new Texture();
  let stillReady = false;
  if (poster) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      still.image = image;
      still.minFilter = LinearFilter;
      still.generateMipmaps = false;
      still.needsUpdate = stillReady = true;
    };
    image.onerror = () => {
      image.onerror = null;
      // without the still the placeholder art shows, so there is nothing to recover
      blobUrl(poster).then((url) => (image.src = url), () => {});
    };
    image.src = poster;
  }

  const el = document.createElement("video");
  el.muted = el.loop = el.playsInline = true;
  el.preload = "none";
  el.crossOrigin = "anonymous";
  if (poster) el.poster = poster;
  const film = new VideoTexture(el);
  film.minFilter = LinearFilter;
  let wanted = false;
  let fellBack = false;
  const start = () => {
    if (wanted && el.paused) void el.play().catch(() => {});
  };
  if (video) {
    el.onerror = () => {
      if (fellBack || dead) return;
      fellBack = true;
      blobUrl(video).then(
        (url) => {
          el.src = url;
          start();
        },
        // the still stays on screen
        () => {},
      );
    };
    el.src = video;
  }

  return {
    play() {
      wanted = true;
      if (video) start();
    },
    pause() {
      wanted = false;
      if (!el.paused) el.pause();
    },
    sound(on: boolean) {
      el.muted = !on;
      if (on) el.currentTime = 0;
    },
    /** Gets the film to this second, ready to run on from there. */
    cue(time: number) {
      if (!video) return;
      el.preload = "auto";
      const seek = () => void (el.currentTime = time);
      if (el.readyState >= 1) seek();
      else el.addEventListener("loadedmetadata", seek, { once: true });
      if (el.paused && el.networkState === 0) el.load();
    },
    /** Whether it is showing the film itself, near this second. */
    isAt: (time: number) => el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - time) < 0.6,
    ready: () => el.readyState >= 2 && !el.seeking,
    rate: (speed: number) => void (el.playbackRate = speed),
    /** The element that is on the wall at the moment. */
    source: () => (video && el.readyState >= 2 && el.videoWidth ? el : (still.image as HTMLImageElement)),
    /** What to draw right now, or null for the placeholder. */
    current() {
      if (video && el.readyState >= 2 && el.videoWidth) return { texture: film as Texture, aspect: el.videoWidth / el.videoHeight };
      const image = still.image as HTMLImageElement | undefined;
      return stillReady && image ? { texture: still, aspect: image.width / image.height } : null;
    },
    dispose() {
      dead = true;
      wanted = false;
      el.pause();
      el.removeAttribute("src");
      film.dispose();
      still.dispose();
      urls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}
