import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Float32BufferAttribute,
  HalfFloatType,
  LineSegments,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";

/**
 * What lies beyond the corridor walls: a quiet galaxy. The Milky Way and the stars sit infinitely
 * far away, a little dust drifts close by, and streaks only show during the rush at the end.
 * All of it is drawn over the walls and under the screens, so the walls read as glass.
 */

// the pole of the Milky Way: tips the band across the lower half of the view, under the floor
const POLE = [-0.27, 0.89, -0.37];

// painted once into a texture at the start, so it costs one lookup per pixel while walking
const SKY_BAKE = /* glsl */ `
varying vec2 vUv;
float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) { v += a * noise(p); p = p * 2.03 + 11.3; a *= 0.5; }
  return v;
}
void main() {
  float lon = (vUv.x - 0.5) * 6.28318;
  float lat = (vUv.y - 0.5) * 3.14159;
  vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  float b = dot(d, normalize(vec3(${POLE.join(", ")})));
  b += (fbm(d * 2.2 + 3.0) - 0.5) * 0.16;
  float clouds = fbm(d * 4.5 + 20.0);
  float halo = exp(-b * b * 14.0);
  float core = exp(-b * b * 75.0);
  // dark dust lanes splitting the bright middle
  float dust = smoothstep(0.42, 0.66, fbm(d * vec3(6.0) + fbm(d * 3.0) * 2.0)) * exp(-b * b * 120.0);
  float light = (halo * 0.32 + core * 0.8) * smoothstep(0.22, 0.75, clouds) * (1.0 - dust * 0.85);
  vec3 tone = mix(vec3(0.62, 0.72, 1.0), vec3(1.0, 0.87, 0.74), clamp(core * clouds * 1.7, 0.0, 1.0));
  // faint far-off clouds keep the rest of the sky from being flat black
  float far = smoothstep(0.5, 0.85, fbm(d * 2.6 + 40.0)) * 0.1;
  gl_FragColor = vec4(tone * light + vec3(0.5, 0.6, 1.0) * far, 1.0);
}`;

const FAR = /* glsl */ `
// the whole sky wheels slowly round the Milky Way's own axis, so the band stays put and flows along itself
vec3 wheel(vec3 d, float a) {
  vec3 k = normalize(vec3(${POLE.join(", ")}));
  return d * cos(a) + cross(k, d) * sin(a) + k * dot(k, d) * (1.0 - cos(a));
}
vec4 farAway(vec3 d) { return projectionMatrix * vec4(mat3(viewMatrix) * d * 100.0, 1.0); }`;

const SKY_VERTEX = /* glsl */ `
uniform float uTime;
varying vec3 vDirA;
varying vec3 vDirB;
${FAR}
void main() {
  vDirA = wheel(position, uTime * 0.018);
  vDirB = wheel(position, 2.0 - uTime * 0.027);
  gl_Position = farAway(position);
}`;

const SKY_FRAGMENT = /* glsl */ `
uniform sampler2D uSky;
uniform float uFade;
uniform float uBlur;
varying vec3 vDirA;
varying vec3 vDirB;
vec3 sky(vec3 v) {
  vec3 d = normalize(v);
  return texture2D(uSky, vec2(atan(d.z, d.x) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5)).rgb;
}
void main() {
  // two layers sliding past each other, so the clouds change shape as they go
  vec3 c = sky(vDirA) * 0.65 + sky(vDirB) * 0.45;
  // a grain finer than one shade hides the steps an 8-bit screen shows in dark gradients
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(max(c * uFade * 0.22 * (1.0 - 0.45 * uBlur) + grain / 255.0, 0.0), 1.0);
}`;

const STAR_VERTEX = /* glsl */ `
attribute vec3 aStar; // size, brightness, warmth
uniform float uBlur;
uniform float uPx;
uniform float uTime;
varying vec3 vColor;
${FAR}
void main() {
  gl_Position = farAway(wheel(position, -uTime * 0.018));
  gl_PointSize = aStar.x * uPx * (1.0 + 5.0 * uBlur);
  float twinkle = 0.85 + 0.15 * sin(uTime * (0.4 + aStar.z) + position.x * 90.0);
  vColor = mix(vec3(0.78, 0.85, 1.0), vec3(1.0, 0.9, 0.8), aStar.z) * aStar.y * twinkle / pow(1.0 + 5.0 * uBlur, 2.0);
}`;

const DUST_HEAD = /* glsl */ `
attribute vec4 aSeed; // angle, radius, start, speed
uniform float uTime;
uniform float uCamT;
varying vec3 vColor;
const float SPAN = 64.0;
const vec3 INK = vec3(0.957, 0.957, 0.949); // the same off-white as the grid lines and type
vec3 spine(float t) {
  return vec3(5.5 * sin(t * 0.05) + 1.6 * sin(t * 0.12 + 1.0), 1.3 * sin(t * 0.06 + 0.5), -t);
}
float along() { return uCamT - 3.0 + mod(aSeed.z - uTime * aSeed.w - uCamT, SPAN); }
vec3 around(float t) { return spine(t) + vec3(cos(aSeed.x) * aSeed.y, sin(aSeed.x) * aSeed.y, 0.0); }`;

const DUST_VERTEX = /* glsl */ `
uniform float uPx;
uniform float uBlur;
${DUST_HEAD}
void main() {
  vec4 mv = modelViewMatrix * vec4(around(along()), 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPx * 14.0 / max(-mv.z, 1.0), 1.2 * uPx, 2.6 * uPx) * (1.0 + 5.0 * uBlur);
  vColor = INK * 0.3 / pow(1.0 + 5.0 * uBlur, 2.0) * smoothstep(1.0, 5.0, -mv.z) * (1.0 - smoothstep(24.0, 56.0, -mv.z));
}`;

const POINT_FRAGMENT = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vColor * (1.0 - smoothstep(0.2, 1.0, r)) * uFade, 1.0);
}`;

const STREAK_VERTEX = /* glsl */ `
attribute float aEnd;
uniform float uRush;
${DUST_HEAD}
void main() {
  float t = along() + aEnd * (1.0 + abs(aSeed.w) * 0.25) * (1.0 + uRush * 7.0);
  vec4 mv = modelViewMatrix * vec4(around(t), 1.0);
  gl_Position = projectionMatrix * mv;
  vColor = INK * 0.08 * uRush * (1.0 - aEnd) * smoothstep(1.0, 6.0, -mv.z) * (1.0 - smoothstep(26.0, 58.0, -mv.z));
}`;

const LINE_FRAGMENT = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
void main() { gl_FragColor = vec4(vColor * uFade, 1.0); }`;

const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 91.7 + k * 47.3) * 43758.5453;
  return x - Math.floor(x);
};

function starGeometry(count: number) {
  const pos: number[] = [];
  const star: number[] = [];
  const [px, py, pz] = POLE;
  for (let i = 0; i < count; i++) {
    const z = rnd(i, 1) * 2 - 1;
    const a = rnd(i, 2) * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    let d = [r * Math.cos(a), z, r * Math.sin(a)];
    // more than half of them crowd towards the Milky Way
    if (i % 5 < 3) {
      const off = d[0] * px + d[1] * py + d[2] * pz;
      const k = off * (1 - Math.abs(rnd(i, 3) - rnd(i, 4)) * 0.6);
      d = [d[0] - px * k, d[1] - py * k, d[2] - pz * k];
      const len = Math.hypot(d[0], d[1], d[2]);
      d = d.map((v) => v / len);
    }
    pos.push(...d);
    // most are faint pinpricks, a handful stand out
    const bright = Math.pow(rnd(i, 5), 5);
    star.push(1.7 + bright * 1.9, 0.24 + bright * 0.56, rnd(i, 6));
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aStar", new Float32BufferAttribute(star, 3));
  return geo;
}

function dustGeometry(count: number, perItem: number) {
  const seed: number[] = [];
  const end: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = [rnd(i, 1) * Math.PI * 2, 4 + rnd(i, 2) * 9, rnd(i, 3) * 64, 0.3 + rnd(i, 4) * (perItem > 1 ? 9 : 0.7)];
    for (let v = 0; v < perItem; v++) {
      seed.push(...s);
      end.push(v);
    }
  }
  const geo = new BufferGeometry();
  // positions are computed in the shader; three still needs the attribute for the draw count
  geo.setAttribute("position", new Float32BufferAttribute(new Float32Array(count * perItem * 3), 3));
  geo.setAttribute("aSeed", new Float32BufferAttribute(seed, 4));
  geo.setAttribute("aEnd", new Float32BufferAttribute(end, 1));
  return geo;
}

function bakeSky(renderer: WebGLRenderer) {
  const sky = new WebGLRenderTarget(2048, 1024, { type: HalfFloatType, depthBuffer: false, wrapS: RepeatWrapping });
  const quad = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: SKY_BAKE,
    }),
  );
  quad.frustumCulled = false;
  renderer.setRenderTarget(sky);
  renderer.render(new Scene().add(quad), new OrthographicCamera());
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  quad.material.dispose();
  return sky;
}

export function buildOutside(renderer: WebGLRenderer) {
  const sky = bakeSky(renderer);
  const uniforms = {
    uSky: { value: sky.texture },
    uTime: { value: 0 },
    uCamT: { value: 0 },
    uPx: { value: 1 },
    uFade: { value: 0 },
    uRush: { value: 0 },
    /** 1 throws everything out here out of focus, leaving the corridor alone sharp. */
    uBlur: { value: 0 },
  };
  const material = (vertexShader: string, fragmentShader: string) =>
    new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      side: BackSide,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
  const objects = [
    new Mesh(new SphereGeometry(1, 48, 32), material(SKY_VERTEX, SKY_FRAGMENT)),
    new Points(starGeometry(3600), material(STAR_VERTEX, POINT_FRAGMENT)),
    new Points(dustGeometry(110, 1), material(DUST_VERTEX, POINT_FRAGMENT)),
    new LineSegments(dustGeometry(90, 2), material(STREAK_VERTEX, LINE_FRAGMENT)),
  ];
  for (const o of objects) {
    o.frustumCulled = false;
    o.renderOrder = -1;
  }
  return { objects, uniforms, dispose: () => sky.dispose() };
}
