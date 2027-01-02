import * as THREE from "three";
import { REEL, SHARPEST } from "../config";
import { reel, type Film } from "../reel";
import { createMedia } from "./film";
import { arc, LOOK_AT_FILM } from "./parts";
import { createStrip } from "./strip";
import { smooth, spring, startTurn, wallLight, type Turn } from "./turn";

const { panel, wall, camera: eye, shutter, player } = REEL;
const RAD = Math.PI / 180;
const STEP = REEL.step * RAD;
const N = reel.length;
const nth = (i: number) => ((i % N) + N) % N;

export const heightOf = ({ ratio = 1 }: Film) => (ratio < 1 ? panel.height.tall : ratio < 1.7 ? panel.height.classic : panel.height.wide);

export type ReelOptions = {
  from: number;
  /** A turn has begun, towards this film. */
  onTurn?: (film: number) => void;
  /** Every picture of a turn: how much of its time has gone, and where it is headed. */
  onTurning?: (t: number, film: number) => void;
  /** It has come to rest. */
  onRest?: (film: number) => void;
  /** An opened film has arrived in front (true) or is back in the ring (false). */
  onOpened?: (open: boolean) => void;
};

/** The reel: films on the inside of a turning ring, and the strip of film they came from on the wall behind them. */
export function createReel(holder: HTMLElement, { from, onTurn, onTurning, onRest, onOpened }: ReelOptions) {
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
  /** everything but the opened film goes dark */
  const keep = { value: 1 };
  const films = reel.map((film, i) => {
    const media = createMedia(film);
    const look = { uPoster: { value: media.poster }, uFilm: { value: null as THREE.Texture | null }, uMix: { value: 0 } };
    const open = { uOpen: { value: 0 }, uSize: { value: new THREE.Vector3() }, uKeep: { value: 1 } };
    const h = heightOf(film);
    const front = new THREE.Mesh(
      arc(panel.radius, h * film.ratio!, h),
      new THREE.ShaderMaterial({
        uniforms: { ...look, ...open },
        // opening takes it out of its curve and lays it flat in front of the camera
        vertexShader: `uniform float uOpen; uniform vec3 uSize; varying vec2 vUv;
          void main() {
            vUv = uv;
            vec4 v = modelViewMatrix * vec4(position, 1.0);
            v.xyz = mix(v.xyz, vec3((uv - 0.5) * uSize.xy, -uSize.z), uOpen);
            gl_Position = projectionMatrix * v;
          }`,
        fragmentShader: `${LOOK_AT_FILM}
          uniform float uKeep;
          varying vec2 vUv;
          void main() {
            gl_FragColor = vec4(filmAt(vUv), 1.0);
            #include <colorspace_fragment>
            gl_FragColor.rgb *= uKeep;
          }`,
      }),
    );
    front.name = film.slug;
    front.frustumCulled = false;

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
          uKeep: keep,
          uPart: { value: part },
          uFrom: { value: new THREE.Vector2((1 - part.x) / 2, (1 - part.y) * (1 - wall.crop)) },
          uFall: { value: new THREE.Vector2(...wall.fall) },
          uSoft: { value: wall.soft },
          uDark: { value: wall.dark },
          uWindow: { value: window_ },
        },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `${LOOK_AT_FILM}
          uniform float uLight, uShade, uKeep, uSoft, uDark;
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
            c *= uLight * uShade * uKeep * mix(uDark / ${wall.light.toFixed(3)}, 1.0, fall);
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    );
    back.renderOrder = -1;

    const slot = new THREE.Group();
    slot.rotation.y = -i * STEP;
    const strip = createStrip(i, { ...look, uLight: light, uShade: shade, uKeep: keep, uFall: back.material.uniforms.uFall, uWindow: back.material.uniforms.uWindow });
    slot.add(...strip.meshes, back, front);
    ring.add(slot);
    return { film, media, look, open, light, front, back, strip, slot };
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
  /** the film that is open or on its way, how far it has come, and whether it is coming or going */
  let opened = -1;
  let forward = 0;
  let coming = false;
  let quiet = false;

  /** Only the film in front plays, and the one on its way in during a turn. Its neighbours are fetched and wait. */
  const cast = () => {
    const now = new Set([nth(turn.to), nth(left)]);
    const near = new Set([...now, nth(turn.to - 1), nth(turn.to + 1)]);
    films.forEach(({ media }, i) => {
      if (!near.has(i)) media.unload();
      else if (now.has(i) && !asleep && !quiet) media.play();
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
        onTurning?.(1, at);
        onRest?.(at);
      } else if (left !== turn.to && Math.abs(at - left) > 0.5) {
        left = turn.to;
        cast();
      }
      if (moving) onTurning?.(t, nth(turn.to));
    }
    if (opened >= 0) {
      const { ratio } = films[opened].film;
      const was = forward;
      forward = THREE.MathUtils.clamp(forward + ((coming ? 1 : -1) * dt * 1000) / player.ms, 0, 1);
      // as large as fits, at a distance nothing else comes near
      const tall = 2 * player.near * Math.tan((eye.fov * RAD) / 2);
      const { width, height } = boxFor(ratio!);
      const { uOpen, uSize } = films[opened].open;
      uSize.value.set((width / holder.clientHeight) * tall, (height / holder.clientHeight) * tall, player.near);
      const k = smooth(0, 1, forward);
      // it comes from further away than it ends, and should cross the window evenly all the same
      const away = (panel.radius + eye.z) * Math.cos(eye.right * RAD) - eye.x * Math.sin(eye.right * RAD);
      uOpen.value = (k * away) / (k * away + (1 - k) * player.near);
      keep.value = 1 - k;
      if (coming && forward === 1 && was < 1) onOpened?.(true);
      if (!coming && forward === 0) {
        opened = -1;
        onOpened?.(false);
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
      f.open.uKeep.value = films[opened] === f ? (quiet ? 0 : 1) : keep.value;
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
    if (to === turn.to || opened >= 0) return;
    left = Math.round(at);
    turn = startTurn(at, to, speed, performance.now());
    moving = true;
    cast();
    onTurn?.(nth(to));
  };

  const boxFor = (ratio: number) => {
    const width = Math.min(holder.clientWidth * player.width, holder.clientHeight * player.height * ratio);
    return { width, height: width / ratio };
  };
  const ray = new THREE.Raycaster();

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
      if (opened >= 0 || (moving && (turn.to - at) * dir > 0.6)) return false;
      go(turn.to + dir);
      return true;
    },
    /** To this film, the short way round. */
    turnTo(film: number) {
      const away = nth(film - turn.to);
      go(turn.to + (away > N / 2 ? away - N : away));
    },
    /** The film under this spot of the window, or -1. */
    at(x: number, y: number) {
      const o = holder.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((x - o.left) / o.width) * 2 - 1, 1 - ((y - o.top) / o.height) * 2), camera);
      const hit = ray.intersectObjects(films.filter((f) => f.slot.visible).map((f) => f.front), false)[0];
      return hit ? films.findIndex((f) => f.front === hit.object) : -1;
    },
    /** Brings the film in front forward and lays it flat. Returns the size it will have, in CSS pixels. */
    open() {
      if (moving || (opened >= 0 && coming)) return null;
      opened = nth(turn.to);
      coming = true;
      return boxFor(films[opened].film.ratio!);
    },
    close() {
      coming = false;
    },
    boxFor,
    /** Stops the loops and hides the panel while the real film plays over it. */
    hush(yes: boolean) {
      quiet = yes;
      cast();
    },
    dispose() {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      document.removeEventListener("visibilitychange", onHide);
      for (const f of films) {
        f.media.dispose();
        f.strip.dispose();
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
