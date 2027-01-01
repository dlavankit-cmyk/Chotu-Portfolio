import * as THREE from "three";
import file from "@/content/desk-layout.json";

export type Form = "desktop" | "phone";
export type Place = { at: [number, number, number]; ry: number; width: number; height: number };
export type Monitor = { category: string; main: boolean } & Record<Form, Place>;
type Spot = { at: [number, number]; ry?: number; hidden?: boolean };
/** A box (`size`) or a round thing (`r`, `h`) until its real model exists. `phone` holds what differs there. */
export type DeskObject = { name: string; size?: [number, number, number]; r?: number; h?: number; phone?: Partial<Spot> } & Spot;
type Point = [number, number, number];
export type Layout = {
  name: string;
  role: string;
  categories: { id: string; label: string }[];
  camera: { position: Point; pitchDownDeg: number; desktop: { halfHeight: number; halfWidth: number }; phone: { halfWidth: number } };
  table: { width: number; frontZ: number; backZ: number; thickness: number };
  wall: { z: number; height: number; posts: number[]; rails: number[]; cables: [number, number][][] };
  monitors: Record<string, Monitor>;
  objects: DeskObject[];
  person: { balls: [Point, Point, number][]; limbs: [Point, Point, number, number][] };
  light: { lamp: { at: Point; to: Point; power: number; spreadDeg: number } };
  grain: { cell: number; amount: number };
};

export const layout = file as unknown as Layout;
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
