// Night street. Three buildings, one per category, all built the same way: every film inside, the category's name on the roof.
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Font, type FontData } from "three/addons/loaders/FontLoader.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LOOK, LOOP, SHARPEST } from "../config";
import { groups, reel, type Group } from "../reel";
import { stacks } from "./stacks";
import { rng, canvas, NAMES, makeNames } from "./signs";

// size: metres per stack unit, chosen so all three walls of film are 4.2 m high. base: height of the lowest film.
const PLACES = ([
  { name: "sport", x: -5.25, z: 1.2, turn: 0.38, size: 2.9 },
  { name: "people", x: 0, z: 1.5, turn: 0, size: 2.9 },
  { name: "brands", x: 5.25, z: 1.2, turn: -0.38, size: 2.62 },
] satisfies { name: Group; x: number; z: number; turn: number; size: number }[]).map((p) => ({ ...p, base: 1.72 }));
const WHITE = "#d8fff8"; // every name, on every building

const { clamp, lerp } = THREE.MathUtils;
const ease = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const C = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k);

type Place = (typeof PLACES)[number] & {
  group: THREE.Group;
  W: number;
  H: number;
  top: number;
  blur: number;
  dim: number;
  /** the values of each of its screens */
  mats: Record<"blur" | "dim" | "led", THREE.IUniform<number>>[];
  color: THREE.Color;
  /** the color and strength its films are casting now */
  want?: THREE.Color;
  level?: number;
  beat?: number;
  map: THREE.IUniform<THREE.Texture>;
  video: HTMLVideoElement;
  light: THREE.PointLight;
  air: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  hit: THREE.Mesh;
  word: THREE.MeshBasicMaterial;
  names: THREE.MeshBasicMaterial;
};

/** The letters: outlines for the names on the roofs, and the same face for the lines under the films. */
export async function loadLetters() {
  const face = new FontFace("Anton", "url(fonts/anton-latin-400-normal.woff2)");
  const [data] = await Promise.all([
    fetch("fonts/anton.json").then((r) => r.json() as Promise<FontData>),
    face.load().then((f) => document.fonts.add(f), () => {}),
  ]);
  return new Font(data);
}

export function createStreet(root: HTMLElement, anton: Font) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // every listener goes when this does
  const gone = new AbortController();
  const { signal } = gone;
  const blobs: string[] = [];

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NoToneMapping;
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  const FOG = C("#050509");
  scene.fog = new THREE.FogExp2(FOG, LOOK.fog);
  const camera = new THREE.PerspectiveCamera(LOOK.fov, 1, 0.1, 160);
  const r = rng(11);
  const time = { value: 0 };

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = scene) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const steel = new THREE.MeshStandardMaterial({ color: "#1d1d24", roughness: 0.45, metalness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: "#0c0c11", roughness: 0.8, metalness: 0.1 });
  // a lamp right beside a pole must not burn a hole in the picture
  const calm = (m: THREE.MeshStandardMaterial) => {
    m.onBeforeCompile = (s) => (s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = min(outgoingLight, vec3(0.7));\n#include <opaque_fragment>"));
    return m;
  };
  [steel, dark].forEach(calm);

  /* ---------- sky and city behind ---------- */

  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 90),
    new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 v; void main(){ float h=v.y; vec3 c=mix(vec3(.020,.017,.032),vec3(.005,.006,.010),smoothstep(0.,.4,h)); gl_FragColor=vec4(c,1.); }`,
    }),
  );
  sky.position.set(0, 40, -75);
  scene.add(sky);

  const focusGLSL = `
    vec4 soft(sampler2D t, vec2 uv, float blur){
      if(blur<.02) return texture2D(t,uv);
      float l=blur*4.2; vec2 s=blur*5.5/vec2(textureSize(t,0)); vec4 c=textureLod(t,uv,l)*2.;
      for(int i=0;i<6;i++){ float a=float(i)*1.0472; c+=textureLod(t,uv+vec2(cos(a),sin(a))*s*2.2,l); }
      return c/8.;
    }`;
  const plain = `varying vec2 v; varying float d; void main(){ v=uv; vec4 p=modelViewMatrix*vec4(position,1.); d=-p.z; gl_Position=projectionMatrix*p; }`;

  /* ---------- soft light in the air ---------- */

  const puff = canvas(128, 128, (g) => {
    const l = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let k = 0; k <= 12; k++) l.addColorStop(k / 12, `rgba(255,255,255,${(Math.exp(-((k / 12) ** 2) * 5) - Math.exp(-5)) / (1 - Math.exp(-5))})`);
    g.fillStyle = l;
    g.fillRect(0, 0, 128, 128);
  });
  const halo = (color: string, k: number, x: number, y: number, z: number, w: number, h: number, parent: THREE.Object3D = scene) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: puff, color: C(color, k), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  /* ---------- the films ---------- */

  const screenShader = {
    vertexShader: plain,
    fragmentShader: `uniform sampler2D map; uniform vec4 rect; uniform vec2 size; uniform float time,blur,dim,led; varying vec2 v; varying float d; ${focusGLSL}
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){
        vec2 uv=vec2(v.x,1.-v.y);
        // the picture is made of lamps: 64 of them to a metre
        vec2 g=uv*size*64.; vec2 cell=floor(g); vec2 f=fract(g)-.5;
        float seen=clamp(1.-max(fwidth(g.x),fwidth(g.y))*1.15,0.,1.)*led;
        vec2 at=mix(uv,(cell+.5)/(size*64.),seen);
        vec2 t=rect.xy+clamp(at,.004,.996)*rect.zw; t.y=1.-t.y;
        vec3 c=pow(soft(map,t,blur*.8).rgb,vec3(2.2));
        float lamp=smoothstep(.56,.18,length(f));
        c*=mix(1.,lamp*2.1+.1,seen*.85);
        // built from half-metre cabinets: thin seams, and no two exactly as bright
        vec2 cab=uv*size/.5; vec2 e=abs(fract(cab)-.5); vec2 w=fwidth(cab);
        float seam=max(smoothstep(.5-w.x*1.3,.5,e.x),smoothstep(.5-w.y*1.3,.5,e.y));
        c*=1.-.2*seam*led; c*=1.+(h(floor(cab))-.5)*.13*led;
        // slow refresh band, deeper blacks that still glow a little, light falling off at the edge
        float band=sin((uv.y*1.4-time*.16)*6.2831); c*=1.+.045*band*led;
        vec2 b=smoothstep(vec2(0.),vec2(.035)/size,uv)*smoothstep(vec2(0.),vec2(.035)/size,1.-uv);
        c*=mix(.55,1.,b.x*b.y);
        c=c*1.34+vec3(.006,.007,.010);
        gl_FragColor=vec4(c*dim,1.);
      }`,
  };

  const loader = new THREE.TextureLoader();
  const sampler = Object.assign(document.createElement("canvas"), { width: 4, height: 4 }).getContext("2d", { willReadFrequently: true })!;
  const places: Place[] = [];

  for (const p of PLACES) {
    const s = stacks[p.name];
    const group = new THREE.Group();
    group.position.set(p.x, 0, p.z);
    group.rotation.y = p.turn;
    scene.add(group);
    const W = s.w * p.size, H = s.h * p.size, top = p.base + H;
    const place = { ...p, group, W, H, top, blur: p.name === "people" ? 0 : LOOK.rest, dim: 1, mats: [], color: C(WHITE) } as unknown as Place; // the rest is filled in below
    places.push(place);

    // poster first, the moving version as soon as it can play
    const tune = (t: THREE.Texture) => {
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 8;
      return t;
    };
    const map = { value: tune(loader.load(`${LOOP.folder}/stack-${p.name}.jpg`, (t) => measure(place, t.image))) };
    place.map = map;
    const video = Object.assign(document.createElement("video"), { src: `${LOOP.folder}/stack-${p.name}.mp4`, muted: true, loop: true, playsInline: true, preload: "auto" });
    place.video = video;
    // some embedded previews refuse to stream a file into a video tag: fetch it whole instead
    const whole = async () => {
      const file = await fetch(`${LOOP.folder}/stack-${p.name}.mp4`, { signal }).then((x) => x.blob());
      blobs.push((video.src = URL.createObjectURL(file)));
      if (!still) await video.play();
    };
    video.addEventListener("error", () => whole().catch(() => {}), { once: true, signal });
    const swap = () => {
      if (signal.aborted) return;
      const t = tune(new THREE.VideoTexture(video));
      t.needsUpdate = true;
      map.value.dispose();
      map.value = t;
    };
    // only once a real frame is there, otherwise the screens go black for a moment
    video.addEventListener("playing", () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(swap) : setTimeout(swap, 120)), { once: true, signal });
    if (!still) video.play().catch(() => signal.aborted || addEventListener("pointerdown", () => video.play().catch(() => {}), { once: true, signal }));

    for (const c of s.screens) {
      const w = c.w * p.size, h = c.h * p.size;
      const x = (c.x + c.w / 2) * p.size - W / 2, y = top - (c.y + c.h / 2) * p.size;
      const mat = new THREE.ShaderMaterial({
        ...screenShader,
        uniforms: { map, rect: { value: new THREE.Vector4(...c.uv) }, size: { value: new THREE.Vector2(w, h) }, time, blur: { value: 0 }, dim: { value: 1 }, led: { value: LOOK.led } },
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.03, h - 0.03), mat);
      m.position.set(x, y, 0.121);
      group.add(m);
      place.mats.push(mat.uniforms as unknown as Place["mats"][number]);
      // a cabinet with a lip, so the picture sits inside something
      box(w + 0.05, h + 0.05, 0.2, x, y, 0.01, steel, group);
      for (const k of [-1, 1]) {
        box(0.03, h + 0.05, 0.07, x + (k * (w + 0.02)) / 2, y, 0.13, steel, group);
        box(w + 0.05, 0.03, 0.07, x, y + (k * (h + 0.02)) / 2, 0.13, steel, group);
      }
    }
    // frame that carries them
    for (const k of [-1, 1]) {
      box(0.11, top + 0.1, 0.11, k * (W / 2 + 0.1), (top + 0.1) / 2, -0.1, steel, group);
      for (let y = 0.5; y < top; y += 0.62) {
        const strut = box(0.035, 0.68, 0.035, k * (W / 2 + 0.1), y, -0.34, steel, group);
        strut.rotation.x = 0.72 * (Math.round(y / 0.62) % 2 ? 1 : -1);
      }
      box(0.06, top, 0.06, k * (W / 2 + 0.1), top / 2, -0.58, steel, group);
    }

    place.light = new THREE.PointLight("#ffffff", 14, 0, 2);
    place.light.position.set(0, p.base + H * 0.45, 2.3);
    group.add(place.light);
    place.air = halo("#ffffff", 0.16, 0, p.base + H * 0.5, 0.7, W * 2.1, H * 1.7, group);
    place.hit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, top + 1.7, 0.6), new THREE.MeshBasicMaterial({ visible: false }));
    place.hit.position.y = (top + 1.7) / 2;
    place.hit.userData.place = places.length - 1;
    group.add(place.hit);
  }

  // the light a place throws on the street is the colour of what it is playing
  function measure(place: Place, image: CanvasImageSource) {
    try {
      sampler.drawImage(image, 0, 0, 4, 4);
      const d = sampler.getImageData(0, 0, 4, 4).data;
      let a = 0, b = 0, c = 0;
      for (let i = 0; i < 64; i += 4) (a += d[i]), (b += d[i + 1]), (c += d[i + 2]);
      const m = Math.max(a, b, c, 1);
      place.want = new THREE.Color((a / m) ** 1.6, (b / m) ** 1.6, (c / m) ** 1.6);
      place.level = 0.55 + Math.min(1, m / 16 / 150) * 0.7;
    } catch {}
  }

  /* ---------- the city: towers whose walls are made of light ---------- */

  const HUE: Record<string, [string, string]> = { violet: ["#8d4dff", "#ff5fd2"], rose: ["#ff3f9e", "#8a5bff"], teal: ["#4fe3d2", "#c9fff4"], ice: ["#9fc8ff", "#effcff"], blue: ["#3d62ff", "#9b7bff"] };
  const parts: THREE.BufferGeometry[] = [], haze: [x: number, y: number, z: number, w: number, h: number, c: THREE.Color, k: number][] = [];
  // power: 0 is a dark mass that only cuts the others off, 1 is the brightest wall in town
  const tower = (x: number, z: number, w: number, h: number, d: number, power: number, hue: string, turn = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const n = g.attributes.uv.count, seed = r() * 50;
    const [a, b] = HUE[hue].map((c) => C(c));
    const wall: number[] = [], info: number[] = [], ca: number[] = [], cb: number[] = [];
    for (let i = 0; i < n; i++) {
      const f = Math.floor(i / 4), side = f < 2 ? d : w; // faces come as right, left, top, bottom, front, back
      wall.push(g.attributes.uv.getX(i) * side, g.attributes.uv.getY(i) * h);
      info.push(seed + f * 7.3, f === 2 || f === 3 ? 0 : power * (f === 4 ? 1 : 0.8), h);
      ca.push(a.r, a.g, a.b);
      cb.push(b.r, b.g, b.b);
    }
    const set = (k: string, v: number[], s: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(v, s));
    set("wall", wall, 2), set("info", info, 3), set("ca", ca, 3), set("cb", cb, 3);
    g.rotateY(turn).translate(x, h / 2, z);
    parts.push(g);
    if (power > 0.25) haze.push([x, h * 0.52, Math.min(z + d / 2 + 0.6, -1.2), w * (z > -5 ? 2.6 : 3.6), h * 1.3, a, power]); // always behind the films
  };
  // in the gaps, where the eye goes past the three buildings
  tower(-4.3, -8.2, 2.5, 13.5, 3, 1, "violet", 0.1);
  tower(-6.4, -12, 2.2, 10, 3, 0.55, "blue", 0.1);
  tower(-2.5, -14, 2, 9, 3, 0.45, "rose");
  tower(4.5, -8.8, 2.6, 11, 3, 0.85, "teal", -0.1);
  tower(6.9, -12.5, 2.4, 14.5, 3, 0.6, "ice", -0.1);
  tower(2.6, -15, 2, 12, 3, 0.4, "blue");
  tower(0.2, -17, 3.4, 16, 3, 0.3, "ice");
  // the two sides of the street, seen along their length
  const left = ["rose", "violet", "blue", "violet", "ice"], right = ["ice", "teal", "violet", "ice", "blue"];
  for (const [s, hues] of [[-1, left], [1, right]] as const) {
    for (let z = 4.5, i = 0; z > -30; i++) {
      const d = 2.2 + r() * 2.6, w = 3.5, set = r() * 1.7;
      tower(s * (8.3 + set + w / 2), z - d / 2, w, 6.5 + r() * 8, d - 0.3, i % 4 === 2 ? 0 : 0.45 + r() * 0.5, hues[i % 5]);
      z -= d;
    }
  }
  // and the far end
  for (let i = 0; i < 24; i++) tower(-40 + i * 3.4 + r() * 1.4, -26 - r() * 22, 2.4 + r() * 2.4, 8 + r() * 17, 4, r() < 0.4 ? 0 : 0.25 + r() * 0.4, ["violet", "ice", "blue", "teal", "rose"][Math.floor(r() * 5)]);

  const city = new THREE.ShaderMaterial({
    uniforms: { film: { value: places[1].map }, filmB: { value: places[0].map }, time, behind: { value: LOOK.behind }, soft: { value: 0 }, fog: { value: LOOK.fog }, mist: { value: FOG } },
    vertexShader: `attribute vec2 wall; attribute vec3 info,ca,cb; varying vec2 p; varying vec3 a,b; varying vec3 k; varying float d;
      void main(){ p=wall; k=info; a=ca; b=cb; vec4 q=modelViewMatrix*vec4(position,1.); d=-q.z; gl_Position=projectionMatrix*q; }`,
    fragmentShader: `uniform sampler2D film,filmB; uniform float time,behind,soft,fog; uniform vec3 mist; varying vec2 p; varying vec3 a,b; varying vec3 k; varying float d;
      float h(vec2 q){ q=fract(q*vec2(123.34,456.21)+k.x*.137); q+=dot(q,q+45.32); return fract(q.x*q.y); }
      float luma(sampler2D t,vec2 u,float l){ return dot(textureLod(t,u,l).rgb,vec3(.3,.59,.11)); }
      void main(){
        vec3 o=vec3(0.);
        if(k.y>.01){
          vec2 w=fwidth(p); vec2 q=p;
          // now and then a strip of wall slips sideways, like a bad signal
          float beat=floor(time*.7+k.x), strip=floor(q.y*3.1);
          q.x+=step(.93,h(vec2(strip,beat)))*(h(vec2(beat,strip))-.5)*1.1*step(fract(time*.7+k.x),.16);
          // light gathers in clusters, and most of the wall stays black
          float mass=h(floor(vec2(q.x/2.6,q.y/3.4)+.5)+31.); vec2 m=abs(fract(vec2(q.x/2.6,q.y/3.4)+.5)-.5)*2.; mass*=1.-.5*max(m.x,m.y);
          // the wall is cut into panels, each of its own kind
          float col=floor(q.x/.62); float tall=mix(.7,2.9,h(vec2(col,3.))); vec2 P=vec2(q.x/.62,q.y/tall+h(vec2(col,6.))); vec2 id=floor(P), f=fract(P);
          float kind=h(id+2.), tone=h(id+9.), on=smoothstep(.20,.34,h(id+5.)*.55+mass*.62);
          float gap=smoothstep(0.,.04+w.x,f.x)*smoothstep(0.,.04+w.x,1.-f.x)*smoothstep(0.,.015+w.y,f.y)*smoothstep(0.,.015+w.y,1.-f.y);
          // thin tall streaks, a few of them burning white
          float far_=clamp(w.x/.05*.8,0.,1.);
          float cx=floor(q.x/.05), len=mix(.35,2.4,h(vec2(cx,1.))), sq=q.y/len+h(vec2(cx,4.))*7.; float s=h(vec2(cx,floor(sq)));
          float streak=mix(pow(s,6.)*3.4*smoothstep(0.,.2,fract(sq))*smoothstep(0.,.5,1.-fract(sq)),.30*h(vec2(floor(q.x/.2),floor(q.y/.9)))*1.6,far_);
          // dashes of every length, in short paragraphs of light
          float ry=floor(q.y/.055), para=step(.45,h(vec2(floor(ry/7.),id.x+8.))); float ends=h(vec2(ry,id.x))*.85+.1;
          float dash=para*step(f.x,ends)*step(.42,fract(q.y/.055))*step(.16,h(vec2(floor(q.x/.045),ry+2.)));
          dash=mix(dash,para*.26,clamp(w.y/.055*.8,0.,1.))*mix(.5,1.5,h(vec2(ry,5.)));
          // his own footage, torn into strips and blown out until only its light is left
          vec2 u=vec2(mix(.06,.42,f.x),mix(.10,.60,f.y)); float row=floor(q.y*14.); u.x=clamp(u.x+(h(vec2(row,beat))-.5)*.05+step(.86,h(vec2(row,2.)))*.12,.01,.47);
          vec3 pic=tone>.45?vec3(luma(film,u+vec2(.02,0.),3.4),luma(film,u,3.4),luma(film,u-vec2(.02,0.),3.4)):vec3(luma(filmB,u*1.25+vec2(.02,0.),3.4),luma(filmB,u*1.25,3.4),luma(filmB,u*1.25-vec2(.02,0.),3.4));
          pic=pow(pic,vec3(2.4))*3.2*mix(.35,1.2,step(.3,fract(q.y*9.)));
          vec3 tint=mix(a,b,smoothstep(.25,.75,tone));
          float e=kind<.50?streak:kind<.74?dash*.9:0.;
          vec3 lit=tint*e+vec3(1.)*pow(max(e-.7,0.),1.6)*1.3; if(kind>=.74) lit=pic*mix(tint,vec3(1.),.12);
          lit*=on*gap;
          float y=p.y/k.z; float swell=(.3+.7*smoothstep(.04,.34,y))*(1.-smoothstep(.70,1.,y)*.8);
          lit*=swell*mix(.35,1.6,mass);
          lit=mix(lit,tint*.16*on*swell*mass*1.6,soft*.75);
          o=lit*k.y*behind*1.5+tint*.004*k.y;
        }
        o+=vec3(.0016,.0016,.003);
        gl_FragColor=vec4(mix(mist,o,exp(-d*fog)),1.);
      }`,
  });
  city.uniforms.film = places[1].map; // shared, so the walls switch to moving pictures with the films
  city.uniforms.filmB = places[0].map;
  scene.add(new THREE.Mesh(mergeGeometries(parts), city));
  const mists = haze.map(([x, y, z, w, h, c, k]) => {
    const m = halo("#ffffff", 1, x, y, z, w, h);
    m.material.color.copy(c).multiplyScalar(0.15 * k * LOOK.haze);
    return { m, base: m.material.color.clone() };
  });
  // conduits that run between the towers, the thin bent lines of the far walls
  {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 26; i++) {
      const s = i % 2 ? 1 : -1, z = -5 - r() * 6, y = 2 + r() * 8, x = s * (2.2 + r() * 2), l = 1.2 + r() * 3, up = (r() - 0.5) * 1.2;
      for (let k = 0; k < 3; k++) {
        const o = k * 0.09, q = [[x, y + o], [x + s * l * 0.5, y + o], [x + s * (l * 0.5 + Math.abs(up)), y + o + up], [x + s * (l + 1), y + o + up]];
        for (let j = 0; j < 3; j++) pts.push(new THREE.Vector3(q[j][0], q[j][1], z), new THREE.Vector3(q[j + 1][0], q[j + 1][1], z));
      }
    }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: "#3b4266", transparent: true, opacity: 0.5 })));
  }

  /* ---------- the three names, and the films inside ---------- */

  const wall = calm(new THREE.MeshStandardMaterial({ color: "#1a1a22", roughness: 0.6, metalness: 0.25 }));
  const edge = calm(new THREE.MeshStandardMaterial({ color: "#7d8288", roughness: 0.45, metalness: 0.9 }));
  for (const p of places) {
    const { group: g, W, top } = p;
    const y0 = top + 0.42, tall = 1.02, gap = 0.075, wide = 0.94;
    const word = [...p.name.toUpperCase()].map((c) => {
      const t = new TextGeometry(c, { font: anton, size: tall, depth: 0.2, curveSegments: 8 });
      t.computeBoundingBox();
      return t;
    });
    const span = ({ boundingBox: b }: TextGeometry) => (b!.max.x - b!.min.x) * wide;
    const length = word.reduce((a, t) => a + span(t) + gap, -gap);
    const front = new THREE.MeshBasicMaterial({ color: C(WHITE), fog: false });
    let x = -length / 2;
    for (const t of word) {
      const m = new THREE.Mesh(t, [front, edge]);
      m.scale.x = wide;
      m.position.set(x - t.boundingBox!.min.x * wide, y0, -0.02);
      x += span(t) + gap;
      g.add(m);
    }
    p.word = front;
    halo("#8ff0e6", 0.03, 0, y0 + 0.5, 0.5, length * 1.9, 3.2, g);
    const glow = new THREE.PointLight(WHITE, 7, 0, 2);
    glow.position.set(0, y0 + 0.5, 1.3);
    g.add(glow);
    // the scaffold that holds the letters up
    for (let i = 0; i <= 10; i++) {
      const px = -W / 2 + (i * W) / 10;
      box(0.03, 1.5, 0.03, px, top + 0.8, -0.3, steel, g);
      if (i < 10) box(0.022, Math.hypot(W / 10, 0.7), 0.022, px + W / 20, top + 0.72, -0.3, steel, g).rotation.z = (i % 2 ? 1 : -1) * Math.atan2(W / 10, 0.7);
    }
    for (const y of [0.32, 0.95, 1.5]) box(W + 0.2, 0.035, 0.035, 0, top + y, -0.26, steel, g);
    box(W + 0.3, 0.06, 0.5, 0, top + 0.36, 0, steel, g);
    // one line of film names, the same size on all three
    box(NAMES.width + 0.08, NAMES.height + 0.08, 0.3, 0, 1.44, 0.1, dark, g);
    const names = new THREE.Mesh(new THREE.PlaneGeometry(NAMES.width, NAMES.height), new THREE.MeshBasicMaterial({ map: makeNames(groups.find(({ id }) => id === p.name)!.slugs.map((slug) => reel.find((f) => f.slug === slug)!.title)), color: C("#ffffff", 1.25) }));
    names.position.set(0, 1.44, 0.256);
    g.add(names);
    p.names = names.material;
    // and one plain wall, straight down to the road
    box(W + 0.3, 1.26, 0.36, 0, 0.63, 0.02, wall, g);
  }

  /* ---------- the road ---------- */

  const road = new Reflector(new THREE.PlaneGeometry(90, 80), {
    textureWidth: 1024,
    textureHeight: 576,
    clipBias: 0.002,
    multisample: 2,
    shader: {
      name: "WetRoad",
      uniforms: {
        color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time, wet: { value: LOOK.wet }, grid: { value: LOOK.grid }, haze: { value: FOG }, fog: { value: LOOK.fog },
        spill: { value: [0, 1, 2].map(() => new THREE.Color()) }, at: { value: PLACES.map((p) => new THREE.Vector2(p.x, p.z)) },
      },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 m; varying vec3 w; varying float d; void main(){ m=textureMatrix*vec4(position,1.); w=(modelMatrix*vec4(position,1.)).xyz; vec4 p=viewMatrix*vec4(w,1.); d=-p.z; gl_Position=projectionMatrix*p; }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 color,haze,spill[3]; uniform vec2 at[3]; uniform float time,wet,grid,fog; varying vec4 m; varying vec3 w; varying float d;
        float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ return n(p)*.5+n(p*2.1+7.)*.27+n(p*4.3+3.)*.15+n(p*9.1)*.08; }
        float line(float x,float w){ float e=abs(fract(x-.5)-.5), a=fwidth(x); return (1.-smoothstep(w,w+a*1.4,e))*clamp(w*2.6/(w+a),0.,1.); }
        // drops land at random and each sends out one ring that weakens as it grows
        vec2 rings(vec2 p){ vec2 o=vec2(0.); for(int a=0;a<2;a++){ vec2 q=p*(a==0?1.5:2.3)+float(a)*17.; vec2 i=floor(q); float s=h(i), T=time*.9+s*9., n=floor(T), f=fract(T);
            vec2 c=vec2(h(i+n*1.7),h(i+n*2.9+4.))*.5+.25; vec2 e=fract(q)-c; float l=length(e), R=f*.30; float k=sin((l-R)*62.)*exp(-pow((l-R)*26.,2.))*(1.-f); o+=normalize(e+.0001)*k; } return o; }
        void main(){
          vec2 g=w.xz; vec2 tile=g/1.25; vec2 id=floor(tile);
          float pool=smoothstep(.44,.60,fbm(g*vec2(.34,.5)+2.3)); // standing water
          float rough=mix(1.,.10,pool);
          // every slab was laid by hand, so each one mirrors a slightly different piece of the street
          vec2 tilt=(vec2(h(id),h(id+9.7))-.5)*vec2(.014,.05)*(1.-pool);
          vec2 grit=(vec2(n(g*38.),n(g*38.+31.))-.5)*.011*rough;
          vec2 wave=vec2(sin(g.x*9.+time*1.1+n(g*3.)*5.),cos(g.y*7.-time*.9+n(g*2.+4.)*5.))*.0011*pool;
          vec2 uv=m.xy/m.w+tilt+grit+wave+rings(g)*vec2(.006,.012)*(.35+.65*pool)*exp(-d*.07);
          // wet stone smears light up and down far more than sideways
          float j=h(gl_FragCoord.xy*.37)-.5; vec3 c=vec3(0.); float s=0.;
          for(int i=-7;i<=7;i++){ float k=(float(i)+j)/7.; float q=exp(-k*k*2.2); vec2 o=vec2(k*.0016,k*.115*rough+k*.004); c+=min(textureLod(tDiffuse,uv+o,rough*2.4).rgb,vec3(3.2))*q; s+=q; }
          c/=s;
          vec3 wide=textureLod(tDiffuse,uv+vec2(0.,.03),6.).rgb;
          float flat_=clamp((cameraPosition.y-w.y)/d,0.,1.); float fres=.02+.98*pow(1.-flat_,5.); float shine=(.30+.80*fres)*mix(.74,1.1,pool)*wet; // water mirrors more the flatter you look at it
          float stone=.55+.6*n(g*5.)+.35*h(id+3.);
          // light lying on the road in front of each place
          vec3 lit=vec3(0.); for(int i=0;i<3;i++){ vec2 q=(g-at[i]-vec2(0.,1.9)); lit+=spill[i]/(1.+dot(q,q)*.28); }
          vec3 o=vec3(.010,.010,.014)*stone+(wide*.07+lit*.055)*stone*(1.-.6*pool)+c*shine*vec3(.92,.86,1.14);
          // the grid: cut joints between slabs, and a fine ruling inside them that only shows where light falls
          float joint=max(line(tile.x,.011),line(tile.y,.011)); float fine=max(line(tile.x*4.,.014),line(tile.y*4.,.014));
          float fade=exp(-d*.052);
          o*=1.-.62*joint*(1.-.45*pool);
          float edge=max(line(tile.x+.016,.008),line(tile.y+.02,.008));
          vec3 catchl=c*1.15+wide*.9+lit*.42+vec3(.016,.016,.026);
          o+=catchl*edge*.62*grid*fade*1.5; o+=catchl*fine*.13*grid*fade*(1.-.7*pool);
          gl_FragColor=vec4(mix(haze,o,exp(-d*fog*.55)),1.);
        }`,
    },
  });
  const mirror = road.getRenderTarget();
  mirror.texture.generateMipmaps = true;
  mirror.texture.minFilter = THREE.LinearMipmapLinearFilter;
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, -18);
  scene.add(road);
  const wetRoad = road.material as THREE.ShaderMaterial;
  wetRoad.uniforms.time = time;
  scene.add(new THREE.AmbientLight("#4a4a60", 0.2));
  const lamps: [string, number, number, number, number][] = [["#8a4dff", -7.9, 7, 4, 14], ["#a9eef0", 7.9, 7, 4, 10], ["#ff4fcf", -5, 4, -6.5, 10], ["#8fe8ec", 5.4, 4.5, -7, 10], ["#a9dff0", 0, 10, -8, 7]];
  for (const [c, x, y, z, k] of lamps) {
    const l = new THREE.PointLight(c, k * 0.8, 0, 2);
    l.position.set(x, y, z);
    scene.add(l);
  }

  /* ---------- a little rain ---------- */

  const sheet = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1) as THREE.BufferGeometry as THREE.InstancedBufferGeometry);
  sheet.instanceCount = LOOK.rain;
  sheet.setAttribute("at", new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: LOOK.rain }, () => [(r() - 0.5) * 17, r() * 10, -3 + r() * 14.5, r()]).flat()), 4));
  // a falling drop is a tiny lens: it shows the street behind it upside down, which is what the road's mirror already holds
  const rain = new THREE.Mesh(
    sheet,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time, street: { value: mirror.texture }, px: { value: new THREE.Vector2(1, 1) } },
      vertexShader: `attribute vec4 at; uniform float time; varying vec2 v; varying float near;
        void main(){ v=uv; float s=7.+at.w*2.; float y=mod(at.y-time*s,10.); vec4 p=viewMatrix*vec4(at.x+y*.045,y,at.z,1.); near=smoothstep(1.2,3.,-p.z)*smoothstep(17.,6.,-p.z);
          p.xy+=vec2(position.x*.019+position.y*.012,position.y*.27); gl_Position=projectionMatrix*p; }`,
      fragmentShader: `uniform sampler2D street; uniform vec2 px; varying vec2 v; varying float near;
        void main(){ float x=v.x*2.-1., y=v.y*2.-1.; float body=(1.-x*x)*smoothstep(1.,.2,abs(y));
          vec2 s=gl_FragCoord.xy/px; vec3 c=textureLod(street,vec2(s.x-x*.10,s.y+y*.06),3.).rgb;
          float rim=smoothstep(.35,.9,x)*(1.-smoothstep(.9,1.,x)); gl_FragColor=vec4((c*1.5+rim*(c+.16)*.9+.035)*body*near,1.); }`,
    }),
  );
  rain.frustumCulled = false;
  rain.layers.set(1); // the mirror does not see the rain, since the rain is looking at the mirror
  camera.layers.enable(1);
  if (!still) scene.add(rain);

  /* ---------- the picture as a whole ---------- */

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), LOOK.bloom, LOOK.bloomRadius, 1.0);
  composer.addPass(bloom);
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, time, exposure: { value: LOOK.exposure }, lines: { value: LOOK.lines }, open: { value: still ? 1 : 0 } },
    vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float time,exposure,open,lines; varying vec2 v;
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec2 q=v-.5; float e=dot(q,q); vec2 o=q*e*.007;
        vec3 c=vec3(texture2D(tDiffuse,v+o).r,texture2D(tDiffuse,v).g,texture2D(tDiffuse,v-o).b)*exposure;
        c=max(c-.011,0.)*1.06; // keep the night black under the glow
        c*=1.-smoothstep(.10,.62,e)*.85; float l=dot(c,vec3(.3,.6,.1)); c=mix(c*vec3(.86,.94,1.2),c,smoothstep(.0,.16,l)); c=c*(1.+c*.10)/(1.+c*.62); // soft shoulder, colours hold
        c=max(c,0.); c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
        c+=(h(v*vec2(1920.,1080.)+fract(time)*61.)-.5)*.030*(1.-.5*c); // grain
        float row=mod(gl_FragCoord.y,4.); c=c*(1.-lines*step(2.,row))+.004; // a tube's lines, and blacks that are never quite black
        gl_FragColor=vec4(c*open,1.); }`,
  });
  composer.addPass(grade);

  /* ---------- looking ---------- */

  const look = { focus: 1, held: false, y: 0, px: 0, py: 0, narrow: false, found: still ? 1 : 0, soft: null as number | null, ratio: SHARPEST };
  const pose = { x: 0, z: 14.4, yaw: 0 }, want = { ...pose };
  const tip = (LOOK.tilt * Math.PI) / 180;
  let base = 14.4;

  const resize = () => {
    const w = root.clientWidth || 1, h = root.clientHeight || 1, a = w / h;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, look.ratio));
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = a;
    look.narrow = a < 1;
    // wide enough for all three; on a tall phone, one place at a time
    const half = Math.tan((LOOK.fov * Math.PI) / 360);
    base = look.narrow ? Math.max(12, 2.15 / (half * a)) : Math.max(14.4, 2 + 9.2 / (half * a));
    camera.updateProjectionMatrix();
    rain.material.uniforms.px.value.set(w, h).multiplyScalar(renderer.getPixelRatio());
  };
  const sizes = new ResizeObserver(resize);
  sizes.observe(root);
  resize();

  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const under = (e: PointerEvent) => {
    const b = root.getBoundingClientRect();
    mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
    ray.setFromCamera(mouse, camera);
    return ray.intersectObjects(places.map((p) => p.hit))[0]?.object.userData.place ?? -1;
  };
  const focus = (i: number) => {
    look.held = i >= 0;
    if (i >= 0) look.focus = i;
  };
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const i = under(e);
    look.px = mouse.x;
    look.py = mouse.y;
    focus(i);
  }, { signal });
  root.addEventListener("pointerleave", () => ((look.held = false), (look.px = look.py = 0)), { signal });
  let down: { x: number } | null = null;
  root.addEventListener("pointerdown", (e) => (down = e.pointerType === "mouse" ? null : { x: e.clientX }), { signal });
  root.addEventListener("pointerup", (e) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    if (Math.abs(dx) > 30) focus(clamp(look.focus - Math.sign(dx), 0, 2));
    else focus(under(e));
  }, { signal });

  const frame = (t: number, dt: number) => {
    time.value = t;
    // the lens starts fully out of focus and finds the street
    look.found = still ? 1 : clamp((t - 0.35) / 1.9, 0, 1);
    const hunt = look.found < 1 ? Math.abs(Math.cos(look.found * 7.2)) * (1 - look.found) ** 1.5 : 0;
    grade.uniforms.open.value = still ? 1 : clamp(t / 0.9, 0, 1);

    places.forEach((p, i) => {
      const mine = look.focus === i;
      const k = ease(7, dt);
      p.blur = lerp(p.blur, mine ? 0 : look.held || look.narrow ? LOOK.away : LOOK.rest, k);
      p.dim = lerp(p.dim, mine ? 1 : look.held ? 0.5 : 0.95, k);
      if (!still && p.video.readyState > 1 && Math.floor(t * 4 + i) !== p.beat) {
        p.beat = Math.floor(t * 4 + i);
        measure(p, p.video);
      }
      if (p.want) p.color.lerp(p.want, ease(3, dt));
      for (const u of p.mats) {
        u.blur.value = Math.max(p.blur, hunt * 1.4);
        u.dim.value = p.dim;
      }
      const lv = p.level ?? 1;
      p.light.color.copy(p.color);
      p.light.intensity = 14 * lv * p.dim;
      p.air.material.color.copy(p.color).multiplyScalar(0.012 * lv * p.dim);
      wetRoad.uniforms.spill.value[i].copy(p.color).multiplyScalar(lv * p.dim);
      p.word.color.set(WHITE).multiplyScalar(0.45 + 0.55 * p.dim);
      p.names.color.setScalar(1.25 * (0.4 + 0.6 * p.dim));
    });
    const away = Math.max(hunt * 1.3, look.held ? 0.62 : 0.1);
    look.soft = lerp(look.soft ?? away, away, ease(6, dt));
    city.uniforms.soft.value = clamp(Math.max(look.soft, hunt), 0, 1);
    city.uniforms.behind.value = LOOK.behind * (1 - 0.3 * look.soft);
    for (const { m, base } of mists) m.material.color.copy(base).multiplyScalar(1 + 0.12 * Math.sin(t * 0.3 + m.position.x));

    // camera: leans towards what you point at, and is held by a hand
    const p = places[look.focus], lean = look.held ? 1 : 0;
    if (look.narrow) Object.assign(want, { x: p.x + Math.sin(p.turn) * base, z: p.z + Math.cos(p.turn) * base, yaw: p.turn });
    else Object.assign(want, { x: p.x * 0.03 * lean + look.px * 0.38, z: base - 0.3 * lean, yaw: -p.x * 0.0015 * lean });
    const k = still ? 1 : ease(2.6, dt);
    for (const a of ["x", "z", "yaw"] as const) pose[a] = lerp(pose[a], want[a], k);
    look.y = lerp(look.y, look.py, k);
    const sway = still ? 0 : 1;
    camera.position.set(pose.x + Math.sin(t * 0.43) * 0.035 * sway, LOOK.eye + look.y * 0.1 + Math.sin(t * 0.61) * 0.022 * sway, pose.z);
    camera.rotation.order = "YXZ";
    camera.rotation.set(tip + Math.sin(t * 0.5) * 0.0011 * sway, pose.yaw + Math.sin(t * 0.37) * 0.0014 * sway, Math.sin(t * 0.29) * 0.0012 * sway);
    composer.render(dt);
  };

  // slow machine: first a smaller mirror, then fewer pixels
  let last = 0, began = 0, slow = 0, count = 0;
  const loop = (now: number) => {
    began ||= now;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    if (last && now - began > 4000) {
      count++;
      if (now - last > 24) slow++;
      if (count === 90) {
        if (slow > 45) {
          if (mirror.width > 600) mirror.setSize(640, 360);
          else if (look.ratio > 1) (look.ratio = 1), resize();
        }
        count = slow = 0;
      }
    }
    last = now;
    frame((now - began) / 1000, dt);
  };
  renderer.setAnimationLoop(loop);
  document.addEventListener("visibilitychange", () => {
    renderer.setAnimationLoop(document.hidden ? null : loop);
    last = 0;
    for (const p of places) document.hidden ? p.video.pause() : still || p.video.play().catch(() => {});
  }, { signal });

  return {
    focus,
    /** Draws one picture at this many seconds. The loop calls it by itself. */
    frame,
    renderer,
    look,
    places,
    dispose() {
      gone.abort();
      renderer.setAnimationLoop(null);
      sizes.disconnect();
      for (const p of places) {
        p.video.pause();
        p.video.removeAttribute("src");
        p.video.load();
        p.map.value.dispose();
        p.names.map!.dispose();
      }
      blobs.forEach((url) => URL.revokeObjectURL(url));
      puff.dispose();
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat() as THREE.Material[]) m.dispose();
      });
      road.dispose();
      for (const pass of composer.passes) pass.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

export type Street = ReturnType<typeof createStreet>;
