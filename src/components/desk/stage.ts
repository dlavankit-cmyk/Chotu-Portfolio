import * as THREE from "three";
import { films } from "@/content/projects";
import { grainGLSL } from "./grain.frag.js";
import { closeUp, cropOf, deskCamera, filmAt, formFor, layout, partOf, RAD, screenCorners, shownOn, type Form, type Part } from "./layout";
import { createLoop, type LoopPlayer } from "./loop";
import { createGlow, createWorld, disposeWorld } from "./world";

/** Seconds from the chair to the screen, and back. */
export const PUSH = 1;
const WAKE = 0.25;
/** How far the view may wander: 4 cm and a degree and a half at most, always turned to stay on the screens. */
const DRIFT = { x: 0.034, y: 0.02, pivot: 2.4 };

export type FilmKey = keyof typeof films;
/** A film handed back from a tunnel, held at the frame it was on. */
export type Film = { key: FilmKey; source: HTMLVideoElement | HTMLImageElement };

const SCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vSight;
void main() {
  vUv = uv;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vSight = cameraPosition - p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

// The loop's own colours go straight through, so that a screen which fills the window is the video and nothing else.
const SCREEN_FRAGMENT = /* glsl */ `
layout(location = 1) out highp vec4 oKeep;
uniform sampler2D uLoop;
uniform vec4 uShown;
uniform sampler2D uFilm;
uniform vec4 uCrop;
uniform float uFilmK;
uniform float uLevel;
uniform float uPlain;
uniform vec2 uSize;
uniform vec3 uNormal;
varying vec2 vUv;
varying vec3 vSight;
vec3 pick(sampler2D t, vec2 at) { return texture2D(t, vec2(at.x, 1.0 - at.y)).rgb; }
void main() {
  vec2 at = vec2(vUv.x, 1.0 - vUv.y);
  vec2 loop = uShown.xy + at * uShown.zw;
  vec3 c = pick(uLoop, loop);
  if (uFilmK > 0.0) c = mix(c, pick(uFilm, uCrop.xy + loop * uCrop.zw), uFilmK);
  vec2 e = min(vUv, 1.0 - vUv) * uSize;
  float edge = 0.72 + 0.28 * smoothstep(0.0, 0.07, min(e.x, e.y));
  // the room in the glass: one soft band that slides as you move
  vec3 r = reflect(-normalize(vSight), uNormal);
  float band = smoothstep(0.16, 0.0, abs(at.x * 0.6 + at.y - 0.52 + r.x * 1.4)) * (1.0 - at.y);
  vec3 glass = vec3(0.55, 0.68, 0.9) * (0.012 + 0.03 * band);
  gl_FragColor = vec4(mix(c * edge * uLevel + glass, c, uPlain), 1.0);
  oKeep = vec4(0.0);
}`;

type Screen = { name: string; player: LoopPlayer; mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; level: number; aim: number; average: THREE.Vector3 };

/** The pose in front of a screen that fills the window with it. */
function closePose(name: string, form: Form, aspect: number, halfTan: number) {
  const place = layout.monitors[name][form];
  const { screen } = closeUp(place, layout.loops[layout.monitors[name].loop].centre, aspect);
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), place.ry * RAD);
  const eye = new THREE.Vector3((screen[0] + screen[2] / 2 - 0.5) * place.width, (0.5 - screen[1] - screen[3] / 2) * place.height, (screen[3] * place.height) / 2 / halfTan);
  return { position: eye.applyQuaternion(turn).add(new THREE.Vector3(...place.at)), turn };
}

/**
 * The camera for a view that has wandered to `drift` (-1 to 1 each way) and is `k` of the way from the chair to a screen.
 * dev/plates.html walks through the same poses to prove that the picture covers all of them.
 */
export function poseAt(camera: THREE.PerspectiveCamera, rest: THREE.PerspectiveCamera, drift: { x: number; y: number }, to: string, k: number, w: number, h: number) {
  Object.assign(camera, { fov: rest.fov, aspect: rest.aspect, near: 0.02, far: 30 });
  const [x, y] = [drift.x * DRIFT.x, drift.y * DRIFT.y];
  camera.position.copy(rest.position);
  camera.position.x += x;
  camera.position.y += y;
  camera.rotation.set(rest.rotation.x - Math.atan(y / DRIFT.pivot), Math.atan(x / DRIFT.pivot), 0, "YXZ");
  if (k > 0) {
    const form = formFor(w, h);
    const near = closePose(to, form, rest.aspect, Math.tan((rest.fov * RAD) / 2));
    const aim = new THREE.Vector3(...layout.monitors[to][form].at);
    // the screen grows by the same share every moment, rather than lunging at the end
    const far = camera.position.distanceTo(aim);
    const end = near.position.distanceTo(aim);
    const along = (far - far ** (1 - k) * end ** k) / (far - end);
    camera.position.lerp(near.position, along);
    camera.quaternion.slerp(near.turn, k);
  }
  camera.setViewOffset(w, h, 0, rest.view!.offsetY * (1 - k), w, h);
  camera.updateMatrixWorld();
}

export type StageOptions = {
  /** Nothing moves: the stills stand in for the loops and the view keeps still. */
  calm: boolean;
  /** Begin in front of this screen, rather than in the chair. */
  from?: string;
  /** After every frame in which the view moved. `away` is 0 in the chair and 1 at a screen. */
  onView: (camera: THREE.PerspectiveCamera, away: number) => void;
};

/** The desk, drawn. Throws where there is no WebGL. */
export function createStage(holder: HTMLElement, { calm, from, onView }: StageOptions) {
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.autoClear = false;
  holder.append(canvas);

  const glow = createGlow();
  let form: Form = "desktop";
  let world = new THREE.Scene();
  let screens: Screen[] = [];
  const players = new Map<string, LoopPlayer>();
  const none = new THREE.Texture();

  const target = new THREE.WebGLRenderTarget(1, 1, { count: 2, samples: 4 });
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: grainGLSL,
      depthTest: false,
      depthWrite: false,
      uniforms: { tScene: { value: target.textures[0] }, tDetail: { value: target.textures[1] }, uRes: { value: new THREE.Vector2() }, uCell: { value: 2 }, uSeed: { value: 0 }, uAmount: { value: 1 } },
    }),
  );
  quad.frustumCulled = false;
  const last = new THREE.Scene().add(quad);
  const flat = new THREE.OrthographicCamera();

  let w = 1;
  let h = 1;
  let ratio = 1;
  let rest = new THREE.PerspectiveCamera();
  const camera = new THREE.PerspectiveCamera();
  let words = { width: 0, height: 0 };
  const pointer = new THREE.Vector2();
  const drift = new THREE.Vector2();
  let awake: string | null = null;
  let over: THREE.Object3D | null = null;
  let steady = false;

  // the way to a screen: `k` is 0 in the chair and 1 there, `v` how fast it is going
  const trip = { to: from ?? "", k: from ? 1 : 0, v: 0, t: 1, k0: 0, v0: 0, k1: from ? 1 : 0, done: null as (() => void) | null };
  const film = { k: 0, fading: false, texture: none as THREE.Texture };

  const build = () => {
    const old = world;
    world = createWorld(form, glow);
    const before = new Map(screens.map((s) => [s.name, s]));
    screens = Object.entries(layout.monitors).map(([name, m], i) => {
      const place = m[form];
      const loop = layout.loops[m.loop];
      let player = players.get(m.loop);
      if (!player) players.set(m.loop, (player = createLoop(m.loop, form === "phone" ? 480 : 720)));
      const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), place.ry * RAD);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(place.width, place.height),
        new THREE.ShaderMaterial({
          vertexShader: SCREEN_VERTEX,
          fragmentShader: SCREEN_FRAGMENT,
          uniforms: {
            uLoop: { value: none },
            uShown: { value: new THREE.Vector4(...shownOn(place, loop.centre)) },
            uFilm: { value: none },
            uCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
            uFilmK: { value: 0 },
            uLevel: { value: 1 },
            uPlain: { value: 0 },
            uSize: { value: new THREE.Vector2(place.width, place.height) },
            uNormal: { value: normal },
          },
        }),
      );
      mesh.name = name;
      mesh.position.fromArray(place.at);
      mesh.rotation.y = place.ry * RAD;
      world.add(mesh);
      glow.uAt.value[i].fromArray(place.at);
      glow.uFacing.value[i].copy(normal);
      glow.uArea.value[i] = place.width * place.height;
      const old = before.get(name);
      return { name, player, mesh, level: old?.level ?? layout.light.idle, aim: 0, average: old?.average ?? new THREE.Vector3() };
    });
    for (const [name, player] of players)
      if (!screens.some((s) => s.player === player)) {
        player.dispose();
        players.delete(name);
      }
    // the old one goes only once the new one shares its shaders, or they would all be made again
    renderer.setRenderTarget(target);
    renderer.compile(world, camera);
    renderer.setRenderTarget(null);
    disposeWorld(old);
    aim();
    look = null;
    still = 0;
  };

  /** Who is lit, and who plays: everyone on a large screen, three at most on a phone, the ones that are awake first. */
  const aim = () => {
    const mine = (s: Screen) => layout.monitors[s.name].category === awake;
    for (const s of screens) s.aim = awake ? (mine(s) ? 1 : layout.light.others) : layout.light.idle;
    const order = [...screens].sort((a, b) => +(b.name === trip.to) - +(a.name === trip.to) || +mine(b) - +mine(a) || +layout.monitors[b.name].main - +layout.monitors[a.name].main);
    const few = form === "phone" ? 3 : order.length;
    order.forEach((s, i) => (i < few && !calm && !document.hidden && running ? s.player.play() : s.player.pause()));
  };

  const a = new THREE.Vector3();
  const pose = (k: number) => poseAt(camera, rest, drift, trip.to, k, w, h);

  let raf = 0;
  let running = true;
  let before = 0;
  let clock = 0;
  let sampled = 0;
  let turn = 0;
  let still = 0;
  let slow = 0;
  /** What the view was when it was last reported. */
  let look: string | null = null;

  const draw = () => {
    const u = quad.material.uniforms;
    u.uCell.value = layout.grain.cell * ratio;
    u.uAmount.value = layout.grain.amount * (1 - trip.k);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(world, camera);
    renderer.setRenderTarget(null);
    renderer.render(last, flat);
    if (over) {
      renderer.clearDepth();
      renderer.render(over, camera);
    }
  };

  const step = (now: number) => {
    raf = running ? requestAnimationFrame(step) : 0;
    const dt = Math.min((now - before) / 1000, 0.05);
    before = now;
    clock += dt;
    let moving = false;

    if (trip.t < 1) {
      moving = true;
      // one smooth curve from wherever it was, at the speed it had, to a standstill at the other end
      const s = (trip.t = Math.min(1, trip.t + dt / PUSH));
      const [s2, s3] = [s * s, s * s * s];
      const k = (2 * s3 - 3 * s2 + 1) * trip.k0 + (s3 - 2 * s2 + s) * trip.v0 * PUSH + (3 * s2 - 2 * s3) * trip.k1;
      const at = THREE.MathUtils.clamp(k, 0, 1);
      if (dt > 0) trip.v = (at - trip.k) / dt;
      trip.k = s === 1 ? trip.k1 : at;
    }

    if (!calm && !steady) {
      const want = form === "phone" ? a.set(Math.sin(clock * 0.31) * 0.6, Math.sin(clock * 0.23 + 1) * 0.6, 0) : a.set(pointer.x, pointer.y, 0);
      const ease = 1 - Math.exp(-dt * 1.7);
      const [dx, dy] = [(want.x - drift.x) * ease, (want.y - drift.y) * ease];
      drift.x += dx;
      drift.y += dy;
      if (Math.abs(dx) + Math.abs(dy) > 2e-5) moving = true;
    }

    // a few colours at a time: each screen is looked at eight times a second
    if (clock - sampled > 1 / 8 / screens.length) {
      sampled = clock;
      const s = screens[turn++ % screens.length];
      s.player.average(s.average);
    }

    if (film.fading) {
      film.k = Math.max(0, film.k - dt / 0.5);
      moving = true;
      if (film.k === 0) {
        film.fading = false;
        film.texture.dispose();
        film.texture = none;
      }
    }

    screens.forEach((s, i) => {
      const going = s.name === trip.to ? trip.k : 0;
      const want = s.name === trip.to && trip.k1 === 1 ? 1 : s.aim;
      if (s.level !== want) {
        moving = true;
        const most = dt / WAKE;
        s.level += THREE.MathUtils.clamp(want - s.level, -most, most);
      }
      const u = s.mesh.material.uniforms;
      u.uLoop.value = s.player.texture();
      u.uLevel.value = s.level;
      u.uPlain.value = going * going * (3 - 2 * going);
      u.uFilmK.value = s.name === trip.to ? film.k : 0;
      u.uFilm.value = film.texture;
      // as bright as it looks, so the table answers to the same change you see on the screen
      glow.uGives.value[i].copy(s.average).multiplyScalar(layout.light.screens * 11 * s.level ** 2.2);
    });

    // while nothing moves but the loops, half the frames will do
    still = moving ? 0 : still + 1;
    if (still > 2 && still % 2) return;
    pose(trip.k);
    draw();
    const seen = [camera.position.x, camera.position.y, trip.k, w, h].map((n) => n.toFixed(5)).join();
    if (seen !== look) {
      look = seen;
      onView(camera, trip.k);
    }

    // a machine that cannot keep up gets fewer pixels rather than fewer frames
    slow = Math.max(0, slow + (dt > 0.03 ? 1 : -0.5));
    if (slow > 40 && ratio > 1 && trip.t === 1) {
      slow = 0;
      ratio = Math.max(1, ratio * 0.8);
      size();
    }

    if (trip.t === 1 && trip.done) {
      const done = trip.done;
      trip.done = null;
      done();
    }
  };

  const size = () => {
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    const full = renderer.getDrawingBufferSize(quad.material.uniforms.uRes.value);
    target.setSize(full.x, full.y);
  };

  const run = (on: boolean) => {
    running = on && !document.hidden;
    cancelAnimationFrame(raf);
    raf = 0;
    aim();
    if (!running) return;
    before = performance.now();
    raf = requestAnimationFrame(step);
  };
  let wanted = true;
  const onHide = () => run(wanted);
  document.addEventListener("visibilitychange", onHide);
  // a browser that held the loops back lets them go after the first touch or key
  const nudge = () => running && aim();
  window.addEventListener("pointerdown", nudge);
  window.addEventListener("keydown", nudge);

  const go = (k: number, done: () => void) => {
    Object.assign(trip, { t: 0, k0: trip.k, v0: trip.v, k1: k, done });
    aim();
  };

  const stage = {
    renderer,
    camera,
    get world() {
      return world;
    },
    get rest() {
      return rest;
    },
    /** All the stills are in, so there is a whole picture to show. */
    loaded: () => Promise.all([...players.values()].map((p) => p.loaded)),
    resize(width: number, height: number, name: { width: number; height: number }) {
      [w, h, words] = [width, height, name];
      const next = formFor(w, h);
      ratio = Math.min(window.devicePixelRatio || 1, next === "phone" ? 1.5 : 2);
      rest = deskCamera(w, h, words);
      size();
      if (next !== form || !screens.length) {
        form = next;
        // the phone has smaller files
        for (const p of players.values()) p.dispose();
        players.clear();
        build();
      }
      look = null;
      still = 0;
      pose(trip.k);
    },
    /** The layout has changed. */
    rebuild() {
      rest = deskCamera(w, h, words);
      build();
      pose(trip.k);
    },
    wake(category: string | null) {
      awake = category;
      aim();
    },
    point: (x: number, y: number) => void pointer.set(x, y),
    /** For the edit mode: something drawn on top of everything, untouched by the grain, and a view that keeps still. */
    overlay(o: THREE.Object3D | null) {
      over = o;
      steady = true;
      drift.set(0, 0);
    },
    /** To a screen. `done` is called once it fills the window. */
    push(name: string, done: () => void) {
      if (trip.k === 0) trip.to = name;
      go(1, done);
    },
    /** Back to the chair, from wherever it is. */
    pull(done: () => void) {
      go(0, done);
      if (film.k === 0) return;
      film.fading = true;
    },
    /** Shows a film from a tunnel on the screen ahead instead of its loop. */
    show(it: Film) {
      const video = it.source instanceof HTMLVideoElement;
      const texture = video ? new THREE.VideoTexture(it.source as HTMLVideoElement) : new THREE.Texture(it.source);
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      Object.assign(film, { k: 1, fading: false, texture });
      screens.find((s) => s.name === trip.to)!.mesh.material.uniforms.uCrop.value.set(...cropOf(it.key, layout.monitors[trip.to]));
    },
    /** What is on this screen right now, for a tunnel to carry on with. */
    carry(name: string) {
      const s = screens.find((it) => it.name === name)!;
      const m = layout.monitors[name];
      const loop = layout.loops[m.loop];
      const { player } = s;
      return {
        key: loop.film,
        source: player.source(),
        at: (ahead = 0) => filmAt(loop, player.time() + ahead),
        window: closeUp(m[form], loop.centre, w / h).loop,
      };
    },
    run(on: boolean) {
      wanted = on;
      run(on);
    },
    dispose() {
      cancelAnimationFrame(raf);
      running = false;
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pointerdown", nudge);
      window.removeEventListener("keydown", nudge);
      for (const p of players.values()) p.dispose();
      disposeWorld(world);
      film.texture.dispose();
      none.dispose();
      target.dispose();
      quad.geometry.dispose();
      quad.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
  return stage;
}
export type Stage = ReturnType<typeof createStage>;

/** The part of a film that fills the window when this screen does. */
export const landing = (name: string, key: FilmKey, w: number, h: number): Part => {
  const m = layout.monitors[name];
  return partOf(cropOf(key, m), closeUp(m[formFor(w, h)], layout.loops[m.loop].centre, w / h).loop);
};

/** The screen under a point of the window, if any. The nearest one wins. */
export function screenAt(x: number, y: number, camera: THREE.PerspectiveCamera, w: number, h: number) {
  const form = formFor(w, h);
  const hits = Object.entries(layout.monitors).filter(([, m]) => {
    const c = screenCorners(m[form], -0.012).map((p) => p.project(camera)).map((p) => [((p.x + 1) * w) / 2, ((1 - p.y) * h) / 2]);
    return c.every((p, i) => {
      const n = c[(i + 1) % 4];
      return (n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0]) >= 0;
    });
  });
  const far = (m: (typeof hits)[number][1]) => camera.position.distanceTo(new THREE.Vector3(...m[form].at));
  return hits.sort((p, n) => far(p[1]) - far(n[1]))[0]?.[0] ?? null;
}
