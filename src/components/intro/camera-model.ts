import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  RingGeometry,
  Scene,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** How the camera stands at a moment of the opening. */
export type CameraPose = { turn: number; tilt: number; roll: number; zoom: number; hole: number; focus: number; lamp: number };

/** A rounded block whose corners can be pushed about, for moulded shapes. */
function moulded(w: number, h: number, d: number, r: number, push: (v: Vector3) => void) {
  const block = new RoundedBoxGeometry(w, h, d, 8, r);
  block.deleteAttribute("normal");
  block.deleteAttribute("uv");
  const geo = mergeVertices(block, 1e-4);
  const at = geo.getAttribute("position");
  const v = new Vector3();
  for (let i = 0; i < at.count; i++) {
    push(v.fromBufferAttribute(at, i));
    at.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  // the welding dropped the texture coordinates; lay them on again, wrapping round from the front
  const uv = Array.from({ length: at.count }, (_, i) => [(at.getX(i) + at.getZ(i)) * 1.3, at.getY(i) * 1.3]);
  geo.setAttribute("uv", new Float32BufferAttribute(uv.flat(), 2));
  return geo;
}

/** Fine pebbled relief, used for the leather and, stretched, for the paint. */
function pebbles(size: number, count: number, radius: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "#555";
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = radius * (0.6 + Math.random() * 0.8);
    // drawn on every side it hangs over, so the sheet repeats without a seam
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue;
        const shade = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        shade.addColorStop(0, "rgba(255,255,255,0.75)");
        shade.addColorStop(1, "rgba(0,0,0,0.5)");
        g.fillStyle = shade;
        g.beginPath();
        g.arc(x + dx, y + dy, r, 0, 7);
        g.fill();
      }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** The lettering round the front of the lens. */
function engraving(text: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b0b0c";
  g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = "#d9d9d6";
  g.font = "500 50px Outfit, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  [...text].forEach((ch, i) => {
    g.save();
    g.translate(512, 512);
    g.rotate((i - (text.length - 1) / 2) * 0.083);
    g.fillText(ch, 0, -442);
    g.restore();
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The name printed on the front of the housing. */
function nameplate(text: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e9e9e6";
  g.font = "600 92px Outfit, sans-serif";
  g.letterSpacing = "10px";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 261, 68, 490);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** What you see down the lens: a dark well with the blue, green and violet of the coatings. */
function coating() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 512, 512);
  g.globalCompositeOperation = "lighter";
  const spot = (x: number, y: number, r: number, stops: [number, string][]) => {
    const shade = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, color] of stops) shade.addColorStop(at, color);
    g.fillStyle = shade;
    g.fillRect(0, 0, 512, 512);
  };
  spot(256, 256, 256, [[0, "#000"], [0.45, "#02070d"], [0.72, "#0b2c46"], [0.88, "#20386e"], [1, "#090d22"]]);
  spot(170, 330, 170, [[0, "#0d4a4a"], [0.5, "#062226"], [1, "#000"]]);
  spot(360, 180, 130, [[0, "#3a1f66"], [0.6, "#140a28"], [1, "#000"]]);
  spot(330, 350, 46, [[0, "#5d6fd0"], [0.35, "#1c2560"], [1, "#000"]]);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** A ring with grooves cut all the way round, axis along z. */
function ribbed(radius: number, depth: number, teeth: number, cut: number, bore = 0) {
  const s = new Shape();
  for (let i = 0; i <= teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const r = radius - (i % 4 < 2 ? 0 : cut);
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  if (bore) s.holes.push(new Path().absarc(0, 0, bore, 0, Math.PI * 2, true));
  return new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.012, bevelSegments: 1 });
}

/** A turned part from (radius, depth) pairs, axis along z. */
const turned = (points: [number, number][]) => new LatheGeometry(points.map(([r, z]) => new Vector2(r, z)), 96).rotateX(Math.PI / 2);

/** A small DSLR, modelled in code and lit like a product shot. */
export function buildCamera(canvas: HTMLCanvasElement, name: string, lettering: string) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(0, 0);

  // the studio: a dark room with a big softbox above, a strip on either side and a low warm bounce
  const studio = new Scene();
  const box = (w: number, h: number, at: [number, number, number], color: string, power: number) => {
    const m = new Mesh(new BoxGeometry(w, h, 0.05), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    studio.add(m);
  };
  studio.background = new Color(0.022, 0.023, 0.028);
  box(5, 3, [-2, 5, 3], "#ffffff", 9);
  box(1.2, 5, [-6, 0.5, 1.5], "#dfeaff", 10);
  box(1, 5, [6, 2.5, -2.5], "#cfe0ff", 11);
  box(1.6, 1.6, [2.6, 2.2, 6], "#ffffff", 5);
  box(5, 1, [0, -5, 3], "#ffb27a", 1.6);
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromScene(studio, 0.02);
  pmrem.dispose();

  const scene = new Scene();
  scene.environment = env.texture;
  const view = new PerspectiveCamera(24, 1, 0.1, 40);
  view.position.z = 11;

  const key = new DirectionalLight("#fff6ea", 2.6);
  key.position.set(-3, 5, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.03;
  Object.assign(key.shadow.camera, { left: -2.4, right: 2.4, top: 2.4, bottom: -2.4, near: 1, far: 14 });
  const rim = new DirectionalLight("#b9d0ff", 1.1);
  rim.position.set(4, 2.5, -3);
  scene.add(key, rim);

  const skin = pebbles(512, 5200, 7);
  const fine = pebbles(256, 6000, 2);
  fine.repeat.set(3, 3);
  const paint = new MeshPhysicalMaterial({ color: "#232427", roughness: 0.5, metalness: 0.1, clearcoat: 0.15, clearcoatRoughness: 0.5, bumpMap: fine, bumpScale: 0.25 });
  const smooth = new MeshPhysicalMaterial({ color: "#1e1f22", roughness: 0.46, metalness: 0.1, clearcoat: 0.2, clearcoatRoughness: 0.45 });
  const leather = new MeshStandardMaterial({ color: "#1a1a1c", roughness: 0.72, bumpMap: skin, bumpScale: 1.6 });
  const rubber = new MeshStandardMaterial({ color: "#131314", roughness: 0.74 });
  const barrelPaint = new MeshPhysicalMaterial({ color: "#19191b", roughness: 0.36, metalness: 0.35, clearcoat: 0.3, clearcoatRoughness: 0.35 });
  const steel = new MeshStandardMaterial({ color: "#a9abb0", roughness: 0.28, metalness: 1 });
  const dark = new MeshStandardMaterial({ color: "#060607", roughness: 0.55, metalness: 0.3 });
  const throat = new MeshStandardMaterial({ color: "#020203", roughness: 0.6, envMapIntensity: 0.25 });
  const lampOn = new MeshStandardMaterial({ color: "#3a0505", emissive: "#ff2a1f", emissiveIntensity: 3, roughness: 0.3 });

  const model = new Group();
  scene.add(model);
  const add = (geo: BufferGeometry, mat: Material, at: [number, number, number] = [0, 0, 0], into: Group = model) => {
    const m = new Mesh(geo, mat);
    m.position.set(...at);
    m.castShadow = m.receiveShadow = true;
    into.add(m);
    return m;
  };

  // body: shoulders that fall away to the sides, a waist that narrows towards the base
  add(
    moulded(2.9, 1.62, 0.92, 0.2, (v) => {
      const side = Math.abs(v.x) / 1.45;
      if (v.y > 0) v.y -= 0.15 * side ** 3 * (v.y / 0.81);
      v.x *= 1 - 0.035 * (0.5 - v.y / 1.62);
    }),
    smooth,
    [0, -0.12, 0],
  );
  // the grip, and the leather on the far side
  add(
    moulded(0.74, 1.5, 1.2, 0.26, (v) => {
      v.z += 0.09 * Math.cos((v.y / 0.75) * 1.4) * (v.z > 0 ? 1 : 0);
      if (v.y > 0.35) v.z -= (v.y - 0.35) * 0.45 * (v.z > 0 ? 1 : 0);
    }),
    leather,
    [-1.12, -0.17, 0.17],
  );
  const panel = add(new RoundedBoxGeometry(0.6, 1.0, 0.08, 6, 0.04), leather, [1.08, -0.3, 0.45]);
  const pu = panel.geometry.getAttribute("uv");
  for (let i = 0; i < pu.count; i++) pu.setXY(i, pu.getX(i) * 0.8, pu.getY(i) * 1.3);

  // the prism housing, leaning back as it rises and jutting out over the lens
  add(
    moulded(1.3, 0.92, 1.06, 0.24, (v) => {
      const up = v.y / 0.92 + 0.5;
      v.x *= 1.02 - 0.3 * up + 0.5 * (1 - up) ** 4;
      if (v.z > 0) v.z *= 1.06 - 0.3 * up * up - 0.12 * (v.x / 0.6) ** 2;
      else v.z *= 1 - 0.16 * up;
    }),
    paint,
    [0.02, 0.82, 0.04],
  );
  const plate = add(new PlaneGeometry(0.62, 0.155), new MeshStandardMaterial({ map: nameplate(name), transparent: true, roughness: 0.4 }), [0.02, 0.86, 0.572]);
  plate.rotation.x = -0.2;
  plate.castShadow = false;
  // the seam under the top cover
  const outline = new Shape();
  const [ex, ez, er] = [1.442, 0.463, 0.2];
  outline.absarc(ex - er, ez - er, er, 0, Math.PI / 2);
  outline.absarc(er - ex, ez - er, er, Math.PI / 2, Math.PI);
  outline.absarc(er - ex, er - ez, er, Math.PI, Math.PI * 1.5);
  outline.absarc(ex - er, er - ez, er, Math.PI * 1.5, Math.PI * 2);
  add(new ExtrudeGeometry(outline, { depth: 0.012, bevelEnabled: false, curveSegments: 16 }).rotateX(-Math.PI / 2), dark, [0, 0.33, 0]);
  add(new RoundedBoxGeometry(0.46, 0.05, 0.5, 4, 0.02), dark, [0.02, 1.265, -0.08]);
  for (const x of [-0.17, 0.21]) {
    add(new RoundedBoxGeometry(0.045, 0.07, 0.46, 3, 0.012), steel, [x, 1.305, -0.08]);
    add(new RoundedBoxGeometry(0.1, 0.02, 0.46, 3, 0.008), steel, [x + (x < 0 ? 0.03 : -0.03), 1.34, -0.08]);
  }

  // dials, shutter button, lugs, lamp
  const dial = new Group();
  dial.position.set(1.0, 0.72, -0.02);
  dial.rotation.x = -Math.PI / 2;
  model.add(dial);
  add(ribbed(0.25, 0.14, 44, 0.014), rubber, [0, 0, 0], dial);
  add(new CylinderGeometry(0.2, 0.22, 0.03, 48).rotateX(Math.PI / 2), smooth, [0, 0, 0.17], dial);
  add(new BoxGeometry(0.014, 0.1, 0.012), new MeshStandardMaterial({ color: "#e8e8e4", roughness: 0.5 }), [0, 0.1, 0.187], dial);
  const wheel = add(ribbed(0.19, 0.12, 36, 0.012).rotateX(-Math.PI / 2), rubber, [-0.82, 0.68, -0.14]);
  add(new CylinderGeometry(0.17, 0.19, 0.07, 48), smooth, [-1.12, 0.6, 0.34]).rotation.x = 0.32;
  add(new CylinderGeometry(0.115, 0.125, 0.08, 48), steel, [-1.12, 0.64, 0.355]).rotation.x = 0.32;
  for (const x of [-1.5, 1.5]) add(new TorusGeometry(0.075, 0.016, 12, 32), steel, [x, 0.42, 0]).rotation.y = Math.PI / 2.4;
  const lamp = add(new SphereGeometry(0.042, 24, 16), lampOn, [-0.66, 0.45, 0.46]);
  lamp.castShadow = false;
  add(new TorusGeometry(0.05, 0.012, 10, 32), smooth, [-0.66, 0.45, 0.46]);

  // lens
  const lens = new Group();
  lens.position.set(0.04, -0.2, 0.44);
  model.add(lens);
  add(turned([[0.9, -0.1], [0.9, 0.05], [0.86, 0.09], [0.8, 0.1]]), smooth, [0, 0, 0], lens);
  add(turned([[0.79, 0.05], [0.79, 0.13], [0.74, 0.135]]), steel, [0, 0, 0], lens);
  add(turned([[0.72, 0.1], [0.745, 0.15], [0.745, 0.4], [0.72, 0.43], [0.7, 0.43]]), barrelPaint, [0, 0, 0], lens);
  const zoomRing = add(ribbed(0.785, 0.3, 84, 0.022), rubber, [0, 0, 0.42], lens);
  // distance marks printed on the barrel
  const ink = new MeshStandardMaterial({ color: "#cfcfca", roughness: 0.6 });
  for (let i = 0; i < 9; i++) {
    const a = 0.9 + i * 0.16;
    const mark = add(new BoxGeometry(0.012, 0.004, i % 4 ? 0.045 : 0.09), i === 4 ? lampOn : ink, [Math.cos(a) * 0.746, Math.sin(a) * 0.746, 0.3], lens);
    mark.rotation.z = a - Math.PI / 2;
    mark.castShadow = false;
  }
  // the part that runs out as it zooms
  const front = new Group();
  lens.add(front);
  add(turned([[0.69, 0.3], [0.69, 0.8], [0.72, 0.83], [0.72, 0.9]]), barrelPaint, [0, 0, 0], front);
  const focusRing = add(ribbed(0.755, 0.17, 72, 0.02, 0.66), rubber, [0, 0, 0.88], front);
  add(turned([[0.74, 1.05], [0.76, 1.08], [0.76, 1.2], [0.735, 1.225], [0.7, 1.225], [0.69, 1.2], [0.69, 1.12], [0.64, 1.11]]), barrelPaint, [0, 0, 0], front);
  const letters = add(new RingGeometry(0.52, 0.692, 96), new MeshStandardMaterial({ map: engraving(lettering), roughness: 0.5 }), [0, 0, 1.115], front);
  letters.castShadow = false;
  // stepped black throat down to the iris
  add(turned([[0.53, 1.118], [0.52, 1.06], [0.46, 1.055], [0.45, 0.98], [0.39, 0.975], [0.38, 0.88], [0.0, 0.875]]), throat, [0, 0, 0], front);
  const blades = add(new CircleGeometry(0.37, 48), new MeshPhysicalMaterial({ color: "#1b1c2a", roughness: 0.3, metalness: 0.8 }), [0, 0, 0.885], front);
  blades.castShadow = false;
  const hole = add(new CircleGeometry(0.34, 9), new MeshBasicMaterial({ color: "#000000" }), [0, 0, 0.89], front);
  hole.castShadow = false;
  // glass adds only what it reflects, so what lies behind stays visible; the coating tints it
  const glass = (tint: string, power: number) =>
    new MeshPhysicalMaterial({
      color: "#000000", roughness: 0.09, metalness: 0, ior: 1.6, specularColor: new Color(tint), specularIntensity: 1, envMapIntensity: power,
      iridescence: 0.55, iridescenceIOR: 1.9, iridescenceThicknessMaximum: 380, blending: AdditiveBlending, transparent: true, depthWrite: false,
    });
  const dome = (radius: number, rise: number) => {
    const ball = (radius * radius + rise * rise) / (2 * rise);
    return new SphereGeometry(ball, 64, 32, 0, Math.PI * 2, 0, Math.asin(radius / ball)).rotateX(Math.PI / 2).translate(0, 0, rise - ball);
  };
  const glassAt = (radius: number, rise: number, z: number, tint: string, power: number) => {
    const m = add(dome(radius, rise), glass(tint, power), [0, 0, z], front);
    m.castShadow = m.receiveShadow = false;
  };
  const depth = new MeshBasicMaterial({ color: new Color(1.1, 1.1, 1.1), map: coating(), blending: AdditiveBlending, transparent: true, depthWrite: false });
  const well = add(new CircleGeometry(0.5, 64), depth, [0, 0, 1.0], front);
  well.castShadow = well.receiveShadow = false;
  glassAt(0.39, 0.1, 0.93, "#6f7dff", 0.9);
  glassAt(0.52, 0.17, 1.03, "#a9d4ff", 1.0);
  // the release button beside the mount
  add(new CylinderGeometry(0.12, 0.13, 0.1, 40).rotateX(Math.PI / 2), smooth, [0.9, -0.52, 0.5]);

  const resize = (w: number, h: number) => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    view.aspect = w / h;
    view.updateProjectionMatrix();
  };

  return {
    resize,
    draw(pose: CameraPose) {
      model.rotation.set(pose.tilt, pose.turn, pose.roll);
      front.position.z = pose.zoom * 0.3;
      zoomRing.rotation.z = pose.zoom * 1.2;
      focusRing.rotation.z = pose.focus;
      wheel.rotation.y = pose.focus * 0.5;
      well.rotation.z = -pose.turn * 0.8;
      hole.scale.setScalar(Math.max(0.05, pose.hole));
      hole.rotation.z = pose.hole * 0.8;
      lampOn.emissiveIntensity = pose.lamp;
      renderer.render(scene, view);
    },
    dispose() {
      for (const root of [scene, studio])
        root.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          o.geometry.dispose();
          (o.material as MeshStandardMaterial).map?.dispose();
          (o.material as Material).dispose();
        });
      skin.dispose();
      fine.dispose();
      env.dispose();
      key.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
