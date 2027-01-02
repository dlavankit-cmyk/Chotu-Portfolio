import * as THREE from "three";
import { REEL } from "../config";
import type { Film } from "../reel";
import { arc, LOOK_AT_FILM } from "./parts";

const { wall, grid } = REEL;
const RAD = Math.PI / 180;
/** the grid lies a little in front of the film, and its length has to match its own radius or the circle does not close */
const LINES = wall.radius - 0.02;
const HALL = 2 * Math.PI * LINES;
const GLSL = (n: number) => n.toFixed(5);
const PLAIN = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** What the whole wall has in common: everything but the opened film going dark, how much of the words can be read, and the size of the picture in pixels. */
export type Room = Record<"uKeep" | "uWords", THREE.IUniform<number>> & { uWindow: THREE.IUniform<THREE.Vector2> };

/** The film in front once more, huge on the wall behind it and out of focus. It gets its light from `uLight`. */
export function createEcho(film: Film, look: Record<"uPoster" | "uFilm" | "uMix", THREE.IUniform>, light: THREE.IUniform<number>, shade: THREE.IUniform<number>, room: Room) {
  const ratio = film.ratio!;
  const width = Math.max(wall.echo.width, wall.echo.height * ratio);
  const height = width / ratio;
  const mesh = new THREE.Mesh(
    arc(wall.radius, width, height, 64),
    new THREE.ShaderMaterial({
      uniforms: { ...look, ...room, uLight: light, uShade: shade },
      // two of them share the wall during a turn
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
        uniform sampler2D uPoster, uFilm;
        uniform float uMix;
        varying vec2 vUv;
        varying vec3 vAll;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          // the light of the whole film, which reaches the wall too; it is the same everywhere, so a few looks are enough.
          // a picture arrives decoded and a film does not, and what is wanted here is the undecoded one
          vec3 all = vec3(0.0);
          for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
            vec2 at = vec2(0.2 + 0.3 * float(x), 0.2 + 0.3 * float(y));
            all += mix(pow(texture2D(uPoster, at).rgb, vec3(1.0 / 2.2)), texture2D(uFilm, at).rgb, uMix);
          }
          vAll = all / 9.0;
        }`,
      fragmentShader: `${LOOK_AT_FILM}
        uniform float uLight, uShade, uKeep;
        uniform vec2 uWindow;
        varying vec2 vUv;
        varying vec3 vAll;
        const vec2 SIZE = vec2(${GLSL(width)}, ${GLSL(height)});
        void main() {
          // a little out of focus, by the same amount on the wall whatever the film's shape
          vec3 c = vec3(0.0);
          for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
            vec2 o = vec2(x, y);
            c += exp(-dot(o, o) * 0.4) * filmAt(clamp(vUv + o * ${GLSL(wall.soft)} / SIZE, 0.0, 1.0));
          }
          c /= 5.9785;
          // brightness is meant as the eye sees it, so it is applied to the numbers the screen gets
          c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
          c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, ${GLSL(wall.color)}) * ${GLSL(wall.light)};
          // no edges: the picture runs out into the light it throws
          vec2 m = min(vUv, 1.0 - vUv) * SIZE;
          float in_ = smoothstep(0.0, ${GLSL(wall.echo.edge)}, m.x) * smoothstep(0.0, ${GLSL(wall.echo.edge)}, m.y);
          c = (c + vAll * ${GLSL(wall.spill)}) * in_;
          float fall = 1.0 - smoothstep(${GLSL(wall.fall[0])}, ${GLSL(wall.fall[1])}, gl_FragCoord.x / uWindow.x);
          gl_FragColor = vec4(c * mix(${GLSL(wall.dark)}, 1.0, fall) * uLight * uShade * uKeep, 1.0);
        }`,
    }),
  );
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  return mesh;
}

/** The lines drawn on the wall all the way round, with a small cross where every few of them meet. They turn with the films. */
export function createGrid(room: Room) {
  const columns = (360 / REEL.step) * grid.columns;
  const mesh = new THREE.Mesh(
    arc(LINES, HALL, 2 * wall.reach, 180),
    new THREE.ShaderMaterial({
      uniforms: room,
      transparent: true,
      depthWrite: false,
      vertexShader: PLAIN,
      fragmentShader: `
        uniform float uKeep, uWords;
        uniform vec2 uWindow;
        varying vec2 vUv;
        const vec2 CELL = vec2(${GLSL(HALL / columns)}, ${GLSL(grid.row)});
        const vec2 EVERY = vec2(${grid.cross.columns}.0, ${grid.cross.rows}.0) * CELL;
        // how far it is to the nearest line of a grid this wide
        vec2 off(vec2 p, vec2 size) { return abs(mod(p + 0.5 * size, size) - 0.5 * size); }
        // a stroke this wide, never thinner than a pixel: what it lacks in width it loses in light
        vec2 stroke(vec2 d, float w, vec2 px) { vec2 s = max(vec2(w), px); return (1.0 - smoothstep(s * 0.5 - px * 0.5, s * 0.5 + px * 0.5, d)) * min(vec2(1.0), w / px + 0.35); }
        void main() {
          vec2 p = (vUv - 0.5) * vec2(${GLSL(HALL)}, ${GLSL(2 * wall.reach)});
          vec2 px = fwidth(p);
          vec2 l = stroke(off(p, CELL), ${GLSL(grid.width)}, px);
          float line = max(l.x, l.y) * ${GLSL(grid.light)};
          vec2 d = off(p, EVERY);
          vec2 s = stroke(d, ${GLSL(grid.cross.width)}, px);
          vec2 arm = 1.0 - smoothstep(vec2(${GLSL(grid.cross.size / 2)}) - px, vec2(${GLSL(grid.cross.size / 2)}) + px, d);
          float cross_ = max(s.x * arm.y, s.y * arm.x) * ${GLSL(grid.cross.light)};
          // behind the words the lines step back, so that the words can be read
          vec2 s_ = gl_FragCoord.xy / uWindow;
          const vec4 BOX = vec4(${grid.quiet.box.map(GLSL).join(", ")});
          vec2 q = smoothstep(BOX.xy - 0.05, BOX.xy, s_) * (1.0 - smoothstep(BOX.zw, BOX.zw + 0.05, s_));
          float quiet = 1.0 - q.x * q.y * uWords * ${GLSL(1 - grid.quiet.left)};
          gl_FragColor = vec4(0.957, 0.957, 0.949, max(line * mix(1.0, quiet, 0.5), cross_ * quiet) * uKeep);
        }`,
    }),
  );
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  // the crosses stand between two films, never right behind the middle of one
  mesh.rotation.y = (REEL.step / 2) * RAD;
  return mesh;
}
