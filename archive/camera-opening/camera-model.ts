import { createMedia } from "@/components/ui/corridor-media";
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  type Material,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  WebGLRenderer,
} from "three";

/**
 * A real 35mm rangefinder, modelled and photographed by Rajil Jose Macatangay for Poly Haven (CC0).
 * The geometry is stored in camera.json as base64 buffers, one entry per part, centred on the lens.
 */

export type CameraPose = {
  /** 1 looks straight into the lens with the photo filling its glass, 0 is the camera at rest. */
  near: number;
  turn: number;
  tilt: number;
  roll: number;
  /** How much of the photo is still in the glass. */
  photo: number;
  /** How much of the chosen film shows in the glass once the photo has gone. */
  reel: number;
  /** Turns of the focus and aperture rings, in radians. */
  focus: number;
  aperture: number;
  /** Where the studio light stands as it sweeps past, -1 to 1. */
  sweep: number;
};

/** Metres in the file to units here, and the stored range of a position. */
const SCALE = 20;
const RANGE = 0.09 * SCALE;
/** The front glass: how far out it sits and how wide it is. */
const GLASS = { z: 0.0612 * SCALE, r: 0.0188 * SCALE };
const FOV = 24;
const REST = 8.3;
/** The body turns about a point behind the lens. */
const PIVOT = 0.45;

type Part = { name: string; position: string; normal: string; index: string; uv?: string };

const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

function geometry(part: Part) {
  const stored = new Int16Array(bytes(part.position));
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(stored, (v) => (v / 32767) * RANGE), 3));
  g.setAttribute("normal", new BufferAttribute(Float32Array.from(new Int8Array(bytes(part.normal)), (v) => v / 127), 3));
  if (part.uv) g.setAttribute("uv", new BufferAttribute(new Uint16Array(bytes(part.uv)), 2, true));
  g.setIndex(new BufferAttribute(new Uint16Array(bytes(part.index)), 1));
  return g;
}

/**
 * @param folder where the model's files are
 * @param strip the photos side by side; the last one is what the glass shows at first
 * @param reels the films the glass can show, one for each choice
 * @param glass how wide the glass is on screen, in CSS pixels, when `near` is 1
 */
export async function loadCamera(
  canvas: HTMLCanvasElement,
  folder: string,
  strip: string,
  shots: number,
  reels: { poster?: string; video?: string }[],
  glass: number,
) {
  const loader = new TextureLoader();
  const map = async (url: string, color = false) => {
    const t = await loader.loadAsync(url);
    t.flipY = false;
    t.anisotropy = 8;
    if (color) t.colorSpace = SRGBColorSpace;
    return t;
  };
  const [parts, bodyColor, bodyNormal, bodyArm, lensColor, lensNormal, lensArm, photo] = await Promise.all([
    fetch(`${folder}/camera.json`).then((r) => r.json() as Promise<Part[]>),
    map(`${folder}/body-diff.jpg`, true),
    map(`${folder}/body-nor.jpg`),
    map(`${folder}/body-arm.jpg`),
    map(`${folder}/lens_body-diff.jpg`, true),
    map(`${folder}/lens_body-nor.jpg`),
    map(`${folder}/lens_body-arm.jpg`),
    loader.loadAsync(strip),
  ]);

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  // the studio: a dark room, a softbox above, a strip on either side
  const studio = new Scene();
  const box = (w: number, h: number, at: [number, number, number], color: string, power: number) => {
    const m = new Mesh(new BoxGeometry(w, h, 0.05), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    studio.add(m);
  };
  studio.background = new Color(0.03, 0.031, 0.035);
  box(6, 3, [-1, 5, 2.5], "#ffffff", 9);
  box(1.4, 5, [-6, 0.8, 1], "#f2f5ff", 12);
  box(1.4, 5, [6, 1.5, 0], "#eaf0ff", 12);
  box(1.8, 1.2, [2.4, 2.6, 6], "#ffffff", 5);
  box(6, 1, [0, -5, 2], "#ffffff", 1.2);
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromScene(studio, 0.015);
  pmrem.dispose();

  const scene = new Scene();
  scene.environment = env.texture;
  const view = new PerspectiveCamera(FOV, 1, 0.1, 40);

  const key = new DirectionalLight("#ffffff", 3);
  key.position.set(-3, 5, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 4;
  key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 1, far: 14 });
  const passing = new DirectionalLight("#ffffff", 0);
  scene.add(key, passing);

  const skin = (color: Texture, normal: Texture, arm: Texture) =>
    new MeshStandardMaterial({ map: color, normalMap: normal, roughnessMap: arm, metalnessMap: arm, aoMap: arm, roughness: 1, metalness: 1 });
  const body = skin(bodyColor, bodyNormal, bodyArm);
  const barrel = skin(lensColor, lensNormal, lensArm);
  // glass adds only what it reflects, so what lies behind stays visible; the coating tints it
  const coated = new MeshPhysicalMaterial({
    color: "#000000", roughness: 0.04, ior: 1.55, specularColor: new Color("#b9c4ff"), envMapIntensity: 0.9,
    iridescence: 0.7, iridescenceIOR: 1.8, iridescenceThicknessMaximum: 420, blending: AdditiveBlending, transparent: true, depthWrite: false,
  });
  const mount = new MeshStandardMaterial({ color: "#2b2c2e", roughness: 0.4, metalness: 1 });
  const materials: Record<string, Material> = { body, lens: barrel, focus: barrel, aperture: barrel, glass: coated, mount };

  const model = new Group();
  const inner = new Group();
  model.add(inner);
  scene.add(model);
  const pieces: Record<string, Mesh> = {};
  for (const part of parts) {
    const m = new Mesh(geometry(part), materials[part.name]);
    m.castShadow = m.receiveShadow = part.name !== "glass";
    if (part.name === "glass") m.renderOrder = 2;
    pieces[part.name] = m;
    inner.add(m);
  }

  // the last photo, cut to a circle just behind the front glass
  photo.colorSpace = SRGBColorSpace;
  photo.anisotropy = 8;
  const size = photo.image as { width: number; height: number };
  const across = size.height / size.width;
  photo.repeat.set(across, 1);
  photo.offset.set((shots - 0.5) / shots - across / 2, 0);
  const picture = new MeshBasicMaterial({ map: photo, transparent: true, toneMapped: false, depthWrite: false });
  const disc = new Mesh(new CircleGeometry(GLASS.r, 96), picture);
  disc.position.z = GLASS.z;
  disc.renderOrder = 1;
  inner.add(disc);

  // the chosen film in the same place; on a change the new one comes up over the old
  const films = reels.map((r) => createMedia(r.poster, r.video));
  const layers = [0, 1].map((k) => {
    const skin = new MeshBasicMaterial({ map: photo, transparent: true, toneMapped: false, depthWrite: false });
    const m = new Mesh(new CircleGeometry(GLASS.r, 96), skin);
    m.position.z = GLASS.z - 0.004 + k * 0.002;
    m.renderOrder = 0.5 + k * 0.1;
    m.visible = false;
    inner.add(m);
    return { mesh: m, skin };
  });
  let shownFilm = 0;
  let before = 0;
  let changed = -1e9;
  const dress = ({ mesh, skin }: (typeof layers)[number], film: number, opacity: number) => {
    const frame = opacity > 0.002 ? films[film]?.current() : null;
    mesh.visible = !!frame;
    if (!frame) return;
    const t = frame.texture;
    if (t.colorSpace !== SRGBColorSpace) {
      t.colorSpace = SRGBColorSpace;
      t.needsUpdate = true;
    }
    // fill the circle, keeping a little nearer the top of an upright film, where the faces are
    const { aspect } = frame;
    t.repeat.set(Math.min(1, 1 / aspect), Math.min(1, aspect));
    t.offset.set((1 - t.repeat.x) / 2, (1 - t.repeat.y) * 0.56);
    skin.map = t;
    skin.opacity = opacity;
  };

  const slope = Math.tan(MathUtils.degToRad(FOV / 2));
  let close = REST;
  const resize = (w: number, h: number, finer = 1) => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * finer);
    renderer.setSize(w, h, false);
    view.aspect = w / h;
    view.updateProjectionMatrix();
    // stand where the glass comes out exactly as wide as asked
    close = GLASS.z - PIVOT + (GLASS.r * h) / (glass * slope);
  };

  return {
    resize,
    /** Puts a film in the glass. */
    show(i: number) {
      if (i !== shownFilm) {
        before = shownFilm;
        shownFilm = i;
        changed = performance.now();
      }
      films.forEach((f, k) => (k === i ? f.play() : f.pause()));
    },
    draw(pose: CameraPose) {
      const away = 1 - pose.near;
      view.position.z = MathUtils.lerp(REST, close, pose.near);
      model.rotation.set(pose.tilt, pose.turn, pose.roll);
      inner.position.set(-0.06 * away, -0.11 * away, -PIVOT);
      pieces.focus.rotation.z = pose.focus;
      pieces.aperture.rotation.z = pose.aperture;
      picture.opacity = pose.photo;
      disc.visible = pose.photo > 0.002;
      const fresh = Math.min(1, (performance.now() - changed) / 450);
      dress(layers[0], before, fresh < 1 ? pose.reel : 0);
      dress(layers[1], shownFilm, pose.reel * fresh);
      // a picture takes the shine off the glass, so it can be seen
      const lit = Math.max(pose.photo, pose.reel * 0.75);
      coated.envMapIntensity = 0.9 * (1 - 0.8 * lit);
      coated.specularIntensity = 1 - lit;
      coated.opacity = 1 - 0.9 * pose.reel;
      passing.position.set(pose.sweep * 6, 2.5, 4);
      passing.intensity = 5 * Math.max(0, 1 - pose.sweep ** 2);
      renderer.render(scene, view);
    },
    dispose() {
      for (const root of [scene, studio])
        root.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          o.geometry.dispose();
          (o.material as Material).dispose();
        });
      for (const t of [bodyColor, bodyNormal, bodyArm, lensColor, lensNormal, lensArm, photo]) t.dispose();
      films.forEach((f) => f.dispose());
      env.dispose();
      key.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
