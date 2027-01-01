import * as THREE from "three";
import data from "./scene-data.json";
import layout from "./layout.json";
import { desk, type MonitorName } from "@/content/desk";

const RAD = Math.PI / 180;
const names = Object.keys(data.monitors) as MonitorName[];

/** Every monitor stays framed, whatever the shape of the window. */
export function heroFov(aspect: number) {
  const halfTan = aspect >= 0.75 ? Math.min(Math.tan(26 * RAD), 0.97 / aspect) : 0.381 / aspect;
  return (2 * Math.atan(halfTan)) / RAD;
}

export function deskCamera(which: "ref" | "hero", aspect: number) {
  const c = which === "ref" ? data.refCamera : data.heroCamera;
  const camera = new THREE.PerspectiveCamera(which === "ref" ? c.verticalFovDeg : heroFov(aspect), aspect, 0.05, 20);
  camera.position.fromArray(c.position);
  camera.rotation.x = -c.pitchDownDeg * RAD;
  camera.updateMatrixWorld();
  return camera;
}

/** The screen's corners in the world: top left, top right, bottom right, bottom left. */
export function monitorCorners(name: MonitorName) {
  const m = data.monitors[name];
  const turn = new THREE.Matrix4().makeRotationY(m.rotationY * RAD).setPosition(...(m.position as [number, number, number]));
  return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => new THREE.Vector3((x * m.width) / 2, (y * m.height) / 2, 0).applyMatrix4(turn));
}

/** Plain shapes in the right places: nothing here is meant to be seen on the site. */
export function createGreybox() {
  const scene = new THREE.Scene();
  const grey = (v: number) => new THREE.MeshStandardMaterial({ color: new THREE.Color(v, v, v), roughness: 0.9 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  const shape = new THREE.Shape(layout.deskOutline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const top = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.03, 0);
  add(top, grey(0.62), "desk");

  const tint: Record<MonitorName, number> = { topCentre: 0xc4562a, midRight: 0xe07a34, midLeft: 0x2f8f63, topRight: 0x3f8fa8, topLeft: 0x24418f, lowLeft: 0x24418f, lowRight: 0x8f2f1c };
  for (const name of names) {
    const m = data.monitors[name];
    const group = new THREE.Group();
    group.position.fromArray(m.position);
    group.rotation.y = m.rotationY * RAD;
    const ambient = desk.monitors[name] === null;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(m.width, m.height), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint[name]).multiplyScalar(ambient ? 0.45 : 1) }));
    screen.name = name;
    const back = new THREE.Mesh(new THREE.BoxGeometry(m.width + 0.024, m.height + 0.024, 0.03), grey(0.02));
    back.position.z = -0.0165;
    back.name = "bezel";
    group.add(screen, back);
    scene.add(group);
  }

  for (const [name, o] of Object.entries(layout.objects) as [string, { at: number[]; round?: number; size?: number[]; height?: number; turn?: number }][]) {
    const height = o.height ?? o.size![1];
    const mesh = add(o.round ? new THREE.CylinderGeometry(o.round, o.round, height, 40) : new THREE.BoxGeometry(o.size![0], height, o.size![2]), grey(name.endsWith("Can") ? 0.3 : 0.22), name);
    mesh.position.set(o.at[0], height / 2, o.at[1]);
    mesh.rotation.y = (o.turn ?? 0) * RAD;
  }

  const body = grey(0.16);
  for (const [at, radii, lean] of layout.person.balls as [number[], number[], number][]) {
    const mesh = add(new THREE.SphereGeometry(1, 40, 28), body, "person");
    mesh.position.fromArray(at);
    mesh.scale.fromArray(radii);
    mesh.rotation.x = -lean * RAD;
  }
  for (const [a, b, ra, rb] of layout.person.limbs as [number[], number[], number, number][]) {
    const from = new THREE.Vector3().fromArray(a);
    const to = new THREE.Vector3().fromArray(b);
    const limb = add(new THREE.CylinderGeometry(rb, ra, from.distanceTo(to), 28), body, "person");
    limb.position.copy(from).lerp(to, 0.5);
    limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    for (const [p, r] of [[from, ra], [to, rb]] as const) add(new THREE.SphereGeometry(r, 28, 20), body, "person").position.copy(p);
  }

  const lamp = new THREE.SpotLight(0xffffff, 4.2, 0, 0.75, 1, 2);
  lamp.position.set(0, 1.25, -1.5);
  lamp.target.position.set(0, 0, -1.35);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.radius = 6;
  lamp.shadow.normalBias = 0.01;
  scene.add(lamp, lamp.target, new THREE.HemisphereLight(0xbfd0ff, 0x302420, 0.5));
  return scene;
}

/** How much of each screen is left once everything else is in the way, and how much of it is in the frame at all. */
export function visibleShare(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
  const target = new THREE.WebGLRenderTarget(w, h);
  const pixels = new Uint8Array(w * h * 4);
  const swap = new Map<THREE.Mesh, THREE.Material>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    swap.set(o, o.material);
    const id = names.indexOf(o.name as MonitorName) + 1;
    o.material = new THREE.ShaderMaterial({ vertexShader: "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}", fragmentShader: `void main(){gl_FragColor=vec4(${(id / 255).toFixed(6)},0.0,0.0,1.0);}` });
  });
  const count = (only: string | null) => {
    for (const mesh of swap.keys()) mesh.visible = only === null || mesh.name === only;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 1);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    const n = new Array<number>(names.length + 1).fill(0);
    for (let i = 0; i < pixels.length; i += 4) n[pixels[i]]++;
    return n;
  };
  const all = count(null);
  const result = Object.fromEntries(names.map((name, i) => [name, +((100 * all[i + 1]) / count(name)[i + 1]).toFixed(1)]));
  for (const [mesh, material] of swap) {
    mesh.visible = true;
    mesh.material = material;
  }
  renderer.setRenderTarget(null);
  target.dispose();
  return result;
}

export { names as monitorNames };
