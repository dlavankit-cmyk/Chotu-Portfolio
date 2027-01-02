import * as THREE from "three";
import { REEL, SHARPEST } from "../config";
import { reel, type Film } from "../reel";
import { createMedia } from "./film";
import { spring, startTurn, wallLight, type Turn } from "./turn";

const { panel, wall, camera: eye, shutter } = REEL;
const RAD = Math.PI / 180;
const STEP = REEL.step * RAD;
const N = reel.length;
const nth = (i: number) => ((i % N) + N) % N;

export const heightOf = ({ ratio = 1 }: Film) => (ratio < 1 ? panel.height.tall : ratio < 1.7 ? panel.height.classic : panel.height.wide);

/** A piece of a cylinder round the origin, straight ahead (-Z), seen from inside. Its picture reads the right way round. */
function arc(radius: number, width: number, height: number, parts = 48) {
  const g = new THREE.PlaneGeometry(width, height, parts, 1);
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const a = at.getX(i) / radius;
    at.setXYZ(i, radius * Math.sin(a), at.getY(i), -radius * Math.cos(a));
  }
  return g;
}

// Films reach the screen in the colours they were graded in: read as sRGB, written as sRGB, nothing in between.
// three.js leaves decoding a video to the shader, and lets the graphics card do it for a picture.
const LOOK_AT_FILM = /* glsl */ `
  uniform sampler2D uPoster, uFilm;
  uniform float uMix;
  vec3 filmAt(vec2 uv) {
    if (uMix <= 0.0) return texture2D(uPoster, uv).rgb;
    vec3 c = sRGBTransferEOTF(vec4(texture2D(uFilm, uv).rgb, 1.0)).rgb;
    return uMix < 1.0 ? mix(texture2D(uPoster, uv).rgb, c, uMix) : c;
  }`;

export type ReelOptions = {
  from: number;
  /** A turn has begun, towards this film. */
  onTurn?: (film: number) => void;
  /** It has come to rest. */
  onRest?: (film: number) => void;
};

/** The reel: films on the inside of a turning ring, and the strip of film they came from on the wall behind them. */
export function createReel(holder: HTMLElement, { from, onTurn, onRest }: ReelOptions) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000);
  holder.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(eye.fov, 1, 0.1, 40);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.y = -eye.right * RAD;
  // everything hangs on this, and only this turns
  const ring = new THREE.Group();
  scene.add(ring);

  const window_ = new THREE.Vector2(1, 1);
  const shade = { value: 1 };
  const films = reel.map((film, i) => {
    const media = createMedia(film);
    const look = { uPoster: { value: media.poster }, uFilm: { value: null as THREE.Texture | null }, uMix: { value: 0 } };
    const h = heightOf(film);
    const front = new THREE.Mesh(
      arc(panel.radius, h * film.ratio!, h),
      new THREE.ShaderMaterial({
        uniforms: look,
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `${LOOK_AT_FILM}
          varying vec2 vUv;
          void main() {
            gl_FragColor = vec4(filmAt(vUv), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    front.name = film.slug;

    // its frame on the wall, cropped to fill
    const wide = (REEL.step - REEL.gap) * RAD * wall.radius;
    const fit = wide / (2 * wall.reach) / film.ratio!;
    const part = new THREE.Vector2(Math.min(1, fit), Math.min(1, 1 / fit));
    const light = { value: 0 };
    const back = new THREE.Mesh(
      arc(wall.radius, wide, 2 * wall.reach),
      new THREE.ShaderMaterial({
        uniforms: {
          ...look,
          uLight: light,
          uShade: shade,
          uPart: { value: part },
          uFrom: { value: new THREE.Vector2((1 - part.x) / 2, (1 - part.y) * (1 - wall.crop)) },
          uFall: { value: new THREE.Vector2(...wall.fall) },
          uSoft: { value: wall.soft },
          uDark: { value: wall.dark },
          uWindow: { value: window_ },
        },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `${LOOK_AT_FILM}
          uniform float uLight, uShade, uSoft, uDark;
          uniform vec2 uPart, uFrom, uFall, uWindow;
          varying vec2 vUv;
          void main() {
            vec2 uv = uFrom + vUv * uPart;
            vec3 c = vec3(0.0);
            // a little out of focus
            for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
              vec2 o = vec2(x, y);
              float k = exp(-dot(o, o) * 0.4);
              c += k * filmAt(clamp(uv + o * uSoft * uPart, 0.0, 1.0));
            }
            c /= 5.9785;
            // brightness is meant as the eye sees it, so it is applied to the numbers the screen gets
            c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
            float fall = 1.0 - smoothstep(uFall.x, uFall.y, gl_FragCoord.x / uWindow.x);
            c *= uLight * uShade * mix(uDark / ${wall.light.toFixed(3)}, 1.0, fall);
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    );
    back.renderOrder = -1;

    const slot = new THREE.Group();
    slot.rotation.y = -i * STEP;
    slot.add(back, front);
    ring.add(slot);
    return { film, media, look, light, front, back, slot };
  });

  let turn: Turn = { from, to: from, start: 0, ms: 1, push: 0 };
  let at = from;
  let speed = 0;
  /** the film that was in front when the turn began */
  let left = from;
  let moving = false;
  let pulse = -1e9;
  let raf = 0;
  let last = 0;
  let asleep = false;

  /** Only the film in front plays, and the one on its way in during a turn. Its neighbours are fetched and wait. */
  const cast = () => {
    const now = new Set([nth(turn.to), nth(left)]);
    const near = new Set([...now, nth(turn.to - 1), nth(turn.to + 1)]);
    films.forEach(({ media }, i) => {
      if (!near.has(i)) media.unload();
      else if (now.has(i) && !asleep) media.play();
      else {
        media.load();
        media.pause();
      }
    });
  };

  const draw = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (moving) {
      const t = Math.min(1, (now - turn.start) / turn.ms);
      const was = at;
      at = turn.from + (turn.to - turn.from) * spring(t, turn.push);
      speed = (at - was) / Math.max(dt, 1e-3);
      // the shutter goes by while the reel is at its fastest
      if (Math.abs(speed) > shutter.from && now - pulse > shutter.apart) pulse = now;
      if (t >= 1) {
        // the circle closes: a full turn is the same place
        at = left = nth(turn.to);
        turn = { ...turn, from: at, to: at };
        speed = 0;
        moving = false;
        cast();
        onRest?.(at);
      } else if (left !== turn.to && Math.abs(at - left) > 0.5) {
        left = turn.to;
        cast();
      }
    }
    const dip = (now - pulse) / shutter.ms;
    shade.value = 1 - (dip >= 0 && dip < 1 ? shutter.depth * Math.sin(dip * Math.PI) : 0);
    ring.rotation.y = at * STEP;
    const lit = new Map(wallLight(at, turn.to).map(([i, light]) => [films[nth(i)], light * wall.light]));
    for (const f of films) {
      // turning round halfway must not make the wall jump
      const most = wall.light * wall.fastest * dt;
      f.light.value += THREE.MathUtils.clamp((lit.get(f) ?? 0) - f.light.value, -most, most);
      f.media.tick(dt);
      f.look.uMix.value = f.media.mix;
      f.look.uFilm.value = f.media.texture;
      // nothing at all is better than a black panel
      f.front.visible = f.media.here;
      f.back.visible = f.media.here && f.light.value > 0;
      // the far side of the ring is behind you
      f.slot.visible = Math.cos(ring.rotation.y + f.slot.rotation.y) > 0;
    }
    renderer.render(scene, camera);
  };
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    draw(now);
  };

  const resize = () => {
    const [w, h] = [holder.clientWidth || 1, holder.clientHeight || 1];
    renderer.setPixelRatio(Math.min(SHARPEST, devicePixelRatio));
    renderer.setSize(w, h);
    renderer.getDrawingBufferSize(window_);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const sizes = new ResizeObserver(resize);
  sizes.observe(holder);
  resize();

  const onHide = () => {
    asleep = document.hidden;
    cast();
  };
  document.addEventListener("visibilitychange", onHide);
  films[nth(from)].light.value = wall.light;
  cast();
  raf = requestAnimationFrame((now) => {
    last = now;
    loop(now);
  });

  const go = (to: number) => {
    if (to === turn.to) return;
    left = Math.round(at);
    turn = startTurn(at, to, speed, performance.now());
    moving = true;
    cast();
    onTurn?.(nth(to));
  };

  return {
    renderer,
    camera,
    films,
    /** The film in front, or the one on its way there. */
    get film() {
      return nth(turn.to);
    },
    get moving() {
      return moving;
    },
    /** One film on or back. While the reel still turns it takes at most one more. */
    step(dir: 1 | -1) {
      if (moving && (turn.to - at) * dir > 0.6) return false;
      go(turn.to + dir);
      return true;
    },
    /** To this film, the short way round. */
    turnTo(film: number) {
      const away = nth(film - turn.to);
      go(turn.to + (away > N / 2 ? away - N : away));
    },
    dispose() {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      document.removeEventListener("visibilitychange", onHide);
      for (const f of films) {
        f.media.dispose();
        for (const m of [f.front, f.back]) {
          m.geometry.dispose();
          m.material.dispose();
        }
      }
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
export type Reel = ReturnType<typeof createReel>;
