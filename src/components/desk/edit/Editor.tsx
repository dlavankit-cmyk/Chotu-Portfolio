import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { films } from "@/content/projects";
import { Desk } from "../Desk";
import { layout, loopNames, mainOf, objectFor, RAD, screenCorners, type DeskObject, type Form } from "../layout";
import type { Stage } from "../stage";
import { catalog, freshName } from "./catalog";
import { blocked, overlaps, spoken } from "./check";
import "./editor.css";

type Mode = "translate" | "rotate" | "scale";
type Warning = { text: string; names: string[] };
const round = (v: number, by = 1000) => Math.round(v * by) / by;
const snapshot = () => JSON.stringify(layout);

/** Lays the desk out by hand. Only the dev server has it: /?edit */
export default function Editor() {
  const [form, setForm] = useState<Form>("desktop");
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("translate");
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [adding, setAdding] = useState(() => catalog()[0].name);
  const [note, setNote] = useState("");
  const [, again] = useState(0);
  const stage = useRef<Stage | null>(null);
  const cover = useRef<HTMLDivElement>(null);
  const controls = useRef<TransformControls | null>(null);
  const outline = useRef<THREE.BoxHelper | null>(null);
  const tags = useRef<HTMLDivElement>(null);
  const past = useRef({ list: [snapshot()], at: 0, saved: snapshot() });
  const timers = useRef({ commit: 0, build: 0 });
  const now = useRef({ form, selected, mode });
  now.current = { form, selected, mode };

  const object = layout.objects.find((o) => o.name === selected);
  const monitor = selected ? layout.monitors[selected] : undefined;
  const dirty = past.current.saved !== snapshot();

  const check = () => {
    const s = stage.current;
    if (!s) return;
    setWarnings([...blocked(s.renderer, s.world, s.rest, s.rest.aspect), ...overlaps(now.current.form)]);
  };

  const commit = () => {
    clearTimeout(timers.current.commit);
    const h = past.current;
    const next = snapshot();
    if (next !== h.list[h.at]) {
      h.list = [...h.list.slice(0, h.at + 1), next].slice(-200);
      h.at = h.list.length - 1;
    }
    check();
    again((n) => n + 1);
  };

  /** Every change goes through here: it shows at once, and what follows within a moment counts as the same step. */
  const change = (edit: () => void) => {
    edit();
    setNote("");
    cancelAnimationFrame(timers.current.build);
    timers.current.build = requestAnimationFrame(() => stage.current?.rebuild());
    clearTimeout(timers.current.commit);
    timers.current.commit = window.setTimeout(commit, 300);
    again((n) => n + 1);
  };

  const travel = (by: number) => {
    commit();
    const h = past.current;
    const at = h.at + by;
    if (at < 0 || at >= h.list.length) return;
    h.at = at;
    const then = JSON.parse(h.list[at]);
    for (const key of Object.keys(layout)) delete (layout as Record<string, unknown>)[key];
    Object.assign(layout, then);
    if (selected && !layout.monitors[selected] && !layout.objects.some((o) => o.name === selected)) setSelected(null);
    stage.current?.rebuild();
    setNote("");
    setTimeout(check, 60);
    again((n) => n + 1);
  };

  const save = async () => {
    commit();
    const body = snapshot();
    const res = await fetch("/__desk/save", { method: "POST", body }).catch(() => null);
    if (res?.ok) past.current.saved = body;
    setNote(res?.ok ? "Saved to src/content/desk-layout.json" : `Not saved: ${res ? await res.text() : "the dev server did not answer"}`);
  };

  /** Where an object sits in the form that is showing. On the phone only what differs there is written down. */
  const place = (o: DeskObject, to: Partial<Pick<DeskObject, "at" | "ry" | "scale" | "hidden">>) => {
    if (form === "phone") o.phone = { ...o.phone, ...to };
    else Object.assign(o, to);
  };

  const add = (from: Omit<DeskObject, "at">, at?: [number, number]) =>
    change(() => {
      const name = freshName(from.name);
      // in front of the chair a little to the left, or beside the one it copies, and on to where there is room
      const spot = at ?? [-0.62, -1.9];
      const made: DeskObject = { ...structuredClone(from), name, at: [...spot] };
      layout.objects.push(made);
      for (let k = 0; k < 60 && overlaps(form).some((w) => w.names.includes(name)); k++) made.at = [round(spot[0] + 0.05 * Math.sqrt(k + 1) * Math.cos(k * 2.4)), round(spot[1] + 0.05 * Math.sqrt(k + 1) * Math.sin(k * 2.4))];
      if (made.phone?.at) made.phone.at = [...made.at];
      setSelected(name);
    });
  const duplicate = () => object && add(object, objectFor(object, form).at);
  const remove = () =>
    object &&
    change(() => {
      layout.objects.splice(layout.objects.indexOf(object), 1);
      setSelected(null);
    });

  /** Writes back what the handles did to the shape itself. */
  const keep = (mesh: THREE.Object3D) => {
    const { form, selected } = now.current;
    const o = layout.objects.find((it) => it.name === selected);
    const ry = round(THREE.MathUtils.euclideanModulo(new THREE.Euler().setFromQuaternion(mesh.quaternion, "YXZ").y / RAD + 180, 360) - 180, 10);
    if (o) {
      const to = { at: [round(mesh.position.x), round(mesh.position.z)] as [number, number], ry, scale: round(mesh.scale.x, 100) };
      const was = objectFor(o, form);
      const changed = Object.fromEntries(Object.entries(to).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as "at"] ?? (k === "ry" ? 0 : 1))));
      if (Object.keys(changed).length) change(() => (form === "phone" ? (o.phone = { ...o.phone, ...changed }) : Object.assign(o, changed)));
    } else if (selected && layout.monitors[selected]) {
      const p = layout.monitors[selected][form];
      change(() => Object.assign(p, { at: mesh.position.toArray().map((v) => round(v)), ry, width: round(p.width * mesh.scale.x), height: round(p.height * mesh.scale.x) }));
    }
  };
  const keeper = useRef(keep);
  keeper.current = keep;

  const onStage = (s: Stage | null) => {
    controls.current?.dispose();
    controls.current = null;
    stage.current = s;
    if (!s) return;
    const c = new TransformControls(s.camera, cover.current!);
    c.setSize(0.8);
    const scene = new THREE.Scene().add(c.getHelper());
    outline.current = new THREE.BoxHelper(new THREE.Object3D(), 0xf4f4f2);
    scene.add(outline.current);
    s.overlay(scene);
    c.addEventListener("objectChange", () => {
      const mesh = c.object!;
      if (c.mode === "scale") {
        // it grows as a whole, whichever handle is pulled
        const k = [mesh.scale.x, mesh.scale.y, mesh.scale.z].sort((a, b) => Math.abs(Math.log(b / mesh.userData.was)) - Math.abs(Math.log(a / mesh.userData.was)))[0];
        mesh.scale.setScalar(THREE.MathUtils.clamp(k, 0.2, 5));
      }
      follow(mesh);
    });
    c.addEventListener("dragging-changed", (e) => {
      if (e.value) c.object!.userData.was = c.object!.scale.x;
      else keeper.current(c.object!);
    });
    controls.current = c;
    setTimeout(check, 300);
  };

  /** A screen takes its frame along, and the outline goes with everything. */
  const follow = (mesh: THREE.Object3D) => {
    const body = layout.monitors[mesh.name] && stage.current?.world.getObjectByName(`${mesh.name} body`);
    if (body) {
      body.position.copy(mesh.position);
      body.quaternion.copy(mesh.quaternion);
      body.scale.copy(mesh.scale);
    }
    outline.current?.setFromObject(mesh);
  };

  // the shapes are made anew after every change, so the handles are put back on the one that is selected
  useEffect(() => {
    const tick = () => {
      const s = stage.current;
      const c = controls.current;
      if (!s || !c) return;
      const { selected, mode, form } = now.current;
      const mesh = selected ? s.world.getObjectByName(selected) : undefined;
      if (outline.current) outline.current.visible = !!mesh;
      if (!mesh) c.detach();
      else if (c.object !== mesh) {
        c.attach(mesh);
        follow(mesh);
      }
      const screen = !!selected && !!layout.monitors[selected];
      if (c.mode !== mode) c.setMode(mode);
      c.showX = mode !== "rotate";
      c.showZ = mode !== "rotate";
      c.showY = mode === "rotate" || screen || mode === "scale";
      const box = cover.current!;
      for (const el of tags.current!.children as unknown as HTMLElement[]) {
        const [p] = screenCorners(layout.monitors[mainOf(el.dataset.category!)][form], 0.03).map((v) => v.project(s.camera));
        el.style.transform = `translate(${((p.x + 1) * box.clientWidth) / 2}px, ${((1 - p.y) * box.clientHeight) / 2}px)`;
      }
    };
    const timer = setInterval(tick, 50);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => stage.current?.wake(monitor?.category ?? null), [selected]);
  useEffect(() => void setTimeout(check, 400), [form]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).matches("input, select, textarea") && !(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      const held = e.metaKey || e.ctrlKey;
      if (held && k === "z") travel(e.shiftKey ? 1 : -1);
      else if (held && k === "s") void save();
      else if (held && k === "d") duplicate();
      else if (k === "delete" || k === "backspace") remove();
      else if (k === "escape") setSelected(null);
      else return;
      e.preventDefault();
    };
    const onLeave = (e: BeforeUnloadEvent) => past.current.saved !== snapshot() && e.preventDefault();
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  });

  // pick something up and slide it over the table
  const drag = useRef<{ mesh: THREE.Object3D; off: THREE.Vector3 } | null>(null);
  const ray = (e: PointerEvent) => {
    const o = cover.current!.getBoundingClientRect();
    const r = new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2(((e.clientX - o.left) / o.width) * 2 - 1, 1 - ((e.clientY - o.top) / o.height) * 2), stage.current!.camera);
    return r;
  };
  const table = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const onDown = (e: PointerEvent) => {
    if (!stage.current || controls.current?.axis) return;
    const r = ray(e);
    const hit = r.intersectObjects(stage.current.world.children, false)[0]?.object;
    // a screen can be picked up by its frame too, which is named after it
    const screen = hit?.name.replace(/ body$/, "");
    setSelected(hit?.userData.object ? hit.name : screen && layout.monitors[screen] ? screen : null);
    const at = r.ray.intersectPlane(table, new THREE.Vector3());
    if (hit?.userData.object && at) {
      drag.current = { mesh: hit, off: hit.position.clone().sub(at) };
      cover.current!.setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: PointerEvent) => {
    const at = drag.current && ray(e).ray.intersectPlane(table, new THREE.Vector3());
    if (!at) return;
    const { mesh, off } = drag.current!;
    mesh.position.set(at.x + off.x, 0, at.z + off.z);
    follow(mesh);
  };
  const onUp = () => {
    if (drag.current) keep(drag.current.mesh);
    drag.current = null;
  };

  const number = (label: string, value: number, set: (v: number) => void, step = 0.01) => (
    <label key={label}>
      {label}
      <input type="number" step={step} value={value} onChange={(e) => e.target.value !== "" && change(() => set(+e.target.value))} />
    </label>
  );
  const slider = (label: string, value: number, set: (v: number) => void, max: number, min = 0, step = 0.01) => (
    <label key={label} className="edit-slider">
      {label}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => change(() => set(+e.target.value))} />
      <output>{value}</output>
    </label>
  );
  const button = (label: ReactNode, onClick: () => void, off = false, on = false) => (
    <button type="button" onClick={onClick} disabled={off} aria-pressed={on || undefined}>
      {label}
    </button>
  );
  const shown = object && objectFor(object, form);
  const p = monitor?.[form];
  const { light, grain, categories } = layout;
  const bad = new Set(warnings.flatMap((w) => w.names));

  return (
    <div className="edit">
      <div className="edit-view">
        <div className={`edit-frame edit-frame-${form}`}>
          <div ref={cover} className="edit-cover" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
          <div ref={tags} className="edit-tags">
            {categories.filter((c) => c.placeholder).map((c) => <b key={c.id} data-category={c.id}>Placeholder films</b>)}
          </div>
          {/* after the layer that takes the pointer, because the handles are tied to that one as soon as the stage is up */}
          <Desk calm={false} busy onEnter={() => {}} onStage={onStage} />
        </div>
      </div>
      <aside className="edit-panel">
        <section className="edit-row">
          {button("Desktop", () => setForm("desktop"), false, form === "desktop")}
          {button("Phone", () => setForm("phone"), false, form === "phone")}
        </section>
        <section className="edit-row">
          {button("Undo", () => travel(-1), past.current.at === 0)}
          {button("Redo", () => travel(1), past.current.at === past.current.list.length - 1)}
          {button(dirty ? "Save" : "Saved", save, !dirty, dirty)}
        </section>
        {note && <p role="status">{note}</p>}

        <section aria-live="polite">
          <h2>{warnings.length ? "Needs a look" : "Nothing blocks a screen or overlaps"}</h2>
          {warnings.map((w) => (
            <button key={w.text} type="button" className="edit-warning" onClick={() => setSelected(w.names.find((n) => layout.objects.some((o) => o.name === n)) ?? w.names.find((n) => layout.monitors[n]) ?? null)}>
              {w.text}
            </button>
          ))}
        </section>

        <section>
          <h2>{selected ? (monitor ? `${spoken(selected)} screen` : selected) : "Click anything on the desk"}</h2>
          {selected && (
            <>
              <div className="edit-row">
                {button("Move", () => setMode("translate"), false, mode === "translate")}
                {button("Turn", () => setMode("rotate"), false, mode === "rotate")}
                {button("Resize", () => setMode("scale"), false, mode === "scale")}
              </div>
              <div className="edit-fields">
                {object && shown && [
                  number("Across", shown.at[0], (v) => place(object, { at: [v, shown.at[1]] })),
                  number("Away", -shown.at[1], (v) => place(object, { at: [shown.at[0], -v] })),
                  number("Turned", shown.ry ?? 0, (v) => place(object, { ry: v }), 1),
                  number("Size", shown.scale ?? 1, (v) => v > 0 && place(object, { scale: v }), 0.05),
                ]}
                {p && [
                  number("Across", p.at[0], (v) => (p.at[0] = v)),
                  number("Up", p.at[1], (v) => (p.at[1] = v)),
                  number("Away", -p.at[2], (v) => (p.at[2] = -v)),
                  number("Turned", p.ry, (v) => (p.ry = v), 1),
                ]}
              </div>
              {object && shown && (
                <div className="edit-row">
                  {button("Duplicate", duplicate)}
                  {button(shown.hidden ? "Show" : "Hide", () => change(() => place(object, { hidden: !shown.hidden })))}
                  {button("Delete", remove)}
                </div>
              )}
              {monitor && (
                <label>
                  Plays
                  <select value={monitor.loop} onChange={(e) => change(() => (monitor.loop = e.target.value))}>
                    {loopNames().map((name) => <option key={name} value={name}>{`${name} (${films[layout.loops[name].film].title})`}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
        </section>

        <section>
          <h2>Add</h2>
          <div className="edit-row">
            <select aria-label="What to add" value={adding} onChange={(e) => setAdding(e.target.value)}>
              {catalog().map((o) => <option key={o.name}>{o.name}</option>)}
            </select>
            {button("Add", () => add(catalog().find((o) => o.name === adding)!))}
          </div>
          <ul className="edit-list">
            {layout.objects.map((o) => (
              <li key={o.name}>
                <button type="button" aria-pressed={o.name === selected} className={bad.has(o.name) ? "edit-bad" : ""} onClick={() => setSelected(o.name)}>
                  {o.name}
                  {objectFor(o, form).hidden && " (hidden)"}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Categories</h2>
          {categories.map((c, i) => (
            <div key={c.id} className="edit-category">
              <input aria-label={`Label of ${c.id}`} value={c.label} onChange={(e) => change(() => (c.label = e.target.value))} />
              {button("Up", () => change(() => categories.splice(i - 1, 0, ...categories.splice(i, 1))), i === 0)}
              {button("Down", () => change(() => categories.splice(i + 1, 0, ...categories.splice(i, 1))), i === categories.length - 1)}
              <label className="edit-check">
                <input type="checkbox" checked={!!c.placeholder} onChange={(e) => change(() => (e.target.checked ? (c.placeholder = true) : delete c.placeholder))} />
                Placeholder
              </label>
            </div>
          ))}
        </section>

        <section>
          <h2>Light</h2>
          {slider("Lamp", light.lamp.power, (v) => (light.lamp.power = v), 12, 0, 0.1)}
          {slider("Lamp width", light.lamp.spreadDeg, (v) => (light.lamp.spreadDeg = v), 85, 20, 1)}
          <label className="edit-slider">
            Lamp colour
            <input type="color" value={light.lamp.colour} onChange={(e) => change(() => (light.lamp.colour = e.target.value))} />
          </label>
          {slider("Shadows", light.ambient, (v) => (light.ambient = v), 1)}
          {slider("From screens", light.screens, (v) => (light.screens = v), 3, 0, 0.05)}
          {slider("Screens idle", light.idle, (v) => (light.idle = v), 1)}
          {slider("Screens dimmed", light.others, (v) => (light.others = v), 1)}
        </section>
        <section>
          <h2>Grain</h2>
          {slider("Dot size", grain.cell, (v) => (grain.cell = v), 4, 0.5, 0.05)}
          {slider("Strength", grain.amount, (v) => (grain.amount = v), 1)}
        </section>
      </aside>
    </div>
  );
}
