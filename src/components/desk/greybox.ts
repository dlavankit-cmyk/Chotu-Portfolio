import * as THREE from "three";
import { layout, objectFor, RAD, type Form } from "./layout";

/** Plain shapes in the right places: nothing here is meant to be seen on the site. */
export function createGreybox(form: Form) {
  const scene = new THREE.Scene();
  const grey = (v: number) => new THREE.MeshStandardMaterial({ color: new THREE.Color(v, v, v), roughness: 0.9 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string, at: number[] = [0, 0, 0], ry = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.fromArray(at);
    mesh.rotation.y = ry * RAD;
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

  const { table, wall } = layout;
  add(box(table.width, table.thickness, table.frontZ - table.backZ), grey(0.62), "table", [0, -table.thickness / 2, (table.frontZ + table.backZ) / 2]);

  add(box(table.width + 1, wall.height, 0.02), grey(0.02), "wall", [0, wall.height / 2 - 0.1, wall.z - 0.01]);
  const metal = grey(0.07);
  for (const x of wall.posts) add(box(0.035, wall.height, 0.035), metal, "rack post", [x, wall.height / 2, wall.z + 0.03]);
  for (const y of wall.rails) add(box(table.width, 0.03, 0.03), metal, "rack rail", [0, y, wall.z + 0.06]);
  for (const line of wall.cables) {
    const curve = new THREE.CatmullRomCurve3(line.map(([x, y]) => new THREE.Vector3(x, y, wall.z + 0.1)));
    add(new THREE.TubeGeometry(curve, 30, 0.008, 8), metal, "wall cable");
  }

  const tint: Record<string, number> = { commercials: 0xc4562a, edits: 0xe07a34, influencers: 0x2f8f63, cafes: 0x3f8fa8 };
  for (const [name, m] of Object.entries(layout.monitors)) {
    const p = m[form];
    const group = new THREE.Group();
    group.position.fromArray(p.at);
    group.rotation.y = p.ry * RAD;
    const colour = new THREE.Color(tint[m.category]).multiplyScalar(m.main ? 1 : 0.45);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(p.width, p.height), new THREE.MeshBasicMaterial({ color: colour }));
    screen.name = name;
    const body = new THREE.Mesh(box(p.width + 0.024, p.height + 0.024, 0.03), grey(0.02));
    body.name = `${name} body`;
    body.position.z = -0.0165;
    body.castShadow = true;
    group.add(screen, body);
    scene.add(group);
  }

  for (const each of layout.objects) {
    const o = objectFor(each, form);
    if (o.hidden) continue;
    const height = o.size ? o.size[1] : o.h!;
    add(o.size ? box(...o.size) : new THREE.CylinderGeometry(o.r, o.r, height, 40), grey(0.24), o.name, [o.at[0], height / 2, o.at[1]], o.ry);
  }

  const skin = grey(0.16);
  for (const [at, radii, lean] of layout.person.balls) {
    const ball = add(new THREE.SphereGeometry(1, 40, 28), skin, "person", at);
    ball.scale.fromArray(radii);
    ball.rotation.x = -lean * RAD;
  }
  for (const [a, b, ra, rb] of layout.person.limbs) {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const limb = add(new THREE.CylinderGeometry(rb, ra, from.distanceTo(to), 28), skin, "person");
    limb.position.copy(from).lerp(to, 0.5);
    limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    add(new THREE.SphereGeometry(ra, 28, 20), skin, "person", a);
    add(new THREE.SphereGeometry(rb, 28, 20), skin, "person", b);
  }

  const { at, to, power, spreadDeg } = layout.light.lamp;
  const lamp = new THREE.SpotLight(0xffffff, power, 0, spreadDeg * RAD, 1, 2);
  lamp.position.set(...at);
  lamp.target.position.set(...to);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.radius = 6;
  lamp.shadow.normalBias = 0.01;
  scene.add(lamp, lamp.target, new THREE.HemisphereLight(0xbfd0ff, 0x302420, 0.5));
  return scene;
}

/** How much of each screen is left once everything else is in the way, out of what the window shows of it. */
export function visibleShare(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
  const names = Object.keys(layout.monitors);
  const target = new THREE.WebGLRenderTarget(w, h);
  const pixels = new Uint8Array(w * h * 4);
  const swap = new Map<THREE.Mesh, THREE.Material>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    swap.set(o, o.material);
    const id = names.indexOf(o.name) + 1;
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
