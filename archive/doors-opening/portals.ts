import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  LinearSRGBColorSpace,
  LineSegments,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type Object3D,
} from "three";

/**
 * Night, a wide polished floor, and a doorway for every tunnel. One lamp hangs out of sight, high up
 * and behind them. Its light comes apart into colours on the way down, falls through the doorways, and
 * is the only thing that lights the place.
 */

/** A doorway's opening, and how high its steps lift it. */
const DOOR = { w: 1.15, h: 2.5, sill: 0.48 };
const STEPS = 3;
const RAW = LinearSRGBColorSpace;

export type PortalView = {
  /** Seconds since the last frame. */
  dt: number;
  /** 0: a step back, in the dark. 1: standing in front of them all. */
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
// Across the beam, from its lower edge (-1) to its upper one (1). Every colour runs far into the next.
float band(float x, float at) { x = (x - at) * 3.1; return exp(-x * x); }
vec3 spectrum(float x) {
  vec3 c = vec3(0.16, 0.22, 0.72) * band(x, -0.66) + vec3(0.07, 0.38, 0.56) * band(x, -0.38)
    + vec3(0.20, 0.44, 0.26) * band(x, -0.14) + vec3(0.72, 0.56, 0.22) * band(x, 0.08)
    + vec3(0.78, 0.33, 0.16) * band(x, 0.3) + vec3(0.62, 0.15, 0.23) * band(x, 0.52)
    + vec3(0.30, 0.12, 0.42) * band(x, 0.76);
  c = mix(c, vec3(dot(c, vec3(0.35, 0.5, 0.15))), 0.16);
  float edge = max(0.0, 1.0 - x * x);
  return c * edge * edge;
}
// what reaches a point near where the beam comes down
vec3 landing(vec3 w) {
  vec2 d = (w.xz - uT.xz - vec2(0.0, 1.1)) / (vec2(2.7, 2.1) * uWide * max(uSpread, 0.01));
  return spectrum(clamp((w.x - uT.x) / (uWide * 2.5) + 0.06, -0.6, 0.62)) * exp(-dot(d, d)) * uPower;
}
// the night behind it all, with the light caught in the haze along the horizon
vec3 night(vec3 dir) {
  float up = max(dir.y, 0.0);
  vec3 c = mix(vec3(0.010, 0.026, 0.042), vec3(0.003, 0.006, 0.012), smoothstep(0.0, 0.5, up));
  vec2 t = normalize(uT.xz - cameraPosition.xz);
  vec2 f = normalize(dir.xz);
  float a = f.x * -t.y + f.y * t.x;
  c += spectrum(clamp(a * 1.7 + 0.1, -0.7, 0.72)) * exp(-up * 9.0) * exp(-a * a * 5.0) * 0.3 * uPower;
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
uniform vec3 uTint2[${doors}];
uniform float uLit[${doors}];
${LIGHT}
// into a doorway's own space, where its opening stands at z = 0
vec3 toDoor(vec4 door, vec3 v) { return vec3(v.x * door.w - v.z * door.z, v.y, v.x * door.z + v.z * door.w); }
// 1 inside the opening, 0 outside, with an edge as soft as it is asked to be
float opening(vec2 p, float blur) {
  vec2 d = vec2(abs(p.x) - ${(DOOR.w / 2).toFixed(3)}, abs(p.y - ${(DOOR.sill + DOOR.h / 2).toFixed(3)}) - ${(DOOR.h / 2).toFixed(3)});
  vec2 k = 1.0 - smoothstep(vec2(-blur), vec2(blur), d);
  return k.x * k.y;
}
void main() {
  vec3 to = vW - cameraPosition;
  float far = length(to);
  vec3 dir = to / far;
  vec3 col = vec3(0.005, 0.008, 0.014);
  vec3 lit = landing(vec3(vW.x, 0.0, vW.z));
  vec3 up = reflect(dir, vec3(0.0, 1.0, 0.0));
  // glass and polish alike throw back more of what is seen at a low angle
  float sheen = 0.10 + 0.55 * pow(1.0 - max(up.y, 0.0), 4.0);
  float shade = 1.0;
  float through = 0.0;
  for (int i = 0; i < ${doors}; i++) {
    vec3 p = toDoor(uDoor[i], vW - vec3(uDoor[i].x, 0.0, uDoor[i].y));
    if (p.z > 0.0) {
      // Look back towards the lamp: is there a doorway in the way? The further the floor is from it,
      // the softer the edge of its shadow.
      vec3 ray = toDoor(uDoor[i], uS - vW);
      vec3 q = p - ray * (p.z / ray.z);
      float blur = 0.07 + 0.11 * p.z;
      float open_ = opening(q.xy, blur);
      vec2 o = vec2(abs(q.x) - ${(DOOR.w / 2 + 0.1).toFixed(3)}, q.y - ${(DOOR.sill + DOOR.h + 0.1).toFixed(3)});
      vec2 k = 1.0 - smoothstep(vec2(-blur), vec2(blur), o);
      shade *= 1.0 - 0.8 * k.x * k.y * (1.0 - open_);
      // (at a grazing angle it would only leave a streak)
      through += open_ * uLit[i] * smoothstep(0.2, 1.3, p.z) * exp(-p.x * p.x * 0.25);
    }
    // the doorway standing on its head in the polish, less sharp the higher up it is
    vec3 m = toDoor(uDoor[i], up);
    float t = -p.z / m.z;
    if (t > 0.0) {
      vec3 h = p + m * t;
      float blur = 0.03 + 0.10 * h.y;
      vec3 c = mix(uTint2[i], uTint[i], exp(-abs(h.y - ${(DOOR.sill + DOOR.h / 2).toFixed(3)}) * 1.1)) * (0.07 + 0.6 * uLit[i]);
      col += c * opening(h.xy, blur) * sheen * exp(-h.y * 0.32) * step(0.0, p.z);
    }
  }
  // a few lines, and only where there is light to see them by
  vec2 g = vW.xz / 0.9;
  vec2 fw = max(fwidth(g), vec2(1e-4));
  vec2 l = clamp(1.1 - abs(fract(g - 0.5) - 0.5) / fw, 0.0, 1.0) * (1.0 - smoothstep(vec2(0.15), vec2(0.5), fw));
  float line = max(l.x, l.y);
  col += lit * shade * (0.34 + 0.5 * through + 0.16 * line);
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
  vec3 col = uBase * (0.55 + 0.45 * n.y) + landing(vec3(vW.x, 0.0, vW.z)) * face * 0.55 + uBase * uOwn;
  col = mix(col, night(vec3(to.x, 0.0, to.z) / far), smoothstep(12.0, 60.0, far));
  gl_FragColor = vec4(col, 1.0);
}`;

const LINE_FRAGMENT = /* glsl */ `
varying vec3 vW;
uniform vec3 uInk;
uniform float uOwn;
${LIGHT}
void main() {
  gl_FragColor = vec4(uInk * uOwn + landing(vec3(vW.x, 0.0, vW.z)) * 0.3, 1.0);
}`;

// a place in the beam: across it, and how far down
const IN_BEAM = /* glsl */ `
uniform float uSway;
vec3 inBeam(float x, float a) {
  vec2 along = normalize(uT.xy - uS.xy);
  vec3 w = mix(uS, uT, a);
  // it spreads as it comes down, and smears a little when the lamp swings fast
  w.xy += vec2(-along.y, along.x) * x * uWide * (mix(1.25, 1.55, a) + uSway * a);
  return w;
}`;

const BEAM_VERTEX = /* glsl */ `
varying vec2 vB;
varying vec3 vW;
${LIGHT}
${IN_BEAM}
void main() {
  vB = vec2(position.x, (position.y + 0.5) * 1.2);
  vW = inBeam(vB.x, vB.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

// how much of the beam has come down as far as this: its front is soft
const FALLEN = /* glsl */ `
uniform float uFall;
float fallen(float a) { float head = uFall * 1.65; return 1.0 - smoothstep(head - 0.5, head, a); }`;

const BEAM_FRAGMENT = /* glsl */ `
varying vec2 vB;
varying vec3 vW;
${LIGHT}
${FALLEN}
void main() {
  vec3 c = spectrum(vB.x) * fallen(vB.y) * mix(0.8, 1.0, vB.y) * smoothstep(-0.1, 1.1, vW.y);
  // a little noise, so so soft a slope does not show its steps
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(c * (0.34 + 0.16 * uPower) + n / 200.0 * step(0.002, c.r + c.g + c.b), 1.0);
}`;

/** Dust, seen only where the light catches it. It sinks slowly and never quite straight. */
const DUST_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uPx;
varying vec3 vC;
float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
${LIGHT}
${IN_BEAM}
${FALLEN}
void main() {
  float a = fract(hash(aSeed) + uTime * (0.006 + 0.010 * hash(aSeed + 3.0)));
  float x = (hash(aSeed + 7.0) * 2.0 - 1.0) * 0.8 + 0.05 * sin(uTime * 0.4 + aSeed) + 0.03 * sin(uTime * 0.9 + aSeed * 2.0);
  vec3 w = inBeam(x, a);
  w.z += (hash(aSeed + 11.0) - 0.5) * 1.5;
  float turning = 0.5 + 0.5 * sin(uTime * (0.6 + hash(aSeed + 5.0)) + aSeed * 9.0);
  vC = (spectrum(x) + 0.12) * fallen(a) * turning * smoothstep(0.0, 0.1, a) * smoothstep(1.0, 0.85, a) * 0.8;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  gl_PointSize = (1.2 + 1.3 * hash(aSeed + 9.0)) * uPx;
}`;

const DUST_FRAGMENT = /* glsl */ `
varying vec3 vC;
void main() { gl_FragColor = vec4(vC * smoothstep(1.0, 0.1, length(gl_PointCoord * 2.0 - 1.0)), 1.0); }`;

/** The air just round a lit doorway. */
const HALO_FRAGMENT = /* glsl */ `
varying vec3 vP;
uniform vec3 uTint;
uniform float uLit;
void main() {
  vec2 d = max(abs(vP.xy) - vec2(${(DOOR.w / 2).toFixed(3)}, ${(DOOR.h / 2).toFixed(3)}), 0.0);
  float r = length(d);
  gl_FragColor = vec4(mix(uTint, vec3(1.0), 0.35) * (exp(-r * 7.0) * 0.2 + exp(-r * 2.2) * 0.1) * smoothstep(1.3, 0.5, r) * uLit, 1.0);
}`;

/** Each doorway looks down its own tunnel: one frame behind another, towards a glow in that tunnel's colours. */
const ROOM_VERTEX = /* glsl */ `
varying vec3 vP;
varying vec3 vEye;
void main() {
  vP = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  // the tunnel leans towards whoever looks in, so its end is never lost behind the frame
  vEye.xy *= 0.35;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const ROOM_FRAGMENT = /* glsl */ `
varying vec3 vP;
varying vec3 vEye;
uniform float uLit;
uniform float uSeen;
uniform float uIn;
uniform vec3 uTint;
uniform vec3 uTint2;
void main() {
  vec3 d = normalize(vP - vEye);
  vec2 wall = vec2(${(DOOR.w / 2).toFixed(3)}, ${(DOOR.h / 2).toFixed(3)});
  vec2 side = (sign(d.xy) * wall - vP.xy) / d.xy;
  float t = min(side.x, side.y);
  vec3 q = vP + d * t;
  float deep = -q.z;
  vec2 g = vec2(deep / 0.95, (side.x < side.y ? q.y : q.x) / 0.2875);
  vec2 fw = max(fwidth(g), vec2(1e-4));
  vec2 l = clamp(1.1 - abs(fract(g - 0.5) - 0.5) / fw, 0.0, 1.0) * (1.0 - smoothstep(vec2(0.14, 0.1), vec2(0.42, 0.34), fw));
  // the long lines only come out once you are on your way in
  float line = max(l.x, l.y * uIn) * smoothstep(0.2, 0.7, deep);
  // where you would be looking eight steps in: the glow sits there, round and soft
  vec2 end = (vP + d * (-8.0 / d.z)).xy / vec2(1.25, 2.3);
  float r2 = dot(end, end);
  vec3 haze = uTint2 * 0.5 * exp(-r2 * 0.28) + uTint * 0.62 * exp(-r2 * 0.95) + vec3(1.0, 0.97, 0.92) * 0.28 * exp(-r2 * 4.0);
  // up close it gives way to the dark of the real one
  haze *= (0.07 + 0.93 * uLit) * (1.0 - uIn);
  vec3 ink = mix(vec3(0.9), uTint, 0.35) * line * (0.07 + 0.3 * uLit) * exp(-deep * 0.1);
  gl_FragColor = vec4((vec3(0.004, 0.006, 0.010) + haze + ink) * uSeen, 1.0);
}`;

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute float aSeed;
uniform float uPx;
uniform float uTime;
varying float vA;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPx;
  vA = 0.55 + 0.45 * sin(uTime * (0.3 + aSeed * 0.7) + aSeed * 40.0);
}`;

const STAR_FRAGMENT = /* glsl */ `
uniform float uSky;
varying float vA;
void main() {
  gl_FragColor = vec4(vec3(0.72, 0.8, 0.95) * smoothstep(1.0, 0.2, length(gl_PointCoord * 2.0 - 1.0)) * 0.7 * vA * uSky, 1.0);
}`;

export function createPortals(canvas: HTMLCanvasElement, palettes: string[][]) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const count = palettes.length;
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
    uSway: { value: 0 },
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
        uTint: { value: palettes.map((it) => new Color().setStyle(it[1], RAW)) },
        uTint2: { value: palettes.map((it) => new Color().setStyle(it[3], RAW)) },
        uLit: { value: lits },
      }),
    ),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -25;

  const beam = add(new Mesh(keep(new PlaneGeometry(2, 1, 1, 24)), material(BEAM_VERTEX, BEAM_FRAGMENT, {}, { ...glowing, side: 2 })));
  beam.renderOrder = 2;
  const DUST = 90;
  const dust = keep(new BufferGeometry());
  dust.setAttribute("position", new BufferAttribute(new Float32Array(DUST * 3), 3));
  dust.setAttribute("aSeed", new BufferAttribute(Float32Array.from({ length: DUST }, (_, i) => i + 1), 1));
  add(new Points(dust, material(DUST_VERTEX, DUST_FRAGMENT, {}, glowing))).renderOrder = 3;

  const behindLines = { side: 2, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };

  // doorways: a thin frame, the room behind it, and steps up to it
  const box = keep(new BoxGeometry(1, 1, 1));
  const boxEdges = keep(new EdgesGeometry(box));
  const stone = material(WORLD_VERTEX, SOLID_FRAGMENT, { uBase: { value: new Color(0.02, 0.026, 0.038) }, uOwn: { value: 0 } }, behindLines);
  const stoneLine = material(WORLD_VERTEX, LINE_FRAGMENT, { uInk: { value: new Color(0.045, 0.055, 0.07) }, uOwn: { value: 1 } }, glowing);
  const doors = palettes.map((palette) => {
    const group = new Group();
    scene.add(group);
    const rim = { uInk: { value: new Color(1, 0.95, 0.88) }, uOwn: { value: 0 } };
    const frame = material(WORLD_VERTEX, LINE_FRAGMENT, rim);
    const bar = (w: number, h: number, x: number, y: number) => {
      const m = add(new Mesh(box, frame), group);
      m.scale.set(w, h, 0.1);
      m.position.set(x, DOOR.sill + y, 0);
    };
    const B = 0.026;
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
      uLit: { value: 0 },
      uSeen: { value: 0 },
      uIn: { value: 0 },
      uTint: { value: new Color().setStyle(palette[1], RAW) },
      uTint2: { value: new Color().setStyle(palette[3], RAW) },
    };
    const room = add(new Mesh(keep(new PlaneGeometry(DOOR.w, DOOR.h)), material(ROOM_VERTEX, ROOM_FRAGMENT, own)), group);
    room.position.y = DOOR.sill + DOOR.h / 2;
    const halo = add(new Mesh(keep(new PlaneGeometry(DOOR.w + 2.8, DOOR.h + 2.8)), material(ROOM_VERTEX, HALO_FRAGMENT, own, glowing)), group);
    halo.position.copy(room.position).z = -0.06;
    halo.renderOrder = 1;
    return { group, rim, own, glow: 0, middle: new Vector3(), out: new Vector3(), turn: 0 };
  });

  const STARS = 260;
  const starPos = new BufferAttribute(new Float32Array(STARS * 3), 3);
  const starGeo = keep(new BufferGeometry());
  starGeo.setAttribute("position", starPos);
  const each = (f: (i: number) => number) => new BufferAttribute(Float32Array.from({ length: STARS }, (_, i) => f(i)), 1);
  starGeo.setAttribute("aSize", each((i) => 1 + hash(i * 3) ** 5 * 1.8));
  starGeo.setAttribute("aSeed", each((i) => hash(i + 0.5)));
  const stars = add(new Points(starGeo, material(STAR_VERTEX, STAR_FRAGMENT, {}, glowing)));
  stars.renderOrder = -2;

  // ---- standing in front of it
  let w = 1;
  let h = 1;
  let tan = 0.36;
  let shift = 0;
  const rest = new Vector3();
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
    shared.uWide.value = tall ? 1.25 : 1.75;
    // the lamp and the stars are placed by where they should be seen
    const spot = (x: number, y: number, z: number, out: Vector3) => {
      const d = far - z;
      return out.set(x * d * tan * camera.aspect, rest.y + (y - shift) * d * tan, z);
    };
    spot(tall ? -1.05 : -0.62, 1.5, -15, shared.uS.value);
    const horizon = shift;
    for (let i = 0; i < STARS; i++) spot((hash(i * 7) * 2 - 1) * 1.25, horizon + 0.03 + hash(i * 13) * 1.9, -40, v).toArray(starPos.array, i * 3);
    starPos.needsUpdate = true;

    at.copy(landsAt(picked));
    speed.set(0, 0);
    shared.uPx.value = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(shared.uPx.value);
    renderer.setSize(w, h, false);
  };

  return {
    resize,
    /** Sends the light to a doorway. */
    pick(i: number) {
      picked = i;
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
      shared.uSway.value = Math.min(0.9, Math.abs(speed.x) * 0.07);
      shared.uFall.value = fall;
      shared.uSky.value = smooth(near) * (1 - enter * 0.6);
      // it flares as it strikes, then steadies
      const hit = landed < 0 ? 0 : 1 - Math.exp(-landed * 14);
      shared.uPower.value = hit * (1 + 0.55 * Math.exp(-landed * 3.6) + 0.025 * Math.sin(time * 1.3));
      shared.uSpread.value = landed < 0 ? 0 : 1 - Math.exp(-landed * 2.8);

      const first = doors[picked];
      // it starts a little higher and further back, and comes to rest in front of them
      eye.set(0, 0.9, 2.6).multiplyScalar(1 - near).add(rest);
      eye.x += (look.x * 0.55 + Math.sin(time * 0.21) * 0.07) * near;
      eye.y += (look.y * 0.22 + Math.sin(time * 0.17) * 0.03) * near;
      let lens = shift - 0.14 * (1 - near);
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
        // quick to catch the light, slow to lose it
        door.glow = dt > 0 ? door.glow + (lit - door.glow) * (1 - Math.exp(-dt * (lit > door.glow ? 11 : 3.2))) : lit;
        lits[i] = door.glow;
        // the light reaches the nearest doorway first, then the rest, one after another
        const wait = Math.abs(i - picked) * 0.14;
        const woken = landed < 0 ? 0 : smooth(clamp((landed - wait) / 0.7));
        door.own.uSeen.value = near * 0.25 + woken * 0.75;
        door.own.uLit.value = door.glow * (1 + 0.06 * Math.sin(time * 1.1 + i * 2));
        door.own.uIn.value = i === picked ? smooth(clamp((enter - 0.35) / 0.4)) : 0;
        door.rim.uOwn.value = near * 0.05 + woken * 0.13 + door.glow * 0.62;
      });
      renderer.render(scene, camera);
    },
    /** Where the lamp hangs, which is past the top of the screen. */
    lamp: () => onScreen(v.copy(shared.uS.value)),
    /** The four corners of a doorway's opening on the screen, clockwise from the top left. */
    corners(i: number) {
      const { matrixWorld } = doors[i].group;
      const [x, y0, y1] = [DOOR.w / 2, DOOR.sill, DOOR.sill + DOOR.h];
      return [[-x, y1], [x, y1], [x, y0], [-x, y0]].map(([px, py]) => onScreen(v.set(px, py, 0).applyMatrix4(matrixWorld)));
    },
    /** The middle of its lowest step, where its name goes. */
    foot: (i: number) => onScreen(v.set(0, 0, 0.9).applyMatrix4(doors[i].group.matrixWorld)),
    dispose() {
      trash.forEach((it) => it.dispose());
      renderer.dispose();
    },
  };
}
