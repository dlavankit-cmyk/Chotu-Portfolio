import * as THREE from "three";
import { layout, objectFor, RAD, type Form } from "../layout";

/** A footprint on the table with the heights it takes up. */
type Solid = { name: string; kind: "object" | "screen" | "person"; low: number; high: number; round?: { x: number; z: number; r: number }; box?: [number, number][] };

const corners = (x: number, z: number, w: number, d: number, ry: number): [number, number][] => {
  const [c, s] = [Math.cos(ry * RAD), Math.sin(ry * RAD)];
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};

function solids(form: Form): Solid[] {
  const list: Solid[] = [];
  for (const each of layout.objects) {
    const o = objectFor(each, form);
    if (o.hidden) continue;
    const k = o.scale ?? 1;
    const [x, z] = o.at;
    const high = (o.size ? o.size[1] : o.h!) * k;
    list.push({ name: o.name, kind: "object", low: 0, high, ...(o.size ? { box: corners(x, z, o.size[0] * k, o.size[2] * k, o.ry ?? 0) } : { round: { x, z, r: o.r! * k } }) });
  }
  for (const [name, m] of Object.entries(layout.monitors)) {
    const p = m[form];
    list.push({ name, kind: "screen", low: p.at[1] - p.height / 2, high: p.at[1] + p.height / 2, box: corners(p.at[0], p.at[2], p.width + 0.024, 0.035, p.ry) });
  }
  // his arms, as a row of short stretches
  for (const [a, b, ra, rb] of layout.person.limbs)
    for (let k = 0; k <= 1; k += 0.125) {
      const at = a.map((v, i) => v + (b[i] - v) * k);
      const r = ra + (rb - ra) * k;
      list.push({ name: "him", kind: "person", low: at[1] - r, high: at[1] + r, round: { x: at[0], z: at[2], r } });
    }
  return list;
}

const nearest = (box: [number, number][], x: number, z: number) =>
  Math.min(...box.map(([ax, az], i) => {
    const [bx, bz] = box[(i + 1) % 4];
    const k = THREE.MathUtils.clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    return Math.hypot(ax + (bx - ax) * k - x, az + (bz - az) * k - z);
  }));
const inside = (box: [number, number][], x: number, z: number) => {
  const side = box.map(([ax, az], i) => (box[(i + 1) % 4][0] - ax) * (z - az) - (box[(i + 1) % 4][1] - az) * (x - ax));
  return side.every((v) => v >= 0) || side.every((v) => v <= 0);
};

function touch(a: Solid, b: Solid) {
  // a hair of room, so things may stand right next to each other
  if (a.high < b.low + 0.001 || b.high < a.low + 0.001) return false;
  if (a.round && b.round) return Math.hypot(a.round.x - b.round.x, a.round.z - b.round.z) < a.round.r + b.round.r - 0.001;
  if (a.round) [a, b] = [b, a];
  if (b.round) return inside(a.box!, b.round.x, b.round.z) || nearest(a.box!, b.round.x, b.round.z) < b.round.r - 0.001;
  // two boxes are apart if there is a line along one of their sides between them
  for (const box of [a.box!, b.box!])
    for (let i = 0; i < 2; i++) {
      const [nx, nz] = [box[i + 1][1] - box[i][1], box[i][0] - box[i + 1][0]];
      const span = (o: [number, number][]) => o.map(([x, z]) => x * nx + z * nz);
      const [p, q] = [span(a.box!), span(b.box!)];
      const gap = 0.001 * Math.hypot(nx, nz);
      if (Math.max(...p) < Math.min(...q) + gap || Math.max(...q) < Math.min(...p) + gap) return false;
    }
  return true;
}

const called = (s: Solid) => (s.kind === "screen" ? `the ${spoken(s.name)} screen` : s.name);
export const spoken = (name: string) => name.replace(/([A-Z])/g, " $1").toLowerCase();

/** What is inside what. Screens may touch each other; they are hung that way. */
export function overlaps(form: Form) {
  const all = solids(form);
  const found = new Map<string, { text: string; names: string[] }>();
  all.forEach((a, i) => {
    if (a.kind !== "object") return;
    all.forEach((b, j) => {
      if ((b.kind === "object" && j <= i) || i === j || !touch(a, b)) return;
      found.set(`${i}/${b.name}`, { text: `${a.name} runs into ${called(b)}`, names: [a.name, b.name] });
    });
    // and nothing hangs over the edge of the table
    const { table } = layout;
    const pts = a.box ?? [[a.round!.x, a.round!.z - a.round!.r], [a.round!.x, a.round!.z + a.round!.r]];
    if (pts.some(([x, z]) => Math.abs(x) > table.width / 2 || z > table.frontZ || z < table.backZ)) found.set(`${i}/edge`, { text: `${a.name} hangs over the edge of the table`, names: [a.name] });
  });
  return [...found.values()];
}

/** Which screens something stands in front of, seen from the chair, and what it is. */
export function blocked(renderer: THREE.WebGLRenderer, world: THREE.Scene, camera: THREE.PerspectiveCamera, aspect: number) {
  const names = Object.keys(layout.monitors);
  const [w, h] = aspect > 1 ? [960, Math.round(960 / aspect)] : [Math.round(960 * aspect), 960];
  const target = new THREE.WebGLRenderTarget(w, h);
  const ids: string[] = [""];
  const swap = new Map<THREE.Mesh, THREE.Material>();
  const made = new Map<string, THREE.MeshBasicMaterial>();
  world.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    swap.set(o, o.material);
    if (!made.has(o.name)) {
      made.set(o.name, new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(ids.length / 255, 0, 0) }));
      ids.push(o.name);
    }
    o.material = made.get(o.name);
  });
  const look = (only: boolean) => {
    for (const mesh of swap.keys()) mesh.visible = !only || names.includes(mesh.name);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 1);
    renderer.clear();
    renderer.render(world, camera);
    const px = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
    return px;
  };
  const shadows = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  const alone = look(true);
  const all = look(false);
  renderer.shadowMap.autoUpdate = shadows;
  for (const [mesh, material] of swap) {
    mesh.visible = true;
    mesh.material = material;
  }
  for (const m of made.values()) m.dispose();
  renderer.setRenderTarget(null);
  target.dispose();

  const size = new Map<number, number>();
  const by = new Map<string, number>();
  for (let i = 0; i < alone.length; i += 4) {
    const screen = alone[i];
    if (!screen) continue;
    size.set(screen, (size.get(screen) ?? 0) + 1);
    const front = ids[all[i]];
    if (all[i] !== screen && !front.startsWith(ids[screen])) by.set(`${screen}/${front}`, (by.get(`${screen}/${front}`) ?? 0) + 1);
  }
  return [...by].flatMap(([key, n]) => {
    const [screen, front] = [Number(key.split("/")[0]), key.slice(key.indexOf("/") + 1)];
    const share = (100 * n) / size.get(screen)!;
    const who = front === "person" ? "he" : front.endsWith(" body") ? `the ${spoken(front.slice(0, -5))} screen` : front;
    return share < 0.5 ? [] : [{ text: `${who} blocks ${Math.max(1, Math.round(share))}% of the ${spoken(ids[screen])} screen`, names: [front, ids[screen]] }];
  });
}
