import { SRGBColorSpace, TextureLoader, VideoTexture, type Texture } from "three";
import type { Film } from "../reel";

/** A film's poster, and its loop for as long as the reel needs it. The panel and the wall look at the same two. */
export function createMedia(film: Film) {
  const poster = new TextureLoader().load(film.poster!);
  poster.colorSpace = SRGBColorSpace;
  let video: HTMLVideoElement | null = null;
  let texture: VideoTexture | null = null;
  let wanted = false;
  let shown = false;
  /** 0 while there is only the poster, up to 1 once the film has taken over */
  let mix = 0;

  const media = {
    film,
    poster: poster as Texture,
    /** Whether there is anything to show yet. */
    get here() {
      return shown || !!poster.image;
    },
    get texture() {
      return texture;
    },
    get video() {
      return video;
    },
    get mix() {
      return mix;
    },
    load() {
      if (video) return;
      const v = (video = document.createElement("video"));
      Object.assign(v, { muted: true, loop: true, playsInline: true, preload: "auto", src: film.loop });
      const ready = () => {
        if (video === v) shown = true;
      };
      // "ready" means a frame is really there to draw, not that the file is known
      if ("requestVideoFrameCallback" in v) v.requestVideoFrameCallback(ready);
      else (v as HTMLVideoElement).addEventListener("loadeddata", ready, { once: true });
      texture = new VideoTexture(v);
      texture.colorSpace = SRGBColorSpace;
      if (wanted) media.play();
    },
    play() {
      wanted = true;
      media.load();
      // a browser that will not play it leaves the poster up
      if (video!.paused) video!.play().catch(() => {});
    },
    pause() {
      wanted = false;
      video?.pause();
    },
    /** Lets go of the loop; the poster stays. */
    unload() {
      if (!video) return;
      video.pause();
      video.removeAttribute("src");
      video.load();
      texture!.dispose();
      video = texture = null;
      wanted = shown = false;
      mix = 0;
    },
    tick(dt: number) {
      if (shown && mix < 1) mix = Math.min(1, mix + dt * 5);
    },
    dispose() {
      media.unload();
      poster.dispose();
    },
  };
  return media;
}
export type Media = ReturnType<typeof createMedia>;
