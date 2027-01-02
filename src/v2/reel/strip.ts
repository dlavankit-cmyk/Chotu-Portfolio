import * as THREE from "three";
import { REEL } from "../config";
import { arc, LOOK_AT_FILM } from "./parts";

const { wall, holes, marks } = REEL;
const RAD = Math.PI / 180;
const EDGE = 2;

/** The frame line on the right of film number `i`: its number, a small triangle and a few bars, as printed on film stock. */
function draw(i: number) {
  const k = 360; // pixels a metre
  const [w, h] = [REEL.gap * RAD * wall.radius, 2 * wall.reach];
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const g = c.getContext("2d")!;
  const type = marks.size * k;
  const texture = new THREE.CanvasTexture(c);
  texture.anisotropy = 8;
  const paint = () => {
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#f4f4f2";
    g.font = `500 ${type}px Outfit, sans-serif`;
    g.textBaseline = "middle";
    const line = (y: number, text: string) => {
      const t = type * 0.62;
      const left = (c.width - g.measureText(text).width - t * 1.45) / 2;
      g.beginPath();
      g.moveTo(left, y - t * 0.55);
      g.lineTo(left + t * 0.9, y);
      g.lineTo(left, y + t * 0.55);
      g.fill();
      g.fillText(text, left + t * 1.45, y + type * 0.04);
    };
    line(type * 0.9, `${i + 1}`);
    line(c.height - type * 0.9, `${i + 1}A`);
    // the bars beside them, different for every film
    for (const y of [type * 1.9, c.height - type * 2.4])
      for (let n = 0; n < 9; n++) if (n % 8 === 0 || ((i * 37 + 91) >> (n % 7)) & 1) g.fillRect(c.width * 0.26 + n * c.width * 0.055, y, c.width * 0.026, type * 0.5);
    texture.needsUpdate = true;
  };
  paint();
  // the font may land after the first coat
  let gone = false;
  document.fonts.load("500 40px Outfit").then(() => !gone && paint(), () => {});
  return { w, h, texture, stop: () => (gone = true) };
}

type Shared = Record<"uPoster" | "uFilm" | "uMix" | "uLight" | "uShade" | "uKeep" | "uFall" | "uWindow", THREE.IUniform>;

/** One film's length of the strip: the holes along both edges, and the frame line that parts it from the next. */
export function createStrip(i: number, shared: Shared) {
  const width = REEL.step * RAD * wall.radius;
  const edge = new THREE.Mesh(
    arc(wall.radius + 0.01, width, 2 * EDGE),
    new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${LOOK_AT_FILM}
        uniform float uLight, uShade, uKeep;
        uniform vec2 uFall, uWindow;
        varying vec2 vUv;
        const vec2 SIZE = vec2(${width.toFixed(5)}, ${(2 * EDGE).toFixed(1)});
        const float PITCH = ${(width / holes.each).toFixed(5)};
        const vec2 HALF = vec2(${holes.wide / 2}, ${((holes.to - holes.from) / 2).toFixed(4)});
        void main() {
          vec2 m = (vUv - 0.5) * SIZE;
          vec2 p = abs(vec2(mod(m.x, PITCH) - PITCH * 0.5, abs(m.y) - ${((holes.to + holes.from) / 2).toFixed(4)})) - HALF + ${holes.round};
          float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - ${holes.round};
          float soft = fwidth(d);
          float hole = 1.0 - smoothstep(-soft, soft, d);
          if (hole <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
          // what reaches a hole is the light of the film next to it, all run together
          vec3 c = vec3(0.0);
          if (uLight > 0.0) for (int k = 0; k < 9; k++) c += filmAt(clamp(vec2(vUv.x + (float(k) - 4.0) * 0.05, m.y > 0.0 ? 0.92 - mod(float(k), 3.0) * 0.12 : 0.08 + mod(float(k), 3.0) * 0.12), 0.0, 1.0));
          c = sRGBTransferOETF(vec4(c / 9.0, 1.0)).rgb * uLight * ${holes.catch.toFixed(2)} * uShade;
          float fall = 1.0 - smoothstep(uFall.x, uFall.y + 0.25, gl_FragCoord.x / uWindow.x);
          gl_FragColor = vec4((c * mix(0.25, 1.0, fall) + ${holes.dark}) * hole * uKeep, 1.0);
        }`,
    }),
  );
  edge.renderOrder = -2;

  const { w, h, texture, stop } = draw(i);
  const line = new THREE.Mesh(
    arc(wall.radius - 0.01, w, h, 6),
    new THREE.ShaderMaterial({
      uniforms: { uMap: { value: texture }, uKeep: shared.uKeep },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uKeep; varying vec2 vUv;
        void main() { gl_FragColor = vec4(vec3(0.957, 0.957, 0.949) * ${marks.light.toFixed(2)}, texture2D(uMap, vUv).a * uKeep); }`,
    }),
  );
  line.rotation.y = (-REEL.step / 2) * RAD;

  return {
    meshes: [edge, line],
    dispose() {
      stop();
      texture.dispose();
      for (const m of [edge, line]) {
        m.geometry.dispose();
        m.material.dispose();
      }
    },
  };
}
