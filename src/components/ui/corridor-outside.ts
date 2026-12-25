import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  Points,
  ShaderMaterial,
} from "three";

/**
 * What moves beyond the corridor walls: out-of-focus lights drifting and streaks of light
 * running past. Drawn over the walls and under the screens, so the walls read as glass.
 */
const HEAD = /* glsl */ `
attribute vec4 aSeed; // angle, radius, start, speed
attribute vec3 aColor;
uniform float uTime;
uniform float uCamT;
varying vec3 vColor;
varying float vA;
const float SPAN = 64.0;
vec3 spine(float t) {
  return vec3(5.5 * sin(t * 0.05) + 1.6 * sin(t * 0.12 + 1.0), 1.3 * sin(t * 0.06 + 0.5), -t);
}
float along() {
  return uCamT - 3.0 + mod(aSeed.z - uTime * aSeed.w - uCamT, SPAN);
}
vec3 around(float t) {
  float a = aSeed.x + uTime * 0.02 * sign(aSeed.w);
  return spine(t) + vec3(cos(a) * aSeed.y, sin(a) * aSeed.y * 0.9, 0.0);
}`;

const DOT_VERTEX = /* glsl */ `
${HEAD}
uniform float uPx;
varying float vSize;
void main() {
  vec4 mv = modelViewMatrix * vec4(around(along()), 1.0);
  gl_Position = projectionMatrix * mv;
  vSize = clamp(uPx * (40.0 + 90.0 * fract(aSeed.z * 7.31)) / max(-mv.z, 1.0), 2.0, 48.0 * uPx);
  gl_PointSize = vSize;
  vColor = aColor;
  vA = smoothstep(1.0, 5.0, -mv.z) * (1.0 - smoothstep(24.0, 56.0, -mv.z));
}`;

const DOT_FRAGMENT = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
varying float vA;
varying float vSize;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float soft = 1.5 / vSize;
  // a lens disc: flat middle, slightly brighter rim
  float disc = (1.0 - smoothstep(1.0 - soft * 2.0, 1.0, r)) * (0.55 + 0.45 * smoothstep(0.55, 0.92, r));
  gl_FragColor = vec4(vColor * disc * vA * uFade * 0.75, 1.0);
}`;

const STREAK_VERTEX = /* glsl */ `
${HEAD}
attribute float aEnd;
uniform float uStretch;
void main() {
  float t = along() + aEnd * (1.6 + abs(aSeed.w) * 0.25) * uStretch;
  vec4 mv = modelViewMatrix * vec4(around(t), 1.0);
  gl_Position = projectionMatrix * mv;
  vColor = aColor;
  vA = (1.0 - aEnd) * smoothstep(1.0, 6.0, -mv.z) * (1.0 - smoothstep(26.0, 58.0, -mv.z));
}`;

const STREAK_FRAGMENT = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
varying float vA;
void main() {
  gl_FragColor = vec4(vColor * vA * uFade * 1.1, 1.0);
}`;

const PALETTE = [
  [1.0, 0.66, 0.3],
  [0.35, 0.6, 1.0],
  [0.9, 0.92, 1.0],
  [1.0, 0.35, 0.3],
];

const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 91.7 + k * 47.3) * 43758.5453;
  return x - Math.floor(x);
};

function geometry(count: number, perItem: number) {
  const seed: number[] = [];
  const color: number[] = [];
  const end: number[] = [];
  for (let i = 0; i < count; i++) {
    const speed = (0.8 + rnd(i, 4) * (perItem > 1 ? 9 : 1.6)) * (rnd(i, 5) < 0.2 ? -1 : 1);
    const s = [rnd(i, 1) * Math.PI * 2, 3.8 + rnd(i, 2) * 6, rnd(i, 3) * 64, speed];
    const c = PALETTE[Math.floor(rnd(i, 6) * PALETTE.length)];
    for (let v = 0; v < perItem; v++) {
      seed.push(...s);
      color.push(...c);
      end.push(v);
    }
  }
  const geo = new BufferGeometry();
  // positions are computed in the shader; three still needs the attribute for the draw count
  geo.setAttribute("position", new Float32BufferAttribute(new Float32Array(count * perItem * 3), 3));
  geo.setAttribute("aSeed", new Float32BufferAttribute(seed, 4));
  geo.setAttribute("aColor", new Float32BufferAttribute(color, 3));
  geo.setAttribute("aEnd", new Float32BufferAttribute(end, 1));
  return geo;
}

export function buildOutside() {
  const uniforms = {
    uTime: { value: 0 },
    uCamT: { value: 0 },
    uPx: { value: 1 },
    uFade: { value: 0 },
    uStretch: { value: 1 },
  };
  const material = (vertexShader: string, fragmentShader: string) =>
    new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
  const dots = new Points(geometry(230, 1), material(DOT_VERTEX, DOT_FRAGMENT));
  const streaks = new LineSegments(geometry(130, 2), material(STREAK_VERTEX, STREAK_FRAGMENT));
  const objects = [dots, streaks];
  for (const o of objects) {
    o.frustumCulled = false;
    o.renderOrder = -1;
  }
  return { objects, uniforms };
}
