"use client";

import { useEffect, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  LinearSRGBColorSpace,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  LinearFilter,
  VideoTexture,
  WebGLRenderer,
  WebGLRenderTarget,
  Texture,
} from "three";
import { cn } from "@/lib/utils";
import { createMedia } from "./corridor-media";
import { buildOutside } from "./corridor-outside";

/**
 * `ratio` is width over height and shapes the screen. `video` is the light copy the walls play,
 * `hd` the one for the opened view, `stills` the frames hung around it.
 */
export type CorridorItem = {
  title: string;
  meta?: string;
  color: string;
  description?: string;
  ratio?: number;
  video?: string;
  hd?: string;
  poster?: string;
  stills?: { src: string; spot: Spot }[];
  /** Width over height of the stills, where it differs from the film. */
  stillRatio?: number;
};

/** Where a still hangs: over the film, under it, or beside it on the same wall. */
export type Spot = "ceiling" | "floor" | "side";

/** x, y, width, height from the top left corner, as shares of the whole. */
type Part = [number, number, number, number];
/**
 * A film on its way in from another screen that it fills: `source` shows the part `crop` of it, and the
 * window is filled by the part `window` of that. It comes down onto its place on the wall, still playing.
 */
export type Carry = {
  index: number;
  source: HTMLVideoElement | HTMLImageElement;
  window: Part;
  /** Where in the film `source` is, or will be this many seconds from now; `speed` is how fast it runs. */
  at: (ahead?: number) => { time: number; speed: number; crop: Part };
  /** Seconds until it is handed over. */
  due: number;
};

export type GalleryCorridorProps = Omit<ComponentProps<"div">, "children"> & {
  items: CorridorItem[];
  /** Called once the rush past the last piece has finished, or the one that `switching` started. */
  onExit?: () => void;
  /** The four colours that run through the long lines, as hex. Read when the items change. */
  palette?: string[];
  /** The piece to begin at. Read when the items change. */
  start?: number;
  onIndex?: (index: number) => void;
  /** True while a piece is open. */
  onOpenChange?: (open: boolean) => void;
  /** Built and ready, but standing still, so that letting go of it costs nothing. */
  hold?: boolean;
  /** Set to rush off into the dark; answer `onExit` with new items and the walk comes out among those. */
  switching?: boolean;
  /** Given while held, so the film can get ready; letting go then starts from it instead of from the far end. */
  carry?: Carry | null;
  /** The carried film fills the window here, exactly as it does on the screen it came from. */
  onCarried?: () => void;
  /** It has come down onto the wall. */
  onSettled?: () => void;
  /** Set to lift the film in front of you off the wall until this part of it fills the window. */
  lifting?: ((index: number) => Part) | null;
  onLifted?: (index: number, source: HTMLVideoElement | HTMLImageElement) => void;
};

type Surface = "floor" | "right" | "ceil" | "left";
type Place = { surface: Surface; s0: number; s1: number; t0: number; t1: number; tc: number; iw: number; ih: number };
type Piece = {
  index: number;
  /** -1 for a film's own screen, otherwise which of its stills this is. */
  still: number;
  place: Place;
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  center: Vector3;
  /** The middles of its two upright edges, on the wall itself. */
  edges: [Vector3, Vector3];
  color: Color;
  on: number;
  onAt: number;
  hover: number;
};

const CELL = 3 / 7;
/** Squares drawn to a cell, each way. Films keep to the cells, so their corners still sit on crossings. */
const FINE = 2;
const COLS = 11;
const ROWS = 9;
const TW = COLS * CELL;
const TH = ROWS * CELL;
const PERIM = 2 * (TW + TH);
const EDGE: Record<Surface, number> = { floor: 0, right: TW, ceil: TW + TH, left: 2 * TW + TH };
/** Grid line the first film is centred on, and how many cells later the next one comes. */
const START = 21;
const SPACING = 29;
/** How quickly the walk answers. It eases in as well as out; lower is slower and softer. */
const PACE = 2.2;
const EYE = 0.12;
const LIGHTS = 24;
const INTRO = 2.3;
/** You arrive looking straight down the middle. Once the corridor has opened you turn to the first film. */
const TURN = { from: 1.75, for: 1.7 };
/** Length of the rush past the last screen, in seconds. */
const WARP = 3;
/** The shorter one between two corridors. */
const SWITCH = 1.5;
const OPEN = 1.05;
/** A film's way down onto the wall from a full window, and back up. */
const SETTLE = 0.95;
const LIFT = 0.6;
const FADE = 0.45;
/** How far it also steps back towards the facing wall, so screens are seen less edge-on. */
const STEP = 0.4;
/** How squarely you face a screen when you stop at it: 1 is head-on, 0 is edge-on. */
const SQUARE = 0.7;
/** What is left of a screen while another one has the floor, and of the stills around the one that does. */
const REST = 0.26;
const STILLS = 0.95;
// which wall each screen hangs on, and how many cells it sits off the even rhythm
const SIDES: Surface[] = ["right", "left", "left", "right", "left", "right", "right", "left", "right", "left"];
const SHIFT = [0, 1, -1, 0, -1, 1, 0, 1, 0, -1];
const THEMES = {
  dark: { bg: "#000000", surf: "#030304", line: "#ffffff", lineA: 0.28, off: "#060607", dark: 1, dim: 0.72 },
  light: { bg: "#ececea", surf: "#f4f4f2", line: "#161616", lineA: 0.34, off: "#e4e4e1", dark: 0, dim: 0.6 },
};

// the shaders write colours straight out, so hex values skip three's linear conversion
const RAW = LinearSRGBColorSpace;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const smooth = (x: number) => x * x * (3 - 2 * x);
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const pad = (n: number) => String(n).padStart(2, "0");

const spine = (t: number, out = new Vector3()) =>
  out.set(5.5 * Math.sin(t * 0.05) + 1.6 * Math.sin(t * 0.12 + 1), 1.3 * Math.sin(t * 0.06 + 0.5), -t);
const bend = (t: number) => -5.5 * 0.0025 * Math.sin(t * 0.05) - 1.6 * 0.0144 * Math.sin(t * 0.12 + 1);

function frameAt(t: number) {
  const tangent = new Vector3(
    0.275 * Math.cos(t * 0.05) + 0.192 * Math.cos(t * 0.12 + 1),
    0.078 * Math.cos(t * 0.06 + 0.5),
    -1,
  ).normalize();
  const up = new Vector3(0, 1, 0).addScaledVector(tangent, -tangent.y).normalize();
  const right = new Vector3().crossVectors(tangent, up).normalize();
  return { center: spine(t), up, right };
}

function onWall(s: number, t: number) {
  const f = frameAt(t);
  const q = ((s % PERIM) + PERIM) % PERIM;
  const [x, y, nx, ny] =
    q < EDGE.right
      ? [-TW / 2 + q, -TH / 2, 0, 1]
      : q < EDGE.ceil
        ? [TW / 2, -TH / 2 + q - EDGE.right, -1, 0]
        : q < EDGE.left
          ? [TW / 2 - (q - EDGE.ceil), TH / 2, 0, -1]
          : [-TW / 2, TH / 2 - (q - EDGE.left), 1, 0];
  return {
    p: f.center.addScaledVector(f.right, x).addScaledVector(f.up, y),
    n: f.right.multiplyScalar(nx).addScaledVector(f.up, ny),
  };
}

/** A stretch of corridor behind one film: it starts on grid line `g0` and covers `cells` whole cells. */
type Bay = { g0: number; cells: number; rows: number; t0: number; length: number; extra: number };

/**
 * Lays the films out on the grid. A film keeps its exact shape, which rarely comes out at a whole
 * number of cells, so the cells beside it are made a touch longer or shorter until it does. That
 * way every corner sits on a crossing and nothing is cropped.
 */
function layOut(ratios: number[]) {
  const bays: Bay[] = [];
  /** Where a grid line lies along the corridor. */
  const lineAt = (g: number) =>
    bays.reduce((t, b) => t + clamp((g - b.g0) / b.cells, 0, 1) * b.extra * CELL, g * CELL);
  ratios.forEach((ratio, i) => {
    const rows = ratio < 1.6 ? 7 : 6;
    const cells = Math.max(1, Math.round(rows * ratio));
    const g0 = START + i * SPACING + SHIFT[i % SHIFT.length] - Math.floor(cells / 2);
    const length = rows * ratio * CELL;
    bays.push({ g0, cells, rows, t0: lineAt(g0), length, extra: rows * ratio - cells });
  });

  /** A rectangle from grid line to grid line: `at` and `across` count round the corridor, `g` and `along` down it. */
  const place = (surface: Surface, at: number, across: number, g: number, along: number): Place => {
    const wall = surface === "left" || surface === "right";
    const s0 = EDGE[surface] + at * CELL;
    const t0 = lineAt(g);
    const t1 = lineAt(g + along);
    const width = across * CELL;
    return { surface, s0, s1: s0 + width, t0, t1, tc: (t0 + t1) / 2, iw: wall ? t1 - t0 : width, ih: wall ? width : t1 - t0 };
  };
  const sideOf = (i: number) => SIDES[i % SIDES.length];
  // the right wall counts up from the floor, the left one down from the ceiling
  const onSide = (i: number, up: number, rows: number, g: number, along: number) =>
    place(sideOf(i), sideOf(i) === "right" ? up : ROWS - rows - up, rows, g, along);

  const film = (i: number) => {
    const b = bays[i];
    return onSide(i, b.rows === 7 ? 1 : 2, b.rows, b.g0, b.cells);
  };
  /** Frames from the same film, hung close round it: on the ceiling, on the floor, and further along its wall. */
  const still = (i: number, spot: Spot, ratio: number) => {
    const b = bays[i];
    // always fewer cells than the film itself, whichever shape it has
    const [across, along] = ratio < 1 ? [2, 4] : ratio < 1.5 ? [4, 3] : [4, 2];
    if (spot === "side") return onSide(i, along === 4 ? 2 + (i % 2) : 3, along, b.g0 + b.cells + 1, across);
    // wide films fill more of the view, so theirs tuck in against the wall
    const inset = b.cells > 5 ? 1 : 2;
    // cells count away from the right wall on the ceiling and towards it on the floor
    const at = (spot === "ceiling") === (sideOf(i) === "right") ? inset : COLS - across - inset;
    const g = b.g0 + Math.max(0, Math.round((b.cells - along) / 2)) + (b.cells > 5 ? 6 : 3);
    return place(spot === "ceiling" ? "ceil" : "floor", at, across, g, along);
  };
  return { bays, film, still };
}

// art uv to wall coordinates, oriented so every piece reads upright from the walkway
function wallST(pl: Place, u: number, v: number): [number, number] {
  const s = (k: number) => pl.s0 + (pl.s1 - pl.s0) * k;
  const t = (k: number) => pl.t0 + (pl.t1 - pl.t0) * k;
  if (pl.surface === "floor") return [s(u), t(v)];
  if (pl.surface === "ceil") return [s(1 - u), t(1 - v)];
  if (pl.surface === "right") return [s(v), t(1 - u)];
  return [s(1 - v), t(u)];
}

function grid(cols: number, rows: number, vertex: (c: number, r: number) => { p: Vector3; n: Vector3; uv: [number, number] }) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c <= cols; c++) {
      const v = vertex(c, r);
      pos.push(v.p.x, v.p.y, v.p.z);
      nrm.push(v.n.x, v.n.y, v.n.z);
      uv.push(...v.uv);
    }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return { pos, nrm, uv, idx };
}

function buildTunnel(length: number) {
  const geo = new BufferGeometry();
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  // it also runs back behind the first film, for those who arrive at speed
  const rows = Math.ceil((length + 26) / 0.3);
  for (const [a, b] of [
    [0, TW],
    [TW, TW + TH],
    [TW + TH, 2 * TW + TH],
    [2 * TW + TH, PERIM],
  ]) {
    const cols = Math.round((b - a) / 0.4);
    const g = grid(cols, rows, (c, r) => {
      const s = a + ((b - a) * c) / cols;
      const t = -26 + r * 0.3;
      // nudge corner vertices inside this side so they take its normal
      const { p, n } = onWall(s + (c === 0 ? 1e-4 : c === cols ? -1e-4 : 0), t);
      return { p, n, uv: [s, t] };
    });
    const base = pos.length / 3;
    pos.push(...g.pos);
    nrm.push(...g.nrm);
    uv.push(...g.uv);
    for (const i of g.idx) idx.push(i + base);
  }
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function buildPanel(pl: Place) {
  const along: number[] = [];
  const g = grid(24, 18, (c, r) => {
    const u = c / 24;
    const v = r / 18;
    const [s, t] = wallST(pl, u, v);
    along.push(t);
    const { p, n } = onWall(s, t);
    return { p, n, uv: [u, v] };
  });
  const geo = new BufferGeometry();
  geo.setAttribute("aT", new Float32BufferAttribute(along, 1));
  geo.setAttribute("position", new Float32BufferAttribute(g.pos, 3));
  geo.setAttribute("aNormal", new Float32BufferAttribute(g.nrm, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(g.uv, 2));
  geo.setIndex(g.idx);
  return geo;
}

// darkness by distance along the corridor. Walls and screens share it, so everything sinks into the
// far end together, and it is complete before the bend can cut an edge into the dark
const HAZE = /* glsl */ `
float haze(float ahead, float warp) {
  float d = max(ahead, 0.0) / (13.0 + 9.0 * warp);
  return exp(-d * d);
}`;

const TUNNEL_VERTEX = /* glsl */ `
uniform vec4 uOpenRect;
uniform float uOpenK;
varying vec2 vST;
varying vec3 vW;
varying float vDepth;
void main() {
  vST = uv;
  vec2 d = uv - (uOpenRect.xy + uOpenRect.zw) * 0.5;
  // the wall round an opened piece gives way a little
  vec3 p = position - normal * uOpenK * 0.6 * exp(-dot(d, d) / 3.5);
  vW = p;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const TUNNEL_FRAGMENT = /* glsl */ `
uniform vec3 uBg;
uniform vec3 uSurf;
uniform vec3 uLine;
uniform float uLineA;
uniform float uDark;
uniform float uCamT;
uniform float uReveal;
uniform float uDim;
uniform vec4 uOpenRect;
uniform float uOpenK;
uniform float uPx;
uniform float uWarp;
uniform float uFlow;
uniform float uCharge;
uniform vec3 uBays[${LIGHTS}]; // start, length, cells gained
uniform float uTime;
uniform vec3 uPalette[4];
uniform vec3 uOpenCol;
uniform vec3 uLP[${LIGHTS}];
uniform vec3 uLC[${LIGHTS}];
varying vec2 vST;
varying vec3 vW;
varying float vDepth;
float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float wander(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
// where a distance along the corridor falls on the grid
float lineOf(float t) {
  float g = t / ${CELL.toFixed(2)};
  for (int i = 0; i < ${LIGHTS}; i++) g -= clamp((t - uBays[i].x) / uBays[i].y, 0.0, 1.0) * uBays[i].z;
  return g * ${FINE.toFixed(1)};
}
// Lightning that keeps to the grid: each bolt runs down the corridor along one line, jumping sideways
// at the crossings. Returns its white-hot core and the glow around it.
vec2 lightning(vec2 g, vec2 q, float from) {
  vec2 lit = vec2(0.0);
  float row = floor(g.y);
  float ring = floor(g.y + 0.5);
  float col = floor(g.x + 0.5);
  for (int i = 0; i < 6; i++) {
    float b = float(i);
    float run = uCharge * (0.8 + 0.4 * hash(b + 0.5)) / 46.0 + b / 6.0;
    float seed = floor(run) * 7.0 + b * 31.0;
    float home = 2.0 + floor(hash(seed) * 72.0);
    // lined up with the camera, so the bolts come along as you walk
    float behind = from - 6.0 + fract(run) * 92.0 - g.y;
    float tail = step(0.0, behind) * exp(-behind * 0.1);
    if (tail < 0.01) continue;
    float here = home + floor(5.0 * wander(row * 0.55 + seed));
    float a = home + floor(5.0 * wander((ring - 1.0) * 0.55 + seed));
    float z = home + floor(5.0 * wander(ring * 0.55 + seed));
    float onRing = step(min(a, z), g.x) * step(g.x, max(a, z)) * step(0.5, abs(a - z));
    float onLine = 1.0 - step(0.5, abs(col - here));
    float flicker = 0.65 + 0.35 * hash(floor(uTime * 18.0) + b * 5.0 + row);
    float near = min(mix(9.0, q.x, onLine), mix(9.0, q.y, onRing));
    lit += vec2(smoothstep(0.08, 0.0, near), exp(-near * 6.0)) * tail * flicker;
  }
  return min(lit, vec2(1.0));
}
// The strip of colour in the long lines: ice, amber, pink, blue, and round again.
vec3 strip(float x) {
  x = fract(x) * 4.0;
  float k = smoothstep(0.0, 1.0, fract(x));
  return x < 1.0 ? mix(uPalette[0], uPalette[1], k) : x < 2.0 ? mix(uPalette[1], uPalette[2], k)
    : x < 3.0 ? mix(uPalette[2], uPalette[3], k) : mix(uPalette[3], uPalette[0], k);
}
${HAZE}
void main() {
  vec2 oc = (uOpenRect.xy + uOpenRect.zw) * 0.5;
  vec2 d = vST - oc;
  vec2 st = oc + d * (1.0 - 0.5 * uOpenK * exp(-dot(d, d) / 5.0));
  vec2 g = vec2(st.x * ${FINE.toFixed(1)} / ${CELL.toFixed(2)}, lineOf(st.y));
  vec2 gx = dFdx(g);
  vec2 gy = dFdy(g);
  // cells crossed per screen pixel, measured the same at every angle
  vec2 fw = max(vec2(length(vec2(gx.x, gy.x)), length(vec2(gx.y, gy.y))), vec2(1e-5));
  vec2 q = abs(fract(g - 0.5) - 0.5);
  vec2 l = clamp(uPx * 0.6 + 0.5 - q / fw, 0.0, 1.0);
  l *= 1.0 - smoothstep(vec2(0.07), vec2(0.22), fw * uPx);
  float cells = max(l.x, l.y);
  float line = cells;

  vec3 glow = vec3(0.0);
  float glowK = 0.0;
  for (int i = 0; i < ${LIGHTS}; i++) {
    vec3 L = uLP[i] - vW;
    float k = exp(-dot(L, L) / 3.2);
    glow += uLC[i] * k;
    glowK += max(uLC[i].r, max(uLC[i].g, uLC[i].b)) * k;
  }
  glowK = min(glowK, 1.0);
  vec3 tint = glow / max(glowK, 1e-3);
  vec3 surf = uSurf + glow * 0.16 * uDark;
  surf = mix(surf, surf * mix(vec3(1.0), tint, 0.5), glowK * 0.35 * (1.0 - uDark));
  vec3 ink = mix(uLine, mix(uLine, tint, 0.75), glowK * mix(0.8, 0.9, uDark));
  float a = mix(uLineA, 1.0, glowK * 0.5);

  vec2 rd = max(uOpenRect.xy - vST, vST - uOpenRect.zw);
  float out_ = max(rd.x, rd.y);
  float inside = step(out_, 0.0);
  float rim = exp(-pow(max(out_, 0.0) * 9.0, 2.0)) * (1.0 - inside * 0.6);
  ink = mix(ink, uOpenCol, rim * uOpenK);
  line = max(line, rim * uOpenK * 0.9);
  surf = mix(surf, mix(surf, uOpenCol, 0.08 + 0.1 * uDark), inside * uOpenK);

  float ahead = vST.y - uCamT;
  float shown = 1.0 - smoothstep(uReveal - 2.5, uReveal, ahead);
  float front = exp(-pow((ahead - uReveal + 1.2) * 0.9, 2.0)) * step(uReveal, 150.0);
  line = line * shown + cells * front * 0.9;
  ink = mix(ink, uLine, front * (1.0 - uDark) * 0.5);
  a = max(a, front);

  // The grid is white. Only the lines that run straight down the corridor take the colour, in one
  // strip along their length: at rest just their far tips, on the move a little more of them.
  float flow = max(uFlow, uWarp);
  float lit = smoothstep(mix(8.0, 0.0, flow), mix(13.0, 5.5, flow), ahead) * l.x / max(cells, 1e-3);
  lit *= mix(0.95, 0.9, flow);
  ink = mix(ink, strip(0.2 + ahead * 0.065 - uCharge * 0.008), lit);
  a = min(1.0, a * (1.0 + mix(0.7, 1.3, flow) * lit));
  vec3 col = mix(surf, ink, line * a);
  vec2 bolt = lightning(g, q, lineOf(uCamT)) * mix(0.8, 1.0, flow) * shown;
  col += vec3(0.62, 0.74, 1.0) * bolt.y * 0.2 + vec3(0.86, 0.92, 1.0) * bolt.x * 0.7;
  // colour carries slightly further into the dark than white does
  col = mix(uBg, col, haze(ahead * (1.0 - 0.32 * lit), uWarp));
  col = mix(col, uBg, uDim);
  gl_FragColor = vec4(col, 1.0);
}`;

const PANEL_VERTEX = /* glsl */ `
attribute vec3 aNormal;
attribute float aT;
uniform float uCamT;
uniform float uWarp;
varying float vHaze;
uniform vec3 uFlatO;
uniform vec3 uFlatX;
uniform vec3 uFlatY;
uniform vec2 uSize;
uniform float uK;
uniform float uHover;
varying vec2 vUv;
varying float vDepth;
varying float vK;
${HAZE}
void main() {
  vUv = uv;
  vHaze = haze(aT - uCamT, uWarp);
  vec3 p = position + aNormal * (0.014 + uHover * 0.05);
  // peel: one edge lets go first and the rest follows
  float k = clamp(uK * 1.45 - uv.x * 0.45, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 f = uFlatO + uFlatX * (uv.x - 0.5) * uSize.x + uFlatY * (uv.y - 0.5) * uSize.y;
  p = mix(p, f, k) + aNormal * sin(k * 3.14159) * 0.55;
  vK = k;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const PANEL_FRAGMENT = /* glsl */ `
uniform float uGen;
uniform float uTime;
uniform float uOn;
uniform float uHover;
uniform float uDim;
uniform float uFocus;
uniform float uShow;
uniform vec2 uSize;
uniform vec4 uCrop;
uniform vec3 uOff;
uniform vec3 uTint;
uniform sampler2D uVid;
uniform float uHasVid;
uniform float uVidAspect;
uniform sampler2D uGuest;
uniform vec4 uGuestCrop;
uniform float uGuestK;
uniform float uPlain;
varying vec2 vUv;
varying float vHaze;
varying float vK;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.02 + 7.1; a *= 0.5; }
  return v;
}

vec3 art(vec2 uv) {
  float t = uTime;
  vec2 p = (uv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
  if (uGen < 0.5) {
    // glow: soft lights wandering in the dark
    vec3 c = vec3(0.02, 0.01, 0.015);
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      vec2 o = vec2(sin(t * 0.23 + k * 2.3) * 0.42, cos(t * 0.19 + k * 1.9) * 0.24);
      c += mix(uTint, vec3(1.0, 0.8, 0.4), k * 0.4) * exp(-dot(p - o, p - o) * 7.0) * 0.9;
    }
    return c + (hash(uv * 700.0 + t) - 0.5) * 0.05;
  }
  if (uGen < 1.5) {
    // marble: warped noise through a colour wheel
    vec2 q = vec2(fbm(p * 2.0 + t * 0.06), fbm(p * 2.0 + 4.0 - t * 0.05));
    float f = fbm(p * 1.6 + q * 2.2 + t * 0.03);
    vec3 wheel = 0.5 + 0.5 * cos(6.283 * (f * 1.3 + q.x * 0.4 + vec3(0.0, 0.33, 0.67)));
    return mix(vec3(0.03), uTint, smoothstep(0.2, 0.8, f)) + wheel * 0.35 * f;
  }
  if (uGen < 2.5) {
    // rain: columns of light sliding down at their own pace
    float cx = floor(uv.x * 40.0);
    float y = fract(hash(vec2(cx, 1.0)) - uv.y - t * (0.05 + hash(vec2(cx, 3.0)) * 0.2));
    float trail = smoothstep(0.2, 1.0, y) * step(0.3 + hash(vec2(cx, 7.0)) * 0.4, y);
    vec3 c = mix(uTint, vec3(1.0, 0.3, 0.85), hash(vec2(cx, 9.0)) * 0.6) * trail + step(0.985, y) * 0.8;
    return c * (0.85 + 0.15 * step(0.5, fract(uv.y * 150.0))) + vec3(0.01, 0.015, 0.03);
  }
  if (uGen < 3.5) {
    // rings: two ripple fields beating against each other
    vec2 a = vec2(sin(t * 0.13) * 0.18, cos(t * 0.1) * 0.12);
    float m = smoothstep(-0.2, 0.2, sin(length(p - a) * 110.0) * sin(length(p + a) * 110.0));
    return mix(vec3(0.02), mix(vec3(0.92), uTint, 0.35), m);
  }
  // contour: drifting height lines of a noise field
  float n = fbm(p * 1.8 + vec2(t * 0.05, 0.0));
  float lit = smoothstep(0.75, 1.0, sin((p.y + n * 0.9) * 70.0 + t * 1.2)) * (0.4 + n);
  return vec3(0.0, 0.02, 0.02) + uTint * lit + vec3(1.0) * pow(lit, 6.0) * 0.6;
}

vec3 screen(vec2 uv) {
  if (uHasVid > 0.5) {
    float k = (uSize.x / uSize.y) / uVidAspect;
    vec2 cover = k > 1.0 ? vec2(1.0, 1.0 / k) : vec2(k, 1.0);
    return texture2D(uVid, (uv - 0.5) * cover + 0.5).rgb;
  }
  // placeholder: the moving art, dimmed, with a play mark on top
  vec3 c = art(uv) * 0.55;
  vec2 p = (uv - 0.5) * uSize;
  float aa = fwidth(p.x) + 1e-4;
  float ring = 1.0 - smoothstep(0.012, 0.012 + aa, abs(length(p) - 0.34));
  float tri = max(-p.x - 0.09, abs(p.y) * 0.866 + p.x * 0.5 - 0.085);
  float play = 1.0 - smoothstep(0.0, aa, tri);
  return mix(c, vec3(0.96), max(ring, play) * 0.9);
}

void main() {
  vec3 own = screen(vUv * uCrop.xy + uCrop.zw);
  if (uGuestK > 0.0) {
    // the picture it came in with, until the film itself has taken over; past its edge there is only its glow
    vec2 g = (vec2(vUv.x, 1.0 - vUv.y) - uGuestCrop.xy) / uGuestCrop.zw;
    vec2 past = max(max(-g, g - 1.0), 0.0) * uGuestCrop.zw;
    vec3 guest = texture2D(uGuest, vec2(clamp(g.x, 0.0, 1.0), 1.0 - clamp(g.y, 0.0, 1.0))).rgb;
    own = mix(own, guest * mix(1.0, 0.25, smoothstep(0.0, 0.1, max(past.x, past.y))), uGuestK);
  }
  vec3 c = own * 0.96 + 0.015;
  vec2 e = min(vUv, 1.0 - vUv) * uSize;
  float edge = min(e.x, e.y);
  c *= 0.9 + 0.1 * smoothstep(0.0, 0.35, edge);
  c = mix(c, uTint, (1.0 - smoothstep(0.0, 0.012, edge)) * (0.35 + uHover * 0.65));
  c += uHover * 0.06;
  c = mix(c, own, uPlain);
  c = mix(uOff, c, uOn);
  // screens are solid, so the grid never shows through: away from you they only get darker
  float light = uFocus * vHaze * (1.0 - uDim);
  float solid = smoothstep(0.0, 0.05, uOn) * uShow * smoothstep(0.01, 0.12, vHaze);
  gl_FragColor = vec4(c * mix(light, 1.0, vK), mix(solid, 1.0, vK));
}`;

/** Lettering on the wall. It is lit and sinks into the dark exactly as its film does. */
const TITLE_VERTEX = /* glsl */ `
attribute vec3 aNormal;
attribute float aT;
uniform float uCamT;
uniform float uWarp;
varying vec2 vUv;
varying float vHaze;
${HAZE}
void main() {
  vUv = uv;
  vHaze = haze(aT - uCamT, uWarp);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + aNormal * 0.01, 1.0);
}`;

const TITLE_FRAGMENT = /* glsl */ `
uniform sampler2D uText;
uniform float uShow;
varying vec2 vUv;
varying float vHaze;
void main() {
  gl_FragColor = texture2D(uText, vUv) * uShow * smoothstep(0.0, 0.3, vHaze);
}`;

/**
 * Sets a title on one line in a box `width` by `height`, in wall units.
 * `right` starts it at the left end of the box, otherwise it finishes at the right end.
 */
function lettering(title: string, width: number, height: number, right: boolean) {
  const RES = 320;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * RES);
  canvas.height = Math.round(height * RES);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  // black round the letters keeps the grid from cutting through them
  g.shadowColor = "#000";
  g.shadowBlur = 0.05 * RES;
  const margin = 0.05 * RES;
  let size = 0.27 * RES;
  const set = () => {
    g.font = `400 ${size}px Outfit, sans-serif`;
    return g.measureText(title).width;
  };
  size *= Math.min(1, (canvas.width - margin * 2) / set());
  const x = right ? margin : canvas.width - margin - set();
  set();
  for (let k = 0; k < 3; k++) g.fillText(title, x, canvas.height / 2 + size * 0.36);
  return canvas;
}

const FADE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FADE_FRAGMENT = /* glsl */ `
uniform sampler2D uTex;
uniform float uUseTex;
uniform vec3 uFrom;
uniform float uA;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(mix(uFrom, texture2D(uTex, vUv).rgb, uUseTex), uA);
}`;

const isDark = (el: Element) => {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return true;
  probe.fillStyle = getComputedStyle(el).color;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return 0.299 * r + 0.587 * g + 0.114 * b > 128;
};

type Api = {
  go: (i: number) => void;
  open: (i: number | null) => void;
  /** Lets go of a held corridor. */
  wake: () => void;
  /** Off into the dark, to come out somewhere else. */
  rush: () => void;
  /** Lifts the film in front of you off the wall until it fills the window. */
  raise: () => void;
  cue: (carry: Carry) => void;
};

// where an opened film sits: centre in clip space (x, y), then the share of width and height it may use
const slotFor = (portrait: boolean, ratio: number) =>
  portrait ? [0, 0.32, 0.9, 0.54] : ratio < 1 ? [-0.3, 0, 0.5, 0.84] : [-0.32, 0, 0.56, 0.74];

/** The player laid over the flattened screen, with the film's words beside it. */
function Detail({ item, size, count }: { item: CorridorItem; size: { w: number; h: number }; count: string }) {
  const player = useRef<HTMLVideoElement>(null);
  const portrait = size.w / size.h < 0.85;
  const ratio = item.ratio ?? 16 / 9;
  const [sx, sy, fw, fh] = slotFor(portrait, ratio);
  const height = Math.min(fh * size.h, (fw * size.w) / ratio);
  const width = height * ratio;
  const left = ((sx + 1) / 2) * size.w - width / 2;
  const top = ((1 - sy) / 2) * size.h - height / 2;
  // slow or data-saving connections get the light copy
  const [src] = useState(() => {
    const net = (navigator as { connection?: { downlink?: number; saveData?: boolean } }).connection;
    const slow = !!net && (net.saveData || (net.downlink ?? 10) < 4);
    return (slow ? item.video : item.hd) ?? item.video;
  });

  // start once the screen has arrived, so nothing is missed while it is still flying over
  useEffect(() => {
    const el = player.current;
    if (!el) return;
    const timer = setTimeout(() => {
      el.play().catch(() => {
        el.muted = true;
        void el.play().catch(() => {});
      });
    }, OPEN * 1000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      {src && (
        <motion.video
          ref={player}
          src={src}
          poster={item.poster}
          controls
          loop
          playsInline
          preload="auto"
          onError={(e) => {
            if (item.video && e.currentTarget.getAttribute("src") !== item.video) e.currentTarget.src = item.video;
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: OPEN, duration: 0.25 }}
          className="absolute bg-black object-contain"
          style={{ left, top, width, height }}
        />
      )}
      <motion.div
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.6, duration: 0.5 }}
        className="absolute flex flex-col gap-3"
        style={
          portrait
            ? { left: "6%", right: "6%", top: top + height + 24 }
            : { left: left + width + size.w * 0.045, right: "4%", top: "50%", translate: "0 -50%" }
        }
      >
        <p className="text-sm font-light tabular-nums opacity-60">{count}</p>
        <h2 className="text-3xl leading-tight font-light text-balance @4xl:text-5xl">{item.title}</h2>
        {item.meta && <p className="text-sm font-light opacity-60">{item.meta}</p>}
        {item.description && <p className="max-w-[46ch] text-base font-light leading-relaxed opacity-80 select-text">{item.description}</p>}
      </motion.div>
    </>
  );
}

const PALETTE = ["#bdd6e6", "#edad5c", "#cc73b3", "#2957f2"];

function GalleryCorridor({
  items,
  onExit,
  palette = PALETTE,
  start = 0,
  onIndex,
  onOpenChange,
  hold = false,
  switching = false,
  carry = null,
  onCarried,
  onSettled,
  lifting = null,
  onLifted,
  className,
  ...props
}: GalleryCorridorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const api = useRef<Api | null>(null);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const given = useRef({ palette, start, onIndex, hold, carry, onCarried, onSettled, lifting, onLifted });
  given.current = { palette, start, onIndex, hold, carry, onCarried, onSettled, lifting, onLifted };
  // These outlive a change of items, so that one corridor can follow another without a stutter.
  const kept = useRef<{ renderer: WebGLRenderer; outside: ReturnType<typeof buildOutside> } | null>(null);
  const retired = useRef<(() => void) | null>(null);
  const walked = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [active, setActive] = useState(0);
  const [opened, setOpened] = useState<number | null>(null);
  const [hovering, setHovering] = useState(false);
  /** The film under a thumb that is running along the index. */
  const [scrub, setScrub] = useState<number | null>(null);
  const n = items.length;

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas || !n) return;

    try {
      if (!kept.current) {
        const made = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
        kept.current = { renderer: made, outside: buildOutside(made) };
      }
    } catch {
      // shortcut: without webgl only the captions and index work, add a flat grid of tiles if that matters
      return;
    }
    const { renderer, outside } = kept.current;
    setLeaving(false);
    setOpened(null);
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scene = new Scene();
    const camera = new PerspectiveCamera(55, 1, 0.05, 140);
    const ray = new Raycaster();

    const plan = layOut(items.map((it) => it.ratio ?? 16 / 9));
    const tunnel = new Mesh(
      buildTunnel(plan.film(n - 1).t1 + 200),
      new ShaderMaterial({
        vertexShader: TUNNEL_VERTEX,
        fragmentShader: TUNNEL_FRAGMENT,
        side: DoubleSide,
        uniforms: {
          uBg: { value: new Color() },
          uSurf: { value: new Color() },
          uLine: { value: new Color() },
          uLineA: { value: 0.6 },
          uDark: { value: 1 },
          uCamT: { value: 0 },
          uReveal: { value: 0 },
          uDim: { value: 0 },
          uOpenRect: { value: new Vector4(-99, -99, -98, -98) },
          uOpenK: { value: 0 },
          uPx: { value: 1 },
          uWarp: { value: 0 },
          uFlow: { value: 0 },
          uCharge: { value: 0 },
          uBays: {
            value: Array.from({ length: LIGHTS }, (_, i) => {
              const b = plan.bays[i];
              return b ? new Vector3(b.t0, b.length, b.extra) : new Vector3(1e6, 1, 0);
            }),
          },
          uTime: { value: 0 },
          uPalette: { value: given.current.palette.map((c) => new Color().setStyle(c, RAW)) },
          uOpenCol: { value: new Color() },
          uLP: { value: Array.from({ length: LIGHTS }, () => new Vector3(0, -999, 0)) },
          uLC: { value: Array.from({ length: LIGHTS }, () => new Vector3()) },
        },
      }),
    );
    tunnel.frustumCulled = false;
    tunnel.renderOrder = -2;
    scene.add(tunnel);
    scene.add(...outside.objects);

    const media = items.map((it) => createMedia(it.poster, it.video));
    const frames = items.map((it) => (it.stills ?? []).map((still) => createMedia(still.src)));
    const blank = new Texture();

    const makePiece = (index: number, still: number): Piece => {
      const ratio = items[index].ratio ?? 16 / 9;
      const place = still < 0 ? plan.film(index) : plan.still(index, items[index].stills![still].spot, items[index].stillRatio ?? ratio);
      const color = new Color().setStyle(items[index].color, RAW);
      const mid = onWall(...wallST(place, 0.5, 0.5));
      const mesh = new Mesh(
        buildPanel(place),
        new ShaderMaterial({
          vertexShader: PANEL_VERTEX,
          fragmentShader: PANEL_FRAGMENT,
          side: DoubleSide,
          transparent: true,
          uniforms: {
            uGen: { value: index % 5 },
            uTime: { value: 0 },
            uOn: { value: 0 },
            uHover: { value: 0 },
            uDim: { value: 0 },
            uFocus: { value: 0 },
            uShow: { value: 1 },
            uCamT: { value: 0 },
            uWarp: { value: 0 },
            uSize: { value: new Vector2(place.iw, place.ih) },
            uCrop: { value: new Vector4(1, 1, 0, 0) },
            uOff: { value: new Color() },
            uTint: { value: color },
            uVid: { value: blank },
            uHasVid: { value: 0 },
            uVidAspect: { value: 16 / 9 },
            uFlatO: { value: new Vector3() },
            uFlatX: { value: new Vector3(1, 0, 0) },
            uFlatY: { value: new Vector3(0, 1, 0) },
            uK: { value: 0 },
            uGuest: { value: blank },
            uGuestCrop: { value: new Vector4(0, 0, 1, 1) },
            uGuestK: { value: 0 },
            uPlain: { value: 0 },
          },
        }),
      );
      mesh.frustumCulled = false;
      mesh.userData.index = index;
      scene.add(mesh);
      return { index, still, place, mesh, edges: [onWall(...wallST(place, 0, 0.5)).p, onWall(...wallST(place, 1, 0.5)).p], center: mid.p.addScaledVector(mid.n, 0.5), color, on: 0, onAt: -1, hover: 0 };
    };
    const pieces = items.map((_, i) => makePiece(i, -1));
    const stills = frames.flatMap((set, i) => set.map((_, k) => makePiece(i, k)));
    const all = [...pieces, ...stills];

    // Where you stand for each screen. Walking up, this is the first spot that faces it squarely
    // enough, or earlier if going closer would push its sides out of view. The corridor bends, so
    // every screen gets its own.
    type Pose = { t: number; look: Vector3; step: Vector2 };
    let poses: Pose[] = [];
    const measurePoses = (fov: number, aspect: number) => {
      const widest = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * aspect) * 0.9;
      poses = pieces.map((pc) => {
        const { tc } = pc.place;
        const out = pc.center.clone().sub(spine(tc));
        const wall = onWall(...wallST(pc.place, 0.5, 0.5));
        for (let back = 9; ; back -= 0.05) {
          const f = frameAt(tc - back);
          const step = new Vector2(out.dot(f.right), out.dot(f.up)).multiplyScalar(-STEP);
          const eye = f.center.addScaledVector(f.up, EYE + step.y).addScaledVector(f.right, step.x);
          const [a, b] = pc.edges.map((e) => e.clone().sub(eye).normalize());
          const square = eye.sub(wall.p).normalize().dot(wall.n) >= SQUARE;
          if (!square && a.angleTo(b) < widest && back > 1.6) continue;
          // look halfway between its two sides as they appear from here, which puts it mid-screen
          const to = a.add(b).normalize();
          const forward = new Vector3().crossVectors(f.up, f.right);
          return { t: tc - back, look: new Vector3(to.dot(f.right), to.dot(f.up), to.dot(forward)), step };
        }
      });
    };

    // Titles are painted on the wall in one fixed spot for every film: right under it, at the end
    // nearest to you, running on past it where the wall is still in view.
    const titles = items.map(() => {
      const mesh = new Mesh(
        new BufferGeometry(),
        new ShaderMaterial({
          vertexShader: TITLE_VERTEX,
          fragmentShader: TITLE_FRAGMENT,
          side: DoubleSide,
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
          uniforms: { uText: { value: blank }, uShow: { value: 0 }, uCamT: { value: 0 }, uWarp: { value: 0 } },
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      return mesh;
    });
    const probe = new PerspectiveCamera();
    const paintTitles = (fov: number) => {
      probe.fov = fov;
      probe.aspect = w / h;
      probe.updateProjectionMatrix();
      // how far past the near side of each film its line can run before it leaves the view
      const reach = pieces.map((pc, i) => {
        const { t, look: to, step } = poses[i];
        const f = frameAt(t);
        probe.position.copy(f.center).addScaledVector(f.up, EYE + step.y).addScaledVector(f.right, step.x);
        const forward = new Vector3().crossVectors(f.up, f.right);
        probe.up.copy(f.up);
        probe.lookAt(
          probe.position.clone().addScaledVector(f.right, to.x).addScaledVector(f.up, to.y).addScaledVector(forward, to.z),
        );
        probe.updateMatrixWorld();
        const onRight = pc.place.surface === "right";
        const edge = onRight ? 1 - 48 / w : 1 - 60 / w;
        const foot = onRight ? pc.place.s0 - 0.4 : pc.place.s1 + 0.4;
        let far = Math.max(-1.2, pc.place.t0 - pc.place.t1 + 1.3);
        while (far < 1.6) {
          const q = onWall(foot, pc.place.t0 - far - 0.05).p.applyMatrix4(probe.matrixWorldInverse);
          if (q.z > -0.2) break;
          q.applyMatrix4(probe.projectionMatrix);
          if (Math.abs(q.x) > edge || q.y < -0.96) break;
          far += 0.05;
        }
        return far;
      });
      pieces.forEach((pc, i) => {
        const { surface, s0, s1, t0, t1 } = pc.place;
        const onRight = surface === "right";
        const film = t1 - t0;
        const width = film > 2.3 ? Math.min(film + reach[i], 2.8) : film + reach[i];
        const height = 0.4;
        const end = t0 - reach[i] + width;
        // the right wall counts up from the floor, the left one down from the ceiling
        const start = onRight ? s0 - height - 0.01 : s1 + 0.01;
        const spot: Place = { ...pc.place, s0: start, s1: start + height, t0: end - width, t1: end, tc: end - width / 2, iw: width, ih: height };
        const mesh = titles[i];
        const map = new CanvasTexture(lettering(items[i].title, width, height, onRight));
        map.premultiplyAlpha = true;
        map.anisotropy = 8;
        (mesh.material.uniforms.uText.value as Texture).dispose();
        mesh.material.uniforms.uText.value = map;
        mesh.geometry.dispose();
        mesh.geometry = buildPanel(spot);
      });
    };

    let w = 1;
    let h = 1;
    let raf = 0;
    let last = 0;
    let visible = true;
    let time = 0;
    let artTime = 0;
    const first = clamp(given.current.start, 0, n - 1);
    let target = first;
    let settled = first;
    let p = first;
    let vel = 0;
    let speed = 0;
    // one corridor after another is entered at speed, its lines still alight
    const rushed = given.current.hold || walked.current;
    walked.current = true;
    let flow = rushed ? 1 : 0;
    let charge = 0;
    let roll = 0;
    let activeIdx = -1;
    let hoverIdx = -1;
    let openIdx: number | null = null;
    let shown = 0;
    let openT = 0;
    let openDir = 0;
    let fade = 0;
    let snapI = 0;
    // the scroll gesture under way: when it last moved, how far it has gone, whether it has had its
    // step, when and which way that was, and its weakest and latest push since
    const scroll = { at: -1e9, sum: 0, spent: false, stepped: 0, dir: 0, low: Infinity, last: 0 };
    let dimK = THEMES.dark.dim;
    let dark = true;
    let exitT = -1;
    let exited = false;
    let passing = false;
    let leftAt = 0;
    let endedAt = -1;
    let past = 0;
    let pastTimer = 0;
    // the film that is coming down onto the wall or lifting off it: `k` is 1 while it fills the window
    const lift = { index: -1, k: 0, dir: 0, guest: 0, texture: null as Texture | null, told: false, arrived: false, held: false };
    const pointer = new Vector2();
    const look = new Vector2();
    const bx = new Vector3();
    const by = new Vector3();
    const bz = new Vector3();
    const tmp = new Vector3();
    const gaze = new Vector3();
    const ahead = new Vector3();
    const side = new Vector3();
    // 1 for the screen you are at, 0 for any other; halfway between two, neither holds the view
    const focusOf = (i: number) => {
      if (!trip) return smooth(clamp(1 - Math.abs(i - p) / 0.62, 0, 1));
      if (i === target) return smooth(clamp((trip.k - 0.6) / 0.35, 0, 1));
      return i === trip.from ? trip.was * (1 - smooth(clamp(trip.k / 0.25, 0, 1))) : 0;
    };
    let lastView: Part = [0, 0, 1, 1];
    const within = (a: Part, b: Part): Part => [a[0] + b[0] * a[2], a[1] + b[1] * a[3], b[2] * a[2], b[3] * a[3]];
    const ZERO = new Vector2();
    // A jump further than the next film. It runs straight down the corridor, eyes ahead, and only the
    // film it is going to gets a look. `speed` is what the walk was doing when it was asked for.
    let trip: { from: number; was: number; t: number; speed: number; look: Vector3; step: Vector2; k: number; time: number } | null = null;
    const gone = { t: 0, speed: 0, look: new Vector3(0, 0, 1), step: new Vector2() };

    const snaps = [0, 1].map(() => new WebGLRenderTarget(1, 1, { samples: 4 }));
    const fadeQuad = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: FADE_VERTEX,
        fragmentShader: FADE_FRAGMENT,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: { uTex: { value: snaps[0].texture }, uUseTex: { value: 1 }, uFrom: { value: new Color() }, uA: { value: 0 } },
      }),
    );
    fadeQuad.frustumCulled = false;
    const fadeScene = new Scene().add(fadeQuad);
    const fadeCam = new OrthographicCamera();
    const fu = fadeQuad.material.uniforms;

    const draw = (into: WebGLRenderTarget | null) => {
      renderer.setRenderTarget(into);
      renderer.render(scene, camera);
      if (fade > 0) {
        fu.uA.value = smooth(fade);
        renderer.autoClear = false;
        renderer.render(fadeScene, fadeCam);
        renderer.autoClear = true;
      }
      renderer.setRenderTarget(null);
    };

    // reduced motion never moves through space: it freezes the frame on screen and cross-fades to the change
    const cut = (fn: () => void) => {
      if (!motionQuery.matches) return fn();
      const into = snaps[1 - snapI];
      draw(into);
      snapI = 1 - snapI;
      fu.uTex.value = into.texture;
      fu.uUseTex.value = 1;
      fade = 1;
      fn();
    };

    // Scrolling never drags the view about. A gesture is worth one whole step, either way, so the
    // wobble of a finger lifting or a trackpad's rebound cannot turn the walk round. One step may
    // wait its turn while the last is still being walked; `ahead` is how early it can be asked for.
    const step = (dir: number, ahead: number) => {
      const next = settled + dir;
      if (next < 0 || next > n - 1 || (next - p) * dir > ahead) return false;
      go(next);
      return true;
    };
    const leave = (on = false) => {
      if (exitT >= 0 || !exitRef.current) return;
      exitT = 0;
      passing = on;
      setHover(-1);
      setLeaving(true);
    };
    // Scrolling on past the last piece leaves the corridor. The last piece has to have been on
    // screen for a moment first, so one long flick does not skip straight through it.
    const pushPast = (amount: number, needed: number) => {
      if (endedAt < 0 || time - endedAt < 0.5 || amount <= 0) return;
      past += amount;
      clearTimeout(pastTimer);
      pastTimer = window.setTimeout(() => (past = 0), 600);
      if (past >= needed) leave();
    };
    const go = (i: number, jump = false) => {
      const to = clamp(i, 0, n - 1);
      if (to === settled) return;
      const from = trip ? target : clamp(Math.round(p), 0, n - 1);
      if (!motionQuery.matches && (trip || (jump && Math.abs(to - p) > 1.05))) {
        const far = Math.abs(poses[to].t - gone.t) / (SPACING * CELL);
        trip = { from, was: focusOf(from), t: gone.t, speed: gone.speed, look: gone.look.clone(), step: gone.step.clone(), k: 0, time: Math.min(3.4, 1.7 + far * 0.2) };
        p = to;
        speed = 0;
      }
      settled = target = to;
    };
    const open = (i: number | null) => {
      if (i !== null) go(i, true);
      setOpened(i);
      setHover(-1);
      cut(() => {
        if (i !== null && openIdx !== null && i !== shown) openT = 0;
        if (i !== null) shown = i;
        openIdx = i;
        openDir = i === null ? -1 : 1;
        if (motionQuery.matches) {
          openT = i === null ? 0 : 1;
          openDir = 0;
        }
      });
    };
    const wake = () => {
      time = 0;
      lift.held = false;
      const c = given.current.carry;
      if (c && !motionQuery.matches) {
        p = target = settled = c.index;
        trip = null;
        flow = speed = 0;
        // the one it comes down to is lit already; the others flicker on as the corridor opens up
        for (const pc of all) pc.onAt = pc.still < 0 && pc.index === c.index ? -99 : -1;
        pieces[c.index].onAt = 0;
        lift.texture?.dispose();
        lift.texture = c.source instanceof HTMLVideoElement ? new VideoTexture(c.source) : new Texture(c.source);
        lift.texture.minFilter = LinearFilter;
        lift.texture.generateMipmaps = false;
        lift.texture.needsUpdate = true;
        Object.assign(lift, { index: c.index, k: 1, dir: 0, guest: 1, told: false, arrived: true });
      } else Object.assign(lift, { k: 0, dir: 0, guest: 0 });
      run();
    };
    const raise = () => {
      // from wherever it is, if it was still on its way down
      if (lift.k === 0) lift.index = trip ? target : clamp(Math.round(p), 0, n - 1);
      lift.dir = 1;
      lift.told = false;
      // its picture stands still from here on, so none of its own cuts can fall into the move
      lift.held = true;
      if (openIdx !== null) open(null);
      setHover(-1);
    };
    const cue = (c: Carry) => media[c.index]?.cue(c.at(c.due).time);
    api.current = { go: (i) => openIdx === null && exitT < 0 && go(i, true), open, wake, rush: () => leave(true), raise, cue };
    if (given.current.carry) cue(given.current.carry);

    const setHover = (i: number) => {
      if (i === hoverIdx) return;
      hoverIdx = i;
      setHovering(i >= 0);
    };

    const syncTheme = () => {
      dark = isDark(root);
      const t = dark ? THEMES.dark : THEMES.light;
      dimK = t.dim;
      fu.uFrom.value.setStyle(t.bg, RAW);
      renderer.setClearColor(t.bg, 1);
      const u = tunnel.material.uniforms;
      u.uBg.value.setStyle(t.bg, RAW);
      u.uSurf.value.setStyle(t.surf, RAW);
      u.uLine.value.setStyle(t.line, RAW);
      u.uLineA.value = t.lineA;
      u.uDark.value = t.dark;
      for (const pc of all) {
        pc.mesh.material.uniforms.uOff.value.setStyle(t.off, RAW);
      }
    };

    const flicker = (pc: Piece, seed: number) => {
      if (pc.onAt < 0 || time < pc.onAt) return 0;
      const age = time - pc.onAt;
      if (motionQuery.matches || age > 0.5) return 1;
      return hash(Math.floor(age * 26) + seed) > 0.45 ? 0.35 + age * 1.3 : 0.05;
    };

    const tick = (now: number) => {
      raf = given.current.hold ? 0 : requestAnimationFrame(tick);
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      time += dt;
      const still = motionQuery.matches;
      if (!still) artTime += dt;

      fade = Math.max(0, fade - dt / FADE);

      const prev = p;
      if (still) {
        if (p !== settled) cut(() => (p = settled));
        speed = 0;
      } else {
        // a critically damped spring: gathers pace, then settles, with no jolt at either end
        const off = p - target;
        const pull = (speed + PACE * off) * dt;
        const fade = Math.exp(-PACE * dt);
        speed = (speed - PACE * pull) * fade;
        p = target + (off + pull) * fade;
      }
      if (!trip) vel += ((p - prev) / Math.max(dt, 1e-4) - vel) * (1 - Math.exp(-dt * 6));
      const nearest = clamp(Math.round(p), 0, n - 1);
      if (nearest !== activeIdx) {
        setActive((activeIdx = nearest));
        given.current.onIndex?.(nearest);
      }

      if (trip && (trip.k += dt / trip.time) >= 1) trip = null;
      if (p > n - 1.05 && !trip) {
        if (endedAt < 0) endedAt = time;
      } else endedAt = -1;
      if (exitT >= 0) {
        exitT = still ? 1 : Math.min(1, exitT + dt / (passing ? SWITCH : WARP));
        if (exitT === 1 && !exited) {
          exited = true;
          leftAt = time;
          if (!passing || still) exitRef.current?.();
        }
      }
      const warp = Math.max(0, exitT);
      const post = exited ? (time - leftAt) * (passing ? 2.4 : 1) : 0;
      if (passing && post > 1.3) {
        passing = false;
        exitRef.current?.();
      }
      if (lift.dir) {
        lift.k = clamp(lift.k + (lift.dir * dt) / (lift.dir > 0 ? LIFT : SETTLE), 0, 1);
        if (lift.k === 0) {
          lift.dir = 0;
          given.current.onSettled?.();
        }
      }
      const up = easeInOut(lift.k);
      // with a film in hand you are there from the start, and the corridor opens up behind it
      const intro = still || lift.arrived ? 1 : clamp(time / INTRO, 0, 1);
      const grown = lift.arrived ? clamp((time - 0.15) / 1.5, 0, 1) : intro;
      const reveal = still ? 999 : 1 + Math.pow(exited ? clamp(1 - post / 1.3, 0, 1) : grown, 2.2) * 150;
      if (openDir) {
        openT = clamp(openT + (openDir * dt) / OPEN, 0, 1);
        if (openT === 0 || openT === 1) openDir = 0;
      }
      const ob = easeInOut(openT);

      // camera: trails the walk, starts a little back and glides in during the intro
      const from = clamp(Math.floor(p), 0, n - 1);
      const here = poses[from];
      const next = poses[Math.min(from + 1, n - 1)];
      const frac = clamp(p - from, 0, 1);
      let walk = here.t + (next.t - here.t) * frac;
      if (trip) {
        // one curve from wherever you were, at the speed you had, to a standstill at the film
        const k = trip.k;
        const run = k * k * k * (k * (k * 6 - 15) + 10);
        const carry = k - k * k * k * (k * (k * 3 - 8) + 6);
        walk = trip.t + (poses[target].t - trip.t) * run + trip.speed * trip.time * carry;
      }
      if (dt > 0) {
        gone.speed = (walk - gone.t) / dt;
        if (trip) vel += (gone.speed / (SPACING * CELL) - vel) * (1 - Math.exp(-dt * 6));
      }
      gone.t = walk;
      const camT = walk - (rushed ? (1 - intro) ** 3 * 22 : (1 - easeInOut(intro)) * 3.2) + Math.pow(warp, 2.6) * 120 + (1 - Math.exp(-post * 2.5)) * 18;
      const fr = frameAt(camT);
      camera.position.copy(fr.center).addScaledVector(fr.up, EYE);
      const portrait = w / h < 0.85;
      look.lerp(still ? ZERO : pointer, 1 - Math.exp(-dt * 3));
      // the view pans from one screen to the next in a single slow sweep, opening up to the corridor halfway
      const turned = still || lift.arrived ? 1 : easeInOut(clamp((time - TURN.from) / TURN.for, 0, 1));
      const attend = (1 - smooth(clamp(warp * 2.5, 0, 1))) * turned;
      const sweep = frac * frac * frac * (frac * (frac * 6 - 15) + 10);
      let open = Math.sin(Math.PI * frac) ** 2 * 0.7;
      side.lerpVectors(here.look, next.look, sweep);
      let stepX = here.step.x + (next.step.x - here.step.x) * sweep;
      let stepY = here.step.y + (next.step.y - here.step.y) * sweep;
      if (trip) {
        const { look: to, step } = poses[target];
        const away = trip.k < 0.45;
        side.copy(away ? trip.look : to);
        stepX = away ? trip.step.x : step.x;
        stepY = away ? trip.step.y : step.y;
        open = away ? smooth(clamp(trip.k / 0.3, 0, 1)) : 1 - smooth(clamp((trip.k - 0.55) / 0.45, 0, 1));
      }
      const ownStep = 1 - open * 0.7;
      spine(camT + 8, ahead).sub(camera.position).normalize();
      gaze.crossVectors(fr.up, fr.right).multiplyScalar(side.z).addScaledVector(fr.right, side.x).addScaledVector(fr.up, side.y);
      gaze.normalize().lerp(ahead, Math.max(open, 1 - attend)).normalize();
      gone.look.set(gaze.dot(fr.right), gaze.dot(fr.up), gaze.dot(tmp.crossVectors(fr.up, fr.right)));
      gone.step.set(stepX * ownStep, stepY * ownStep);
      camera.position.addScaledVector(fr.right, gone.step.x * attend).addScaledVector(fr.up, gone.step.y * attend);
      gaze.multiplyScalar(8).add(camera.position);
      tmp.copy(gaze).addScaledVector(fr.right, look.x * 0.35).addScaledVector(fr.up, look.y * 0.25);
      camera.up.copy(fr.up);
      camera.lookAt(tmp);
      const lean2 = still ? 0 : clamp(bend(camT + 4) * 6, -0.05, 0.05) + clamp(-vel * 0.006, -0.025, 0.025);
      roll += (lean2 - roll) * (1 - Math.exp(-dt * 2.5));
      camera.rotateZ(roll);
      const fov = baseFov() + (still ? 0 : clamp(Math.abs(vel) * 2.2, 0, 7) + warp * warp * 34 + (rushed ? (1 - intro) ** 3 * 30 : 0));
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      bx.setFromMatrixColumn(camera.matrixWorld, 0);
      by.setFromMatrixColumn(camera.matrixWorld, 1);
      bz.setFromMatrixColumn(camera.matrixWorld, 2);
      const tan = Math.tan((camera.fov * Math.PI) / 360);

      const tu = tunnel.material.uniforms;
      all.forEach((pc, k) => {
        const u = pc.mesh.material.uniforms;
        if (pc.onAt < 0 && reveal > pc.place.tc - camT + 1)
          pc.onAt = time + (still ? 0 : (pc.still < 0 ? 0.12 : 0.2) + hash(pc.index + (pc.still + 1) * 40) * 0.45);
        pc.on = Math.min(1, flicker(pc, pc.index * 13 + (pc.still + 1) * 17));
        pc.hover += ((hoverIdx === pc.index && openIdx === null ? 1 : 0) - pc.hover) * (1 - Math.exp(-dt * 10));
        const isOpen = pc.still < 0 && pc.index === shown && openT > 0;
        const lifted = pc.still < 0 && pc.index === lift.index && lift.k > 0;
        if (isOpen || lifted) {
          const { iw, ih } = pc.place;
          const [sx, sy, fw, fh] = slotFor(portrait, iw / ih);
          const dist = Math.max(ih / (2 * tan * fh), iw / (2 * tan * camera.aspect * fw));
          u.uFlatO.value
            .copy(camera.position)
            .addScaledVector(bz, -dist)
            .addScaledVector(bx, sx * dist * tan * camera.aspect)
            .addScaledVector(by, sy * dist * tan);
          // held square to the camera, so the player laid over it lines up exactly
          u.uFlatX.value.copy(bx);
          u.uFlatY.value.copy(by);
          const own = media[pc.index].source();
          const guest = lift.guest > 0 ? given.current.carry : null;
          const view = lifted ? (guest ? within(guest.at().crop, guest.window) : given.current.lifting?.(pc.index)) ?? lastView : null;
          if (view && (own || guest)) {
            lastView = view;
            // held so that this part of it fills the window to the edges
            const far = camera.position.distanceTo(pc.center);
            const [vw, vh] = [2 * far * tan * camera.aspect, 2 * far * tan];
            const [wide, high] = [vw / view[2], vh / view[3]];
            // an open one is on its way from where it was held
            const share = isOpen ? up : 1;
            tmp.copy(camera.position)
              .addScaledVector(bz, -far)
              .addScaledVector(bx, (0.5 - view[0] - view[2] / 2) * wide)
              .addScaledVector(by, (view[1] + view[3] / 2 - 0.5) * high);
            u.uFlatO.value.lerp(tmp, share);
            u.uFlatX.value.multiplyScalar(1 + (wide / iw - 1) * share);
            u.uFlatY.value.multiplyScalar(1 + (high / ih - 1) * share);
          }
        }
        u.uK.value = 1 - (1 - (isOpen ? ob : 0)) * (1 - (lifted ? up : 0));
        u.uPlain.value = lifted ? smooth(up) : 0;
        u.uGuestK.value = lifted || lift.index === pc.index ? lift.guest : 0;
        if (u.uGuestK.value > 0 && pc.still < 0 && given.current.carry) {
          u.uGuest.value = lift.texture;
          u.uGuestCrop.value.fromArray(given.current.carry.at().crop);
        }
        if (pc.still >= 0) u.uGuestK.value = 0;
        u.uOn.value = Math.max(pc.on, u.uK.value);
        u.uHover.value = pc.hover;
        u.uTime.value = artTime + pc.index * 7.3;
        const focus = focusOf(pc.index);
        // on the way out the last screen goes too
        u.uFocus.value = (REST + (1 - REST) * focus) * (pc.still < 0 ? 1 : STILLS);
        u.uCamT.value = camT;
        u.uWarp.value = smooth(clamp(warp * 2.2, 0, 1));
        u.uShow.value = 1 - smooth(clamp(warp * 4, 0, 1));
        u.uDim.value = isOpen || lifted ? 0 : ob * (dimK + 0.08);
        const frame = (pc.still < 0 ? media[pc.index] : frames[pc.index][pc.still]).current();
        u.uHasVid.value = frame ? 1 : 0;
        if (frame) {
          u.uVid.value = frame.texture;
          u.uVidAspect.value = frame.aspect;
        }
        pc.mesh.renderOrder = isOpen || lifted ? 2 : 0;
        pc.mesh.material.depthTest = !(isOpen || lifted);
        if (pc.still < 0 && k < LIGHTS) {
          tu.uLP.value[k].copy(pc.center);
          const glow = focus * pc.on * (1 - (isOpen ? ob : 0)) * (0.8 + pc.hover * 0.6) * (dark ? 1 : 0.9);
          tu.uLC.value[k].set(pc.color.r, pc.color.g, pc.color.b).multiplyScalar(glow);
        }
      });
      titles.forEach((mesh, i) => {
        const u = mesh.material.uniforms;
        // like its film, a title waits dimly on the wall until you get there
        u.uShow.value = (0.16 + 0.84 * focusOf(i)) * clamp(pieces[i].on * 2, 0, 1) * (1 - ob) * (1 - smooth(clamp(lift.k * 1.6, 0, 1))) * (1 - smooth(clamp(warp * 4, 0, 1)));
        u.uCamT.value = camT;
        u.uWarp.value = smooth(clamp(warp * 2.2, 0, 1));
      });
      const sp = pieces[shown].place;
      tu.uOpenK.value = openT > 0 ? ob : 0;
      tu.uOpenRect.value.set(sp.s0, sp.t0, sp.s1, sp.t1);
      tu.uOpenCol.value.copy(pieces[shown].color);
      tu.uCamT.value = camT;
      tu.uReveal.value = reveal;
      tu.uDim.value = ob * dimK;
      tu.uWarp.value = smooth(clamp(warp * 2.2, 0, 1));
      // the current in the lines runs faster and brighter while you walk
      flow += ((still ? 0 : clamp(Math.abs(vel) * 1.8, 0, 1)) - flow) * (1 - Math.exp(-dt * 4));
      if (!still) charge += dt * (9 + 16 * Math.max(flow, warp));
      tu.uFlow.value = flow;
      tu.uCharge.value = charge;
      tu.uTime.value = artTime;
      tu.uPx.value = renderer.getPixelRatio();
      outside.uniforms.uPx.value = renderer.getPixelRatio();
      outside.uniforms.uTime.value = artTime;
      outside.uniforms.uCamT.value = camT;
      outside.uniforms.uRush.value = warp * warp;
      outside.uniforms.uBlur.value = smooth(clamp(warp * 2.5, 0, 1));
      outside.uniforms.uFade.value = clamp(intro * 1.6 - 0.4, 0, 1) * (1 - ob * 0.8) * clamp(1 - post, 0, 1);
      // only the screen beside you plays; an opened film plays in the player instead
      media.forEach((m, i) => {
        if (openIdx === null && Math.abs(i - p) < 0.7 && !still && exitT < 0 && !given.current.hold && !lift.held) m.play();
        else m.pause();
      });
      // the film itself takes over from the picture it came in with, at the same moment and the same pace
      const c = given.current.carry;
      if (lift.guest > 0 && c) {
        const own = media[lift.index];
        const now = c.at();
        // a film that comes late takes over wherever it is, once it is on the wall
        if (lift.guest < 1 || own.isAt(now.time) || (lift.k === 0 && own.ready())) lift.guest = Math.max(0, lift.guest - dt / 0.35);
        own.rate(lift.guest > 0 ? clamp(now.speed, 0.1, 1) : 1);
        if (lift.guest === 0) {
          lift.texture?.dispose();
          lift.texture = null;
        }
      }
      draw(null);
      if (lift.k === 1 && !lift.told) {
        lift.told = true;
        if (lift.dir > 0) {
          lift.dir = 0;
          const source = media[lift.index].source();
          given.current.onLifted?.(lift.index, lift.guest > 0.5 && c ? c.source : source);
        } else {
          lift.dir = -1;
          given.current.onCarried?.();
        }
      }
      retired.current?.();
      retired.current = null;
    };

    const run = () => {
      cancelAnimationFrame(raf);
      if (!visible) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const baseFov = () => (w / h < 0.85 ? 70 : 62);
    const resize = () => {
      w = Math.max(1, root.clientWidth);
      h = Math.max(1, root.clientHeight);
      setSize({ w, h });
      renderer.setPixelRatio(clamp(window.devicePixelRatio || 1, 1.5, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      measurePoses(baseFov(), camera.aspect);
      paintTitles(baseFov());
      camera.updateProjectionMatrix();
      const size = renderer.getDrawingBufferSize(new Vector2());
      for (const snap of snaps) snap.setSize(size.x, size.y);
    };

    const pick = (x: number, y: number) => {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(new Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), camera);
      const hit = ray
        .intersectObjects(all.filter((pc) => pc.on > 0.5 && focusOf(pc.index) > 0.3).map((pc) => pc.mesh), false)
        .find((i) => i.distance < 26);
      return hit ? (hit.object.userData.index as number) : -1;
    };

    const onWheel = (e: WheelEvent) => {
      if (openIdx !== null || exitT >= 0) return e.preventDefault();
      e.preventDefault();
      const delta = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 16 : 1);
      const push = Math.abs(delta);
      if (!push) return;
      // A trackpad coasts on, ever weaker, after the fingers have left it. Once a gesture has had its
      // step, only a pause, a harder push or the even clicks of a mouse wheel count as scrolling again.
      const now = e.timeStamp;
      const harder = push > scroll.low * 1.5 + 6 || (push >= 80 && push === scroll.last);
      if (now - scroll.at > 160 || (scroll.spent && harder && now - scroll.stepped > 250)) {
        scroll.spent = false;
        scroll.sum = 0;
      }
      scroll.at = now;
      scroll.last = push;
      scroll.low = Math.min(scroll.low, push);
      if (scroll.spent && Math.sign(delta) === scroll.dir) return;
      if (scroll.sum * delta < 0) scroll.sum = 0;
      scroll.sum += delta;
      // past the last piece the scroll counts towards leaving
      if (settled === n - 1 && delta > 0) return pushPast(delta, 240);
      if (Math.abs(scroll.sum) >= 30 && step(Math.sign(scroll.sum), 1.6)) {
        scroll.dir = Math.sign(scroll.sum);
        scroll.spent = true;
        scroll.stepped = now;
        scroll.low = Infinity;
        scroll.sum = 0;
      }
    };

    const drag = { id: -1, y: 0, moved: false, dragged: false, spent: false };
    const onDown = (e: PointerEvent) => {
      drag.id = e.pointerId;
      drag.y = e.clientY;
      drag.moved = drag.dragged = drag.spent = false;
    };
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      // the view leans towards a mouse; a finger only swipes
      if (e.pointerType === "mouse") pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1));
      if (drag.id === e.pointerId && e.buttons) {
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.abs(dy) > 5) {
          drag.moved = true;
          canvas.setPointerCapture(e.pointerId);
        }
        if (!drag.moved || drag.spent || openIdx !== null || exitT >= 0) return;
        if (settled === n - 1 && dy < 0) {
          if (dy <= -90) pushPast(90, 90);
        } else if (Math.abs(dy) >= 24) drag.spent = step(-Math.sign(dy), 2);
        return;
      }
      if (e.pointerType === "mouse" && openIdx === null) setHover(pick(e.clientX, e.clientY));
    };
    const onUp = (e: PointerEvent) => {
      if (drag.id !== e.pointerId) return;
      drag.id = -1;
      drag.dragged = drag.moved;
    };
    const onClick = (e: MouseEvent) => {
      if (drag.dragged) return;
      if (exitT >= 0) return;
      if (openIdx !== null) return open(null);
      const i = pick(e.clientX, e.clientY);
      if (i >= 0) open(i);
    };
    const onLeave = () => {
      pointer.set(0, 0);
      setHover(-1);
    };

    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      // the player keeps its own arrow keys and space
      if (e.target instanceof HTMLVideoElement && k !== "Escape") return;
      if (exitT >= 0) return;
      if (openIdx !== null) {
        if (k === "Escape") open(null);
        else if (k === "ArrowRight" || k === "ArrowDown") open((openIdx + 1) % n);
        else if (k === "ArrowLeft" || k === "ArrowUp") open((openIdx - 1 + n) % n);
        else return;
      } else if (["ArrowDown", "ArrowRight", "PageDown"].includes(k)) settled === n - 1 ? leave() : go(settled + 1);
      else if (["ArrowUp", "ArrowLeft", "PageUp"].includes(k)) go(settled - 1);
      else if (k === "Home") go(0, true);
      else if (k === "End") go(n - 1, true);
      else if ((k === "Enter" || k === " ") && e.target === root) open(settled);
      else return;
      e.preventDefault();
    };

    const themeObserver = new MutationObserver(syncTheme);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(root);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      run();
    });
    intersection.observe(root);
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("click", onClick);
    syncTheme();
    resize();
    // the font may land after the first coat
    let left = false;
    document.fonts.load("400 40px Outfit").then(() => !left && paintTitles(baseFov()));
    if (motionQuery.matches) {
      // arrive by fading up from the background
      fu.uUseTex.value = 0;
      fade = 1;
    }
    run();
    // while it is held, a look now and then hands the pictures that have come in to the graphics card
    const looks = given.current.hold ? [700, 1600, 3000].map((ms) => window.setTimeout(() => given.current.hold && run(), ms)) : [];

    return () => {
      looks.forEach(clearTimeout);
      cancelAnimationFrame(raf);
      api.current = null;
      themeObserver.disconnect();
      resizeObserver.disconnect();
      intersection.disconnect();
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("keydown", onKey);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
      left = true;
      clearTimeout(pastTimer);
      for (const m of [...media, ...frames.flat()]) m.pause();
      // thrown away only after the next corridor has been drawn: until then it keeps the shaders alive
      retired.current = () => {
        for (const m of titles) m.material.uniforms.uText.value.dispose();
        for (const m of [...media, ...frames.flat()]) m.dispose();
        blank.dispose();
        lift.texture?.dispose();
        for (const snap of snaps) snap.dispose();
        for (const m of [tunnel, fadeQuad, ...titles, ...all.map((pc) => pc.mesh)]) {
          m.geometry.dispose();
          m.material.dispose();
        }
      };
    };
  }, [items, n]);

  // comes after the effect above, so on the way out it runs last
  useEffect(
    () => () => {
      retired.current?.();
      retired.current = null;
      walked.current = false;
      if (!kept.current) return;
      const { renderer, outside } = kept.current;
      kept.current = null;
      outside.dispose();
      for (const o of outside.objects) {
        o.geometry.dispose();
        o.material.dispose();
      }
      renderer.dispose();
    },
    [],
  );

  const openRef = useRef(onOpenChange);
  openRef.current = onOpenChange;
  useEffect(() => openRef.current?.(opened !== null), [opened]);
  useEffect(() => {
    if (!hold) api.current?.wake();
  }, [hold]);
  useEffect(() => {
    if (switching) api.current?.rush();
  }, [switching]);
  useEffect(() => {
    if (carry) api.current?.cue(carry);
  }, [carry]);
  useEffect(() => {
    if (lifting) api.current?.raise();
  }, [lifting]);

  const shown = opened ?? active;
  const item = items[shown];
  if (!item) return null;

  const under = (e: ReactPointerEvent<HTMLOListElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const edge = parseFloat(getComputedStyle(e.currentTarget).paddingTop);
    return clamp(Math.floor(((e.clientY - box.top - edge) / (box.height - edge * 2)) * n), 0, n - 1);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={rootRef}
        data-slot="gallery-corridor"
        tabIndex={0}
        role="group"
        aria-roledescription="carousel"
        aria-label={`A corridor of ${n} pieces. Scroll, drag or use the arrow keys to walk, Enter to open the one in front of you.`}
        className={cn(
          "group/corridor @container relative isolate overflow-hidden text-foreground outline-none select-none touch-none focus-visible:ring-2 focus-visible:ring-ring",
          hovering && "cursor-pointer",
          className,
        )}
        {...props}
      >
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 block size-full" />

        {/* the lettering is part of the scene; this says it to screen readers */}
        <div aria-live="polite" className="sr-only">
          <p>
            {pad(shown + 1)} / {pad(n)}
          </p>
          <h2>{item.title}</h2>
          {item.meta && <p>{item.meta}</p>}
        </div>

        <ol
          aria-label="Pieces"
          // without a cursor there is no hover: a thumb runs along the lines, and letting go takes you there
          onPointerDown={(e) => {
            if (e.pointerType === "mouse") return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setScrub(under(e));
          }}
          onPointerMove={(e) => scrub !== null && setScrub(under(e))}
          onPointerUp={(e) => {
            if (scrub === null) return;
            api.current?.go(under(e));
            setScrub(null);
          }}
          onPointerCancel={() => setScrub(null)}
          className={cn(
            "absolute top-1/2 left-0 z-10 flex -translate-y-1/2 flex-col py-4 transition-opacity duration-300",
            opened !== null && "pointer-events-none opacity-0",
            leaving && "pointer-events-none opacity-0",
          )}
        >
          {items.map((it, i) => (
            <li key={i}>
              <button
                type="button"
                aria-label={it.title}
                aria-current={i === active ? "true" : undefined}
                onClick={() => api.current?.go(i)}
                className="group relative flex h-5 w-14 cursor-pointer items-center pl-3 text-left outline-none @lg:pl-6"
              >
                <span
                  className={cn(
                    "h-px bg-current transition-[width,opacity] duration-300 motion-reduce:transition-opacity",
                    scrub !== null
                      ? ["w-9 opacity-100", "w-6 opacity-70", "w-4 opacity-50"][Math.abs(i - scrub)] ?? "w-3 opacity-40"
                      : i === active ? "w-6 opacity-100 @lg:w-8" : "w-3 opacity-40 group-hover:w-5 group-hover:opacity-100 group-focus-visible:w-5 group-focus-visible:opacity-100",
                  )}
                />
                <span
                  className={cn(
                    "pointer-events-none absolute top-1/2 left-full flex origin-left -translate-y-1/2 scale-95 flex-col gap-2 opacity-0 transition-[opacity,scale] duration-200 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100",
                    scrub === i && "ml-5 scale-100 opacity-100",
                  )}
                >
                  {it.poster && (
                    <img
                      src={it.poster}
                      alt=""
                      className="w-auto max-w-none rounded-md shadow-[0_8px_40px_rgb(0_0_0/0.8)]"
                      style={{ height: (it.ratio ?? 16 / 9) < 1 ? 168 : 112, aspectRatio: it.ratio ?? 16 / 9 }}
                    />
                  )}
                  <span className="text-sm font-light whitespace-nowrap [text-shadow:0_0_10px_#000,0_0_4px_#000]">{it.title}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>

        {shown === n - 1 && opened === null && !leaving && (
          <p className="pointer-events-none absolute inset-x-0 top-6 text-center text-xs opacity-70">Keep scrolling to continue</p>
        )}

        {opened !== null && items[opened] && (
          <Detail key={opened} item={items[opened]} size={size} count={`${pad(opened + 1)} / ${pad(n)}`} />
        )}

        <AnimatePresence>
          {opened !== null && (
            <motion.button
              type="button"
              onClick={() => api.current?.open(null)}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.3, delay: 0.2 }}
              className="absolute top-3 right-3 rounded-full border border-current/20 bg-background/40 px-3 py-1 text-xs font-light backdrop-blur-md @lg:top-6 @lg:right-6 @lg:px-4 @lg:py-1.5 @lg:text-sm"
            >
              Close
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

export { GalleryCorridor };
