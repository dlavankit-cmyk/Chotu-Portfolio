// The small drawn things: a seeded random, a canvas texture, and the line of film names under each building.
import { CanvasTexture, LinearMipmapLinearFilter, LinearFilter, SRGBColorSpace } from "three";

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new CanvasTexture(c);
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 16;
  return t;
}

// One line, one size, for every building. What does not fit ends in an ellipsis.
export const NAMES = { width: 3.5, height: 0.34, type: 0.2, perMetre: 560 }; // metres, metres, metres, pixels

export function makeNames(titles: string[]) {
  const { width, height, type, perMetre: k } = NAMES;
  const t = canvas(Math.round(width * k), Math.round(height * k), (g, W, H) => {
    g.fillStyle = "#07080c";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#e9fffb";
    g.textBaseline = "middle";
    g.font = `${type * k}px "Anton", sans-serif`;
    const pad = 0.09 * k, room = W - 2 * pad;
    let text = titles.join("  /  ").toUpperCase();
    if (g.measureText(text).width > room) {
      while (g.measureText(text + "…").width > room) text = text.slice(0, -1);
      text = text.replace(/[\s/]+$/, "") + "…";
    }
    g.fillText(text, pad, H * 0.54);
  });
  t.colorSpace = SRGBColorSpace;
  return t;
}
