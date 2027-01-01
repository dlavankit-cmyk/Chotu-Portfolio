import * as THREE from "three";
import { layout, objectFor, RAD, type DeskObject, type Form } from "./layout";

/** One light for each screen: where it is, which way it faces, its area, and the colour it gives off right now. */
export type Glow = { uAt: { value: THREE.Vector3[] }; uFacing: { value: THREE.Vector3[] }; uArea: { value: number[] }; uGives: { value: THREE.Vector3[] } };
const SCREENS = Object.keys(layout.monitors).length;
export const createGlow = (): Glow => {
  const each = <T>(make: () => T) => Array.from({ length: SCREENS }, make);
  return { uAt: { value: each(() => new THREE.Vector3()) }, uFacing: { value: each(() => new THREE.Vector3()) }, uArea: { value: each(() => 0) }, uGives: { value: each(() => new THREE.Vector3()) } };
};

const GLOW = /* glsl */ `
layout(location = 1) out highp vec4 oKeep;
uniform float uKeep;
uniform vec3 uAt[${SCREENS}];
uniform vec3 uFacing[${SCREENS}];
uniform float uArea[${SCREENS}];
uniform vec3 uGives[${SCREENS}];
varying vec3 vSpot;
vec3 fromScreens(vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${SCREENS}; i++) {
    vec3 d = uAt[i] - vSpot;
    float r2 = dot(d, d);
    vec3 l = d * inversesqrt(r2);
    // a screen is wide, so what lies close to it is lit a little past its edge
    float seen = max(dot(n, l) * 0.85 + 0.15, 0.0) * max(0.12 - dot(l, uFacing[i]), 0.0);
    sum += uGives[i] * seen * uArea[i] / (r2 + uArea[i] * 0.35);
  }
  return sum;
}`;

/** Adds the screens' light to a material, turns its result into the colour on screen, and notes how crisp the grain leaves it. */
function lit(material: THREE.MeshStandardMaterial, glow: Glow, keep: number) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, glow, { uKeep: { value: keep } });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot;").replace("#include <fog_vertex>", "vSpot = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${GLOW}`)
      .replace("#include <opaque_fragment>", "outgoingLight += diffuseColor.rgb * fromScreens(inverseTransformDirection(normal, viewMatrix));\n#include <opaque_fragment>")
      .replace("#include <colorspace_fragment>", "gl_FragColor = sRGBTransferOETF(vec4(min(gl_FragColor.rgb, 1.0), 1.0));\noKeep = vec4(uKeep);");
  };
  return material;
}

/** What the grain keeps crisp: the desk and what is on it. Walls, screens and the person take all of it. */
const CRISP = 1;
const FULL = 0;

/**
 * The room until the real one is rendered: plain shapes in the right places, lit by the lamp and the screens.
 * Every mesh carries the name it has in the layout file.
 */
export function createWorld(form: Form, glow: Glow) {
  const scene = new THREE.Scene();
  const grey = (v: number, keep: number) => lit(new THREE.MeshStandardMaterial({ color: new THREE.Color(v, v, v), roughness: 0.9 }), glow, keep);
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

  const { table, wall, room } = layout;
  add(box(table.width, table.thickness, table.frontZ - table.backZ), grey(0.5, CRISP), "table", [0, -table.thickness / 2, (table.frontZ + table.backZ) / 2]);
  // closed on every side: wherever the camera turns, it looks at something
  const shell = grey(0.06, FULL);
  shell.side = THREE.BackSide;
  add(box(room.halfWidth * 2, room.ceiling - room.floor, room.back - wall.z), shell, "room", [0, (room.ceiling + room.floor) / 2, (room.back + wall.z) / 2]).castShadow = false;
  const metal = grey(0.1, FULL);
  for (const x of wall.posts) add(box(0.035, wall.height, 0.035), metal, "rack post", [x, wall.height / 2, wall.z + 0.03]);
  for (const y of wall.rails) add(box(table.width, 0.03, 0.03), metal, "rack rail", [0, y, wall.z + 0.06]);
  for (const line of wall.cables) {
    const curve = new THREE.CatmullRomCurve3(line.map(([x, y]) => new THREE.Vector3(x, y, wall.z + 0.1)));
    add(new THREE.TubeGeometry(curve, 30, 0.008, 8), metal, "wall cable");
  }

  const frame = grey(0.03, FULL);
  for (const [name, m] of Object.entries(layout.monitors)) {
    const p = m[form];
    const body = add(box(p.width + 0.024, p.height + 0.024, 0.03), frame, `${name} body`);
    body.geometry.translate(0, 0, -0.0165);
    body.position.fromArray(p.at);
    body.rotation.y = p.ry * RAD;
  }

  const thing = grey(0.3, CRISP);
  for (const each of layout.objects) {
    const o = objectFor(each, form);
    if (!o.hidden) scene.add(shapeOf(o, thing));
  }

  const hoodie = grey(0.2, FULL);
  const hand = grey(0.3, CRISP);
  for (const [at, radii, lean] of layout.person.balls) {
    const ball = add(new THREE.SphereGeometry(1, 40, 28), hoodie, "person", at);
    ball.scale.fromArray(radii);
    ball.rotation.x = -lean * RAD;
  }
  for (const [a, b, ra, rb] of layout.person.limbs) {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    // the thinnest ones are the hands
    const material = ra < 0.04 ? hand : hoodie;
    const limb = add(new THREE.CylinderGeometry(rb, ra, from.distanceTo(to), 28), material, "person");
    limb.position.copy(from).lerp(to, 0.5);
    limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    add(new THREE.SphereGeometry(ra, 28, 20), material, "person", a);
    add(new THREE.SphereGeometry(rb, 28, 20), material, "person", b);
  }

  const { lamp: l, ambient } = layout.light;
  const lamp = new THREE.SpotLight(l.colour, l.power, 0, l.spreadDeg * RAD, 1, 2);
  lamp.position.set(...l.at);
  lamp.target.position.set(...l.to);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.radius = 6;
  lamp.shadow.normalBias = 0.01;
  scene.add(lamp, lamp.target, new THREE.HemisphereLight(0x8fb0ff, 0x1a1420, ambient));
  return scene;
}

export const heightOf = (o: DeskObject) => (o.size ? o.size[1] : o.h!) * (o.scale ?? 1);

function shapeOf(o: DeskObject, material: THREE.Material) {
  const height = o.size ? o.size[1] : o.h!;
  const geometry = o.size ? new THREE.BoxGeometry(...o.size) : new THREE.CylinderGeometry(o.r, o.r, height, 40);
  // it stands on its own origin, so turning and scaling never lift it off the table
  geometry.translate(0, height / 2, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = o.name;
  mesh.userData.object = true;
  mesh.position.set(o.at[0], 0, o.at[1]);
  mesh.rotation.y = (o.ry ?? 0) * RAD;
  mesh.scale.setScalar(o.scale ?? 1);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function disposeWorld(scene: THREE.Scene) {
  scene.traverse((o) => {
    if (o instanceof THREE.SpotLight) o.shadow.dispose();
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    (o.material as THREE.Material).dispose();
  });
}
