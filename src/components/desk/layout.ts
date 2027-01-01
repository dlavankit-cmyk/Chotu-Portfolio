import * as THREE from "three";
import { films } from "@/content/projects";
import file from "@/content/desk-layout.json";

export type Form = "desktop" | "phone";
export type Place = { at: [number, number, number]; ry: number; width: number; height: number };
export type Monitor = { category: string; main: boolean; loop: string } & Record<Form, Place>;
type Spot = { at: [number, number]; ry?: number; hidden?: boolean; scale?: number };
/** x, y, width, height from the top left corner, as shares of the whole. */
export type Part = [number, number, number, number];
export type Loop = { film: keyof typeof films; from: number; to: number; seconds: number; crop: Part; centre: number; zoom?: number; level: number };
/** A box (`size`) or a round thing (`r`, `h`) until its real model exists. `phone` holds what differs there. */
export type DeskObject = { name: string; size?: [number, number, number]; r?: number; h?: number; phone?: Partial<Spot> } & Spot;
/** What a picture covers, as tangents from the middle of the view: to either side, up and down. */
type Cover = { halfWidth: number; up: number; down: number };
type Point = [number, number, number];
export type Layout = {
  name: string;
  role: string;
  /** In the order they are listed and tabbed through. `placeholder` marks one whose own films are still to come. */
  categories: { id: string; label: string; placeholder?: boolean }[];
  loops: Record<string, Loop>;
  camera: { position: Point; pitchDownDeg: number; desktop: { halfHeight: number; halfWidth: number }; phone: { halfWidth: number } };
  table: { width: number; frontZ: number; backZ: number; thickness: number };
  plate: Record<Form, Cover & { pixels: number }> & { surround: { pixels: number }; still: Record<Form, Cover> };
  room: { halfWidth: number; floor: number; ceiling: number; back: number };
  wall: { z: number; height: number; posts: number[]; rails: number[]; cables: [number, number][][] };
  monitors: Record<string, Monitor>;
  objects: DeskObject[];
  person: { balls: [Point, Point, number][]; limbs: [Point, Point, number, number][] };
  /** `ambient` fills the shadows, `screens` is how strongly they light the table, `idle` and `others` are their own brightness. */
  light: { lamp: { at: Point; to: Point; power: number; spreadDeg: number; colour: string }; ambient: number; screens: number; idle: number; others: number };
  grain: { cell: number; amount: number };
};

export const layout = file as unknown as Layout;
// "about" is a word for whoever reads the file, not a loop
export const loopNames = () => Object.keys(layout.loops).filter((name) => name !== "about");
export const RAD = Math.PI / 180;
export const formFor = (w: number, h: number): Form => (w < h ? "phone" : "desktop");
export const objectFor = (o: DeskObject, form: Form): DeskObject => (form === "phone" ? { ...o, ...o.phone } : o);

/** The screen's corners in the world: top left, top right, bottom right, bottom left. `inset` moves them in, in metres. */
export function screenCorners(m: Place, inset = 0) {
  const turn = new THREE.Matrix4().makeRotationY(m.ry * RAD).setPosition(...m.at);
  const [x, y] = [m.width / 2 - inset, m.height / 2 - inset];
  return [[-x, y], [x, y], [x, -y], [-x, -y]].map((p) => new THREE.Vector3(p[0], p[1], 0).applyMatrix4(turn));
}

/**
 * The camera for a window of this size. It never tilts: to make room for `words` (the width and height of the
 * name in the corner) the whole picture slides up or down instead, as it does in a lens that shifts.
 */
export function deskCamera(w: number, h: number, words: { width: number; height: number }) {
  const form = formFor(w, h);
  const c = layout.camera;
  const aspect = w / h;
  // every main screen stays framed: a narrower window sees as much from side to side, and more above and below
  const halfTan = form === "phone" ? c.phone.halfWidth / aspect : Math.max(c.desktop.halfHeight, c.desktop.halfWidth / aspect);
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(halfTan)) / RAD, aspect, 0.05, 20);
  camera.position.set(...c.position);
  camera.rotation.x = -c.pitchDownDeg * RAD;
  camera.updateMatrixWorld();
  // the highest point of a monitor's frame beneath the words
  let top = Infinity;
  for (const m of Object.values(layout.monitors)) {
    const [l, r] = screenCorners(m[form], -0.03).map((p) => p.project(camera));
    for (let k = 0; k <= 1; k += 0.05) {
      const x = ((THREE.MathUtils.lerp(l.x, r.x, k) + 1) * w) / 2;
      if (x > -20 && x < words.width + 16) top = Math.min(top, ((1 - THREE.MathUtils.lerp(l.y, r.y, k)) * h) / 2);
    }
  }
  const gap = words.height + 6 - top;
  // on a phone the picture goes as high as the name lets it; elsewhere it only moves if it has to
  const down = top === Infinity ? 0 : form === "phone" ? gap : Math.max(0, gap);
  camera.setViewOffset(w, h, 0, -down, w, h);
  return camera;
}

export const mainOf = (category: string) => Object.keys(layout.monitors).find((k) => layout.monitors[k].category === category && layout.monitors[k].main)!;

const LOOP = 16 / 9;
const within = (centre: number, size: number) => THREE.MathUtils.clamp(centre - size / 2, 0, 1 - size);
/** A part of a part. */
export const partOf = (a: Part, b: Part): Part => [a[0] + b[0] * a[2], a[1] + b[1] * a[3], b[2] * a[2], b[3] * a[3]];

/** What a screen of this shape shows of its loop: it fills the screen, and the subject stays in. */
export function shownOn(place: Place, centre: number): Part {
  const k = place.width / place.height / LOOP;
  return k < 1 ? [within(centre, k), 0, k, 1] : [0, within(0.45, 1 / k), 1, 1 / k];
}

/** What is left of a screen in a window of this shape, once the window is filled: shares of the screen, and of the loop. */
export function closeUp(place: Place, centre: number, aspect: number): { screen: Part; loop: Part } {
  const shown = shownOn(place, centre);
  const k = aspect / (place.width / place.height);
  // a hair less than all of it, so its edge never touches the window's
  const [w, h] = (k < 1 ? [k, 1] : [1, 1 / k]).map((n) => n * 0.992);
  const screen: Part = [within((centre - shown[0]) / shown[2], w), 0.5 - h / 2, w, h];
  return { screen, loop: partOf(shown, screen) };
}

/** Where the film is when its loop has played for `t` seconds, and how fast it runs; a minus is backwards. */
export function filmAt(loop: Loop, t: number) {
  const turn = (2 * Math.PI) / loop.seconds;
  const k = 0.5 - 0.5 * Math.cos(t * turn);
  const z = 1 / (1 + ((loop.zoom ?? 1) - 1) * k);
  return {
    time: loop.from + (loop.to - loop.from) * k,
    speed: (loop.to - loop.from) * 0.5 * turn * Math.sin(t * turn),
    crop: partOf(loop.crop, [(1 - z) / 2, (1 - z) / 2, z, z]),
  };
}

/** The part of any film that a loop of it would show. */
export function cropOf(key: keyof typeof films, monitor: Monitor): Part {
  const loop = layout.loops[monitor.loop];
  if (loop.film === key) return loop.crop;
  const k = (films[key].ratio ?? LOOP) / LOOP;
  return k < 1 ? [0, (1 - k) * 0.24, 1, k] : [(1 - 1 / k) / 2, 0, 1 / k, 1];
}
