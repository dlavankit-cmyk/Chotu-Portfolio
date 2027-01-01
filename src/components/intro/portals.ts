import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LinearSRGBColorSpace,
  LineSegments,
  Mesh,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type Object3D,
} from "three";
import { createMedia } from "@/components/ui/corridor-media";

/**
 * Night, a wide floor, and a doorway for every tunnel. One lamp hangs out of sight above. Its light
 * comes apart into colours on the way down, and where it lands is the only thing that lights the place.
 */

/** A doorway's opening, and how high its steps lift it. */
const DOOR = { w: 1.15, h: 2.5, sill: 0.48 };
const STEPS = 3;
/** How deep the room behind a doorway looks. */
const DEEP = 1.7;
const RAW = LinearSRGBColorSpace;

export type PortalView = {
  /** Seconds since the last frame. */
  dt: number;
  /** 0: far off, with only the chosen doorway in sight. 1: standing in front of them all. */
  near: number;
  /** How far down the light has come, 0 to 1. */
  fall: number;
  /** Seconds since it reached the floor, or below 0. */
  landed: number;
  /** The way in: 0 standing here, 1 through the doorway. */
  enter: number;
  look: { x: number; y: number };
};

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (x: number) => x * x * (3 - 2 * x);
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// what everything here shares: where the light comes from, where it lands, and how strong it is
const LIGHT = /* glsl */ `
uniform vec3 uS;
uniform vec3 uT;
uniform float uPower;
uniform float uSpread;
uniform float uWide;
// across the beam, from its lower edge (-1) to its upper one (1)
vec3 spectrum(float x) {
  vec3 c = mix(vec3(0.03, 0.02, 0.14), vec3(0.05, 0.11, 0.44), smoothstep(-1.0, -0.72, x));
  c = mix(c, vec3(0.04, 0.34, 0.36), smoothstep(-0.72, -0.46, x));
  c = mix(c, vec3(0.28, 0.52, 0.10), smoothstep(-0.46, -0.24, x));
  c = mix(c, vec3(0.98, 0.72, 0.12), smoothstep(-0.24, 0.02, x));
  c = mix(c, vec3(1.0, 0.42, 0.06), smoothstep(0.02, 0.26, x));
  c = mix(c, vec3(0.82, 0.11, 0.07), smoothstep(0.26, 0.52, x));
  c = mix(c, vec3(0.30, 0.03, 0.20), smoothstep(0.52, 0.82, x));
  return c * smoothstep(-1.0, -0.66, x) * (1.0 - smoothstep(0.6, 1.0, x));
}
// what reaches a point near where the beam comes down
vec3 landing(vec3 w) {
  vec2 d = (w.xz - uT.xz - vec2(0.0, 1.1)) / (vec2(2.7, 2.1) * uWide * max(uSpread, 0.01));
  return spectrum(clamp((w.x - uT.x) / (uWide * 2.6) + 0.08, -0.62, 0.66)) * exp(-dot(d, d)) * uPower;
}
// the night behind it all, with the light caught in the haze along the horizon
vec3 night(vec3 dir) {
  float up = max(dir.y, 0.0);
  vec3 c = mix(vec3(0.010, 0.026, 0.042), vec3(0.003, 0.006, 0.012), smoothstep(0.0, 0.5, up));
  vec2 t = normalize(uT.xz - cameraPosition.xz);
  vec2 f = normalize(dir.xz);
  float a = f.x * -t.y + f.y * t.x;
  c += spectrum(clamp(a * 1.7 + 0.1, -0.7, 0.72)) * exp(-up * 9.0) * exp(-a * a * 5.0) * 0.34 * uPower;
  return c;
}`;

const WORLD_VERTEX = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vW;
${LIGHT}
void main() {
  gl_FragColor = vec4(night(normalize(vW - cameraPosition)), 1.0);
}`;

const floorFragment = (doors: number) => /* glsl */ `
varying vec3 vW;
uniform vec4 uDoor[${doors}]; // x, z, sine and cosine of its turn
uniform vec3 uTint[${doors}];
uniform float uLit[${doors}];
${LIGHT}
void main() {
  vec3 to = vW - cameraPosition;
  float far = length(to);
  vec3 col = vec3(0.006, 0.010, 0.017);
  vec3 lit = landing(vec3(vW.x, 0.0, vW.z));
  // a few lines, and only where there is light to see them by
  vec2 g = vW.xz / 0.9;
  vec2 fw = max(fwidth(g), vec2(1e-4));
  vec2 l = clamp(1.1 - abs(fract(g - 0.5) - 0.5) / fw, 0.0, 1.0) * (1.0 - smoothstep(vec2(0.15), vec2(0.5), fw));
  float line = max(l.x, l.y);
  col += lit * 0.42 + lit * line * 0.5 + vec3(0.10, 0.15, 0.2) * line * 0.10 * exp(-far * 0.05);
  // light falls out of each doorway onto the floor in front of it
  for (int i = 0; i < ${doors}; i++) {
    vec2 d = vW.xz - uDoor[i].xy;
    vec2 p = vec2(d.x * uDoor[i].w - d.y * uDoor[i].z, d.x * uDoor[i].z + d.y * uDoor[i].w);
    float z = max(p.y, 0.0);
    float across = p.x / (0.55 + 0.34 * z);
    col += uTint[i] * uLit[i] * step(0.0, p.y) * exp(-across * across * across * across) * exp(-z * 0.62) * 0.3;
  }
  col = mix(col, night(vec3(to.x, 0.0, to.z) / far), smoothstep(9.0, 46.0, far));
  gl_FragColor = vec4(col, 1.0);
}`;

const SOLID_FRAGMENT = /* glsl */ `
varying vec3 vW;
uniform vec3 uBase;
uniform float uOwn;
${LIGHT}
void main() {
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 to = vW - cameraPosition;
  float far = length(to);
  float face = 0.42 + 0.58 * max(dot(n, normalize(uS - vW)), 0.0);
  vec3 col = uBase * (0.55 + 0.45 * n.y) + landing(vec3(vW.x, 0.0, vW.z)) * face * 0.5 + uBase * uOwn;
  col = mix(col, night(vec3(to.x, 0.0, to.z) / far), smoothstep(12.0, 60.0, far));
  gl_FragColor = vec4(col, 1.0);
}`;

const LINE_FRAGMENT = /* glsl */ `
varying vec3 vW;
uniform vec3 uInk;
uniform float uOwn;
${LIGHT}
void main() {
  gl_FragColor = vec4(uInk * uOwn + landing(vec3(vW.x, 0.0, vW.z)) * 0.8, 1.0);
}`;

const BEAM_VERTEX = /* glsl */ `
varying vec2 vB;
varying vec3 vW;
${LIGHT}
void main() {
  float a = (position.y + 0.5) * 1.2;
  vec2 along = normalize(uT.xy - uS.xy);
  float width = uWide * mix(0.8, 1.35, a);
  vec3 w = mix(uS, uT, a);
  w.xy += vec2(-along.y, along.x) * position.x * width;
  vB = vec2(position.x, a);
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const BEAM_FRAGMENT = /* glsl */ `
uniform float uFall;
uniform float uTime;
varying vec2 vB;
varying vec3 vW;
${LIGHT}
float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float soft(float x) { float i = floor(x); float f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  // the front of the light, on its way down
  float head = uFall * 1.45;
  float on = 1.0 - smoothstep(head - 0.24, head, vB.y);
  float shafts = 0.88 + 0.12 * soft(vB.x * 9.0 + uTime * 0.12) + 0.06 * soft(vB.x * 23.0 - uTime * 0.2);
  vec3 c = spectrum(vB.x) * shafts * on * mix(0.72, 1.0, vB.y) * smoothstep(-0.02, 0.5, vW.y);
  gl_FragColor = vec4(c * (0.55 + 0.3 * uPower), 1.0);
}`;

/** Each doorway looks into a short stretch of its own tunnel, with its first film at the end of it. */
const ROOM_VERTEX = /* glsl */ `
varying vec3 vP;
varying vec3 vEye;
void main() {
  vP = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const ROOM_FRAGMENT = /* glsl */ `
varying vec3 vP;
varying vec3 vEye;
uniform sampler2D uFilm;
uniform float uAspect;
uniform float uHas;
uniform float uLit;
uniform float uSeen;
uniform vec3 uTint;
uniform vec3 uTint2;
void main() {
  vec3 d = normalize(vP - vEye);
  vec2 half_ = vec2(${(DOOR.w / 2).toFixed(3)}, ${(DOOR.h / 2).toFixed(3)});
  vec2 side = (sign(d.xy) * half_ - vP.xy) / d.xy;
  float back = -${DEEP.toFixed(2)} / d.z;
  float t = min(back, min(side.x, side.y));
  vec3 q = vP + d * t;
  vec3 c;
  if (t == back) {
    vec2 uv = q.xy / (half_ * 2.0) + 0.5;
    float k = (half_.x / half_.y) / uAspect;
    vec2 cover = k > 1.0 ? vec2(1.0, 1.0 / k) : vec2(k, 1.0);
    c = uHas > 0.5 ? texture2D(uFilm, (uv - 0.5) * cover + 0.5).rgb : uTint * 0.1;
    c *= 0.4 + 0.6 * uLit;
  } else {
    float deep = -q.z / ${DEEP.toFixed(2)};
    vec2 g = vec2(-q.z, side.x < side.y ? q.y : q.x) / 0.23;
    vec2 fw = max(fwidth(g), vec2(1e-4));
    vec2 l = clamp(1.1 - abs(fract(g - 0.5) - 0.5) / fw, 0.0, 1.0) * (1.0 - smoothstep(vec2(0.12), vec2(0.4), fw));
    c = vec3(0.008, 0.011, 0.016) + mix(uTint, uTint2, deep) * (max(l.x, l.y) * 0.5 + 0.07 * deep) * (0.2 + 0.8 * uLit);
  }
  gl_FragColor = vec4(c * uSeen, 1.0);
}`;

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute float aSeed;
uniform float uPx;
uniform float uTime;
varying float vA;
varying float vBig;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPx;
  vBig = step(6.0, aSize);
  vA = 0.55 + 0.45 * sin(uTime * (0.5 + aSeed) + aSeed * 40.0);
}`;

const STAR_FRAGMENT = /* glsl */ `
uniform float uSky;
varying float vA;
varying float vBig;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  vec2 a = abs(p);
  // the big ones have four long points
  float cross_ = (exp(-a.x * 34.0) * (1.0 - smoothstep(0.1, 1.0, a.y)) + exp(-a.y * 34.0) * (1.0 - smoothstep(0.1, 0.7, a.x))) * 0.75 + exp(-r * 9.0);
  float dot_ = smoothstep(1.0, 0.2, r);
  vec3 c = mix(vec3(0.72, 0.8, 0.95) * dot_ * 0.75, vec3(1.0, 0.78, 0.42) * cross_, vBig);
  gl_FragColor = vec4(c * vA * uSky, 1.0);
}`;

export function createPortals(canvas: HTMLCanvasElement, tunnels: { palette: string[]; item: { poster?: string; video?: string } }[]) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const count = tunnels.length;
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.05, 200);
  const trash: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(it: T) => (trash.push(it), it);

  const shared = {
    uS: { value: new Vector3() },
    uT: { value: new Vector3() },
    uPower: { value: 0 },
    uSpread: { value: 0 },
    uWide: { value: 1 },
    uFall: { value: 0 },
    uTime: { value: 0 },
    uSky: { value: 0 },
    uPx: { value: 1 },
  };
  const material = (vertexShader: string, fragmentShader: string, own: object = {}, more: object = {}) =>
    keep(new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, ...own }, ...more }));
  const glowing = { transparent: true, blending: AdditiveBlending, depthWrite: false };
  const add = <T extends Object3D>(it: T, to: Object3D = scene) => {
    it.frustumCulled = false;
    to.add(it);
    return it;
  };

  const sky = add(new Mesh(keep(new SphereGeometry(90, 24, 16)), material(WORLD_VERTEX, SKY_FRAGMENT, {}, { side: BackSide, depthWrite: false })));
  sky.renderOrder = -3;
  const places = Array.from({ length: count }, () => new Vector4());
  const lits = Array.from({ length: count }, () => 0);
  const floor = add(
    new Mesh(
      keep(new PlaneGeometry(160, 90)),
      material(WORLD_VERTEX, floorFragment(count), {
        uDoor: { value: places },
        uTint: { value: tunnels.map((it) => new Color().setStyle(it.palette[1], RAW)) },
        uLit: { value: lits },
      }),
    ),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -25;

  const beam = add(new Mesh(keep(new PlaneGeometry(2, 1, 1, 24)), material(BEAM_VERTEX, BEAM_FRAGMENT, {}, { ...glowing, side: 2 })));
  beam.renderOrder = 2;

  const behindLines = { side: 2, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };

  // doorways: a thin frame, the room behind it, and steps up to it
  const box = keep(new BoxGeometry(1, 1, 1));
  const boxEdges = keep(new EdgesGeometry(box));
  const stone = material(WORLD_VERTEX, SOLID_FRAGMENT, { uBase: { value: new Color(0.02, 0.026, 0.038) }, uOwn: { value: 0 } }, behindLines);
  const stoneLine = material(WORLD_VERTEX, LINE_FRAGMENT, { uInk: { value: new Color(0.1, 0.13, 0.17) }, uOwn: { value: 1 } }, glowing);
  const blank = keep(new Texture());
  const doors = tunnels.map(({ palette, item }) => {
    const group = new Group();
    scene.add(group);
    const rim = { uInk: { value: new Color(1, 0.8, 0.55) }, uOwn: { value: 0 } };
    const frame = material(WORLD_VERTEX, LINE_FRAGMENT, rim);
    const bar = (w: number, h: number, x: number, y: number) => {
      const m = add(new Mesh(box, frame), group);
      m.scale.set(w, h, 0.1);
      m.position.set(x, DOOR.sill + y, 0);
    };
    const B = 0.035;
    bar(B, DOOR.h + B * 2, -DOOR.w / 2 - B / 2, DOOR.h / 2);
    bar(B, DOOR.h + B * 2, DOOR.w / 2 + B / 2, DOOR.h / 2);
    bar(DOOR.w, B, 0, DOOR.h + B / 2);
    bar(DOOR.w, B, 0, -B / 2);
    for (let i = 0; i < STEPS; i++) {
      const h = (DOOR.sill / STEPS) * (STEPS - i) - B * (i === 0 ? 1 : 0);
      for (const it of [new Mesh(box, stone), new LineSegments(boxEdges, stoneLine)]) {
        add(it, group);
        it.scale.set(DOOR.w + 0.3 + i * 0.16, h, 0.34);
        it.position.set(0, h / 2, 0.06 + i * 0.32);
      }
    }
    const own = {
      uFilm: { value: blank },
      uAspect: { value: 1 },
      uHas: { value: 0 },
      uLit: { value: 0 },
      uSeen: { value: 0 },
      uTint: { value: new Color().setStyle(palette[1], RAW) },
      uTint2: { value: new Color().setStyle(palette[3], RAW) },
    };
    const room = add(new Mesh(keep(new PlaneGeometry(DOOR.w, DOOR.h)), material(ROOM_VERTEX, ROOM_FRAGMENT, own)), group);
    room.position.y = DOOR.sill + DOOR.h / 2;
    return { group, room, rim, own, media: createMedia(item.poster, item.video), middle: new Vector3(), out: new Vector3(), turn: 0 };
  });

  // low hills on the horizon, folded rather than round
  const hill = (seed: number) => {
    const [nx, nz] = [7, 4];
    const at = (i: number, k: number) => {
      const u = (i / nx) * 2 - 1;
      const v = (k / nz) * 2 - 1;
      const edge = Math.max(0, 1 - u * u) * Math.max(0, 1 - v * v);
      const inner = edge > 0 ? 1 : 0;
      return [u + (hash(seed + i * 3 + k * 17) - 0.5) * 0.22 * inner, edge * (0.25 + hash(seed + i * 7 + k * 31)) * 1.1, v];
    };
    const faces: number[] = [];
    const lines: number[] = [];
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const [a, b, c, d] = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)];
        faces.push(...a, ...d, ...b, ...b, ...d, ...c);
        lines.push(...a, ...b, ...a, ...d);
      }
    const geo = (list: number[]) => keep(new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(list), 3)));
    const group = new Group();
    add(new Mesh(geo(faces), hillSkin), group);
    add(new LineSegments(geo(lines), hillLine), group);
    scene.add(group);
    return group;
  };
  const hillSkin = material(WORLD_VERTEX, SOLID_FRAGMENT, { uBase: { value: new Color(0.012, 0.018, 0.028) }, uOwn: { value: 0 } }, behindLines);
  const hillLine = material(WORLD_VERTEX, LINE_FRAGMENT, { uInk: { value: new Color(0.34, 0.24, 0.16) }, uOwn: { value: 0.6 } }, glowing);
  // middle across and how wide, as shares of the view, then height and distance behind the doorways
  const hills = [
    { it: hill(3), x: -0.86, w: 0.34, h: 1.5, z: -9 },
    { it: hill(11), x: 0.8, w: 0.42, h: 2, z: -8 },
    { it: hill(23), x: 0.22, w: 0.2, h: 0.9, z: -14 },
  ];

  // a few wire solids adrift in the sky
  const wire = material(WORLD_VERTEX, LINE_FRAGMENT, { uInk: { value: new Color(0.95, 0.56, 0.26) }, uOwn: { value: 0 } }, glowing);
  const drifting = [
    { shape: new BoxGeometry(1, 1, 1), x: 0.74, y: 0.5, z: -6, size: 0.085 },
    { shape: new OctahedronGeometry(0.8), x: 0.55, y: 0.06, z: -4, size: 0.1 },
    { shape: new IcosahedronGeometry(0.75), x: -0.8, y: 0.12, z: -5, size: 0.08 },
    { shape: new OctahedronGeometry(0.7), x: -0.5, y: 0.66, z: -9, size: 0.055 },
  ].map(({ shape, ...rest }, i) => {
    const it = add(new LineSegments(keep(new EdgesGeometry(shape)), wire));
    shape.dispose();
    it.rotation.set(hash(i) * 3, hash(i + 5) * 3, 0);
    return { it, ...rest };
  });

  const STARS = 380;
  const SPARKS = [[-0.78, 0.38, 34], [-0.7, -0.12, 26], [0.7, 0.78, 32], [0.4, 0.36, 16], [-0.34, 0.86, 16], [0.9, 0.24, 18]];
  const starPos = new BufferAttribute(new Float32Array((STARS + SPARKS.length) * 3), 3);
  const starGeo = keep(new BufferGeometry());
  starGeo.setAttribute("position", starPos);
  const each = (f: (i: number) => number) => new BufferAttribute(new Float32Array(STARS + SPARKS.length).map((_, i) => f(i)), 1);
  starGeo.setAttribute("aSize", each((i) => (i < STARS ? 1.1 + hash(i * 3) ** 4 * 2.2 : SPARKS[i - STARS][2])));
  starGeo.setAttribute("aSeed", each((i) => hash(i + 0.5)));
  const stars = add(new Points(starGeo, material(STAR_VERTEX, STAR_FRAGMENT, {}, glowing)));
  stars.renderOrder = -2;

  // ---- standing in front of it
  let w = 1;
  let h = 1;
  let tan = 0.36;
  let shift = 0;
  const rest = new Vector3();
  const start = new Vector3();
  let startShift = 0;
  let picked = 0;
  const at = new Vector2();
  const speed = new Vector2();
  const v = new Vector3();
  const eye = new Vector3();
  const from = new Vector3();

  const aim = (pos: Vector3, yaw: number, lens: number) => {
    camera.position.copy(pos);
    camera.rotation.set(0, yaw, 0);
    camera.updateProjectionMatrix();
    // the picture is moved up or down on the film rather than the camera tipped, so uprights stay upright
    camera.projectionMatrix.elements[9] = -lens;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
  };
  const onScreen = (p: Vector3) => {
    p.project(camera);
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
  };
  // it comes down behind the whole row, so it never cuts across a doorway
  const landsAt = (i: number) => new Vector2(doors[i].group.position.x, Math.min(...doors.map((d) => d.group.position.z)) - 0.5);

  /** `foot` is where on the screen the doorways stand, in pixels from the top. */
  const resize = (width: number, height: number, foot: number) => {
    w = width;
    h = height;
    const tall = w / h < 0.85;
    const gap = tall ? 1.58 : 2.05;
    const half = (count - 1) / 2;
    doors.forEach((door, i) => {
      const k = i - half;
      const out = Math.abs(k) / half;
      // the outer ones stand a little forward and turn in
      door.group.position.set(k * gap, 0, (out - 1) * (tall ? 1.3 : 1.7));
      door.turn = -k * (tall ? 0.1 : 0.17);
      door.group.rotation.y = door.turn;
      door.group.updateMatrixWorld();
      places[i].set(door.group.position.x, door.group.position.z, Math.sin(door.turn), Math.cos(door.turn));
      door.middle.set(0, DOOR.sill + DOOR.h / 2, 0).applyMatrix4(door.group.matrixWorld);
      door.out.set(Math.sin(door.turn), 0, Math.cos(door.turn));
    });
    camera.fov = tall ? 54 : 42;
    camera.aspect = w / h;
    tan = Math.tan((camera.fov * Math.PI) / 360);
    const row = (count - 1) * gap + DOOR.w + (tall ? 0.35 : 1);
    const far = Math.max(row / (2 * tan * camera.aspect * 0.94), ((DOOR.h + DOOR.sill) * h) / (2 * tan * Math.min(foot * 0.56, 380)));
    rest.set(0, tall ? 2.3 : 1.75, far);
    shift = 1 - (2 * foot) / h + rest.y / (far * tan);
    shared.uWide.value = tall ? 1.15 : 1.55;
    const halfW = far * tan * camera.aspect;
    const top = rest.y + (1 - shift) * far * tan;
    shared.uS.value.set(-halfW * (tall ? 1.1 : 0.75) - 1, top + 2.5, 0);

    // things in the sky and on the horizon are placed by where they should be seen
    const spot = (x: number, y: number, z: number, out: Vector3) => {
      const d = far - z;
      return out.set(x * d * tan * camera.aspect, rest.y + (y - shift) * d * tan, z);
    };
    for (const { it, x, y, z, size } of drifting) {
      spot(x, y, z, it.position);
      it.scale.setScalar(size * (far - z) * tan * Math.min(1, camera.aspect + 0.25) * 2);
    }
    for (const { it, x, w: wide, h: high, z } of hills) {
      const across = (far - z) * tan * camera.aspect;
      it.position.set(x * across, -0.02, z);
      it.scale.set(wide * across, high * (tall ? 1.5 : 1), 2.2);
    }
    const horizon = shift;
    for (let i = 0; i < STARS; i++) spot((hash(i * 7) * 2 - 1) * 1.25, horizon + 0.03 + hash(i * 13) * 1.9, -40, v).toArray(starPos.array, i * 3);
    SPARKS.forEach(([x, y], i) => spot(x, y, -30, v).toArray(starPos.array, (STARS + i) * 3));
    starPos.needsUpdate = true;

    at.copy(landsAt(picked));
    speed.set(0, 0);
    shared.uPx.value = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(shared.uPx.value);
    renderer.setSize(w, h, false);
  };

  return {
    resize,
    /** Sends the light to a doorway and starts its film, unless things are to stand still. */
    pick(i: number, still: boolean) {
      picked = i;
      doors.forEach((door, k) => (k === i && !still ? door.media.play() : door.media.pause()));
    },
    draw({ dt, near, fall, landed, enter, look }: PortalView) {
      const time = (shared.uTime.value += dt);
      // the lamp swings round on its mount: it gathers speed, runs a touch past, and comes back
      const goal = landsAt(picked);
      if (dt > 0) {
        for (let n = 0; n < 2; n++) {
          const step = dt / 2;
          speed.x += ((goal.x - at.x) * 46 - speed.x * 9.6) * step;
          speed.y += ((goal.y - at.y) * 46 - speed.y * 9.6) * step;
          at.addScaledVector(speed, step);
        }
      } else at.copy(goal);
      shared.uT.value.set(at.x, 0, at.y);
      shared.uS.value.z = at.y;
      shared.uFall.value = fall;
      shared.uSky.value = smooth(clamp(near * 1.6)) * (1 - enter * 0.6);
      // it flares as it strikes, then steadies
      const hit = landed < 0 ? 0 : 1 - Math.exp(-landed * 14);
      shared.uPower.value = hit * (1 + 0.7 * Math.exp(-landed * 4.5) + 0.03 * Math.sin(time * 1.7));
      shared.uSpread.value = landed < 0 ? 0 : 1 - Math.exp(-landed * 3.4);

      const first = doors[picked];
      // far off, in the dark, on the same side of the floor as the chosen doorway
      const wayOff = rest.z * 2.1;
      start.set(first.middle.x, rest.y, wayOff);
      startShift = 40 / h - (first.middle.y - rest.y) / ((wayOff - first.middle.z) * tan);
      eye.lerpVectors(start, rest, near);
      eye.x += (look.x * 0.55 + Math.sin(time * 0.21) * 0.07) * near;
      eye.y += (look.y * 0.22 + Math.sin(time * 0.17) * 0.03) * near;
      let lens = mix(startShift, shift, near);
      let yaw = look.x * 0.018 * near;
      if (enter > 0) {
        // square up to the doorway and go in, steadily nearer the whole way
        const d0 = from.copy(eye).sub(first.middle).dot(first.out);
        const d = d0 * (0.24 / d0) ** enter;
        const left = d / d0;
        from.addScaledVector(first.out, -d0).multiplyScalar(left ** 1.35);
        eye.copy(first.middle).addScaledVector(first.out, d).add(from);
        yaw = mix(first.turn, yaw, left);
        lens *= left;
      }
      aim(eye, yaw, lens);
      sky.position.copy(eye);

      doors.forEach((door, i) => {
        const off = (at.x - door.group.position.x) / 0.95;
        const lit = Math.exp(-off * off) * hit;
        lits[i] = lit;
        // the light reaches the nearest doorway first, then the rest, one after another
        const wait = Math.abs(i - picked) * 0.13;
        const woken = landed < 0 ? 0 : smooth(clamp((landed - wait) / 0.55));
        const alone = i === picked ? 1 : near * 0.12;
        door.own.uSeen.value = Math.max(alone, woken);
        door.own.uLit.value = Math.max(lit, i === picked ? 1 - clamp(fall * 2) : 0) * (landed < 0 ? 0.6 : 1);
        door.rim.uOwn.value = Math.max(i === picked ? 0.3 : near * 0.08, woken * 0.22) + lit * 0.7;
        const frame = door.media.current();
        door.own.uHas.value = frame ? 1 : 0;
        if (frame) {
          door.own.uFilm.value = frame.texture;
          door.own.uAspect.value = frame.aspect;
        }
      });
      wire.uniforms.uOwn.value = smooth(clamp(near * 1.4 - 0.4)) * (0.28 + 0.27 * hit);
      drifting.forEach(({ it }, i) => {
        it.rotation.x += dt * (0.05 + i * 0.012);
        it.rotation.y += dt * (0.08 - i * 0.015);
      });
      renderer.render(scene, camera);
    },
    /** The four corners of a doorway's opening on the screen, clockwise from the top left. */
    corners(i: number) {
      const { matrixWorld } = doors[i].group;
      const [x, y0, y1] = [DOOR.w / 2, DOOR.sill, DOOR.sill + DOOR.h];
      return [[-x, y1], [x, y1], [x, y0], [-x, y0]].map(([px, py]) => onScreen(v.set(px, py, 0).applyMatrix4(matrixWorld)));
    },
    /** The middle of its lowest step, where its name goes. */
    foot: (i: number) => onScreen(v.set(0, 0, 0.9).applyMatrix4(doors[i].group.matrixWorld)),
    dispose() {
      doors.forEach((door) => door.media.dispose());
      trash.forEach((it) => it.dispose());
      renderer.dispose();
    },
  };
}
