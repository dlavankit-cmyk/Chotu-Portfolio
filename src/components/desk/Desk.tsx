import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";
import type { PerspectiveCamera } from "three";
import * as THREE from "three";
import { deskCamera, formFor, layout, mainOf, screenCorners, type Form } from "./layout";
import { createStage, screenAt, type Film, type Stage } from "./stage";

export type DeskHandle = {
  /** Flies to a screen; `done` once it fills the window. Calling it or `pull` on the way turns smoothly. */
  push: (name: string, done: () => void) => void;
  pull: (done: () => void) => void;
  show: (film: Film) => void;
  carry: (name: string) => ReturnType<Stage["carry"]> | null;
  /** Puts the keyboard back on a category. False if it cannot take it yet. */
  focus: (category: string) => boolean;
};

type Props = {
  ref?: Ref<DeskHandle>;
  /** Start in front of this screen instead of in the chair. */
  from?: string;
  calm: boolean;
  /** Takes no input: something is on the move. */
  busy: boolean;
  onWake?: (category: string) => void;
  onEnter: (monitor: string) => void;
  /** The first whole picture is up. `flat` is true where there is no WebGL. */
  onReady?: (flat: boolean) => void;
  /** Only the edit mode uses this. */
  onStage?: (stage: Stage | null) => void;
  children?: ReactNode;
};

/** The opening: his desk, with a screen or two for each tunnel. */
export function Desk({ ref, from, calm, busy, onWake, onEnter, onReady, onStage, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const stage = useRef<Stage | null>(null);
  const view = useRef<PerspectiveCamera | null>(null);
  const [form, setForm] = useState<Form>(() => formFor(window.innerWidth, window.innerHeight));
  const [flat, setFlat] = useState(false);
  const [ready, setReady] = useState(false);
  const [awake, setAwake] = useState<string | null>(null);
  const size = useRef({ w: 1, h: 1 });
  const props = useRef({ onReady, onStage });
  props.current = { onReady, onStage };

  const wake = (category: string | null) => {
    if (category !== awake) {
      setAwake(category);
      stage.current?.wake(category);
    }
    if (category) onWake?.(category);
  };

  /** Lays each label in the lower left corner of its screen, level with the floor whatever way the screen faces. */
  const placeLabels = (camera: PerspectiveCamera, away: number) => {
    view.current = camera;
    const { w, h } = size.current;
    const words = String(Math.max(0, 1 - away * 5));
    root.current?.style.setProperty("--words", words);
    for (const [category, el] of labels.current) {
      const m = layout.monitors[mainOf(category)];
      const px = (v: THREE.Vector3) => {
        v.project(camera);
        return [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2];
      };
      const [, , r, l] = screenCorners(m[formFor(w, h)], 0.035).map(px);
      const slope = (r[1] - l[1]) / (r[0] - l[0]);
      el.style.transform = `translate(${l[0]}px, ${l[1] + Math.min(0, slope * el.offsetWidth)}px) translateY(-100%)`;
    }
  };

  useLayoutEffect(() => {
    const box = root.current!;
    let made: Stage | null = null;
    try {
      made = createStage(holder.current!, { calm, from, onView: placeLabels });
    } catch {
      setFlat(true);
    }
    stage.current = made;
    props.current.onStage?.(made);
    const fit = () => {
      const [w, h] = [Math.max(1, box.clientWidth), Math.max(1, box.clientHeight)];
      size.current = { w, h };
      const r = header.current!.getBoundingClientRect();
      const o = box.getBoundingClientRect();
      const words = { width: r.right - o.left, height: r.bottom - o.top };
      setForm(formFor(w, h));
      if (made) return made.resize(w, h, words);
      // without WebGL the picture is laid out by the same camera, so the links still sit on their screens
      const camera = deskCamera(w, h, words);
      const plate = layout.plate.still[formFor(w, h)];
      const tall = h / 2 / Math.tan((camera.fov * Math.PI) / 360);
      const img = holder.current!.querySelector("img");
      if (img)
        Object.assign(img.style, {
          width: `${2 * plate.halfWidth * tall}px`,
          height: `${(plate.up + plate.down) * tall}px`,
          left: `${w / 2 - plate.halfWidth * tall}px`,
          top: `${h / 2 - camera.view!.offsetY - plate.up * tall}px`,
        });
      placeLabels(camera, 0);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    // the name's width is only right in its own font
    let gone = false;
    void document.fonts.load("20px Outfit").then(() => !gone && fit());
    const shown = () => {
      if (gone) return;
      setReady(true);
      props.current.onReady?.(!made);
    };
    if (made) {
      made.run(true);
      // coming back from a tunnel, the film is the picture, so there is nothing to wait for
      void Promise.race([from ? null : made.loaded(), new Promise((r) => setTimeout(r, from ? 0 : 2500))]).then(() => requestAnimationFrame(() => requestAnimationFrame(shown)));
    } else shown();
    return () => {
      gone = true;
      watch.disconnect();
      props.current.onStage?.(null);
      stage.current = null;
      made?.dispose();
    };
  }, [calm]);

  // labels appear and go with the shape of the window, so they are placed again once they are there
  useLayoutEffect(() => {
    if (view.current) placeLabels(view.current, 0);
  }, [form, flat, ready]);

  useImperativeHandle(ref, () => ({
    push: (name, done) => (stage.current ? stage.current.push(name, done) : done()),
    pull: (done) => (stage.current ? stage.current.pull(done) : done()),
    show: (film) => stage.current?.show(film),
    carry: (name) => stage.current?.carry(name) ?? null,
    focus: (category) => {
      const el = root.current?.querySelector<HTMLElement>(`a[href="#${category}"]`);
      el?.focus({ preventScroll: true });
      return !!el && document.activeElement === el;
    },
  }));

  const under = (e: { clientX: number; clientY: number }) => {
    const o = root.current!.getBoundingClientRect();
    return view.current && screenAt(e.clientX - o.left, e.clientY - o.top, view.current, size.current.w, size.current.h);
  };
  const touched = useRef(false);

  const link = (category: string, className?: string, children?: ReactNode) => ({
    href: `#${category}`,
    className,
    children,
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && !busy && wake(category),
    onFocus: () => !busy && wake(category),
    onClick: (e: MouseEvent) => {
      // a new tab or window is the browser's business
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      e.stopPropagation();
      if (!busy) onEnter(mainOf(category));
    },
  });

  return (
    <div
      ref={root}
      className={`desk desk-${form}${ready ? " desk-ready" : ""}${awake ? " desk-awake" : ""}`}
      onPointerDown={(e) => (touched.current = e.pointerType !== "mouse")}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse" || busy) return;
        const { w, h } = size.current;
        const o = root.current!.getBoundingClientRect();
        stage.current?.point(((e.clientX - o.left) / w) * 2 - 1, 1 - ((e.clientY - o.top) / h) * 2);
        const name = under(e);
        root.current!.style.cursor = name ? "pointer" : "";
        if (!(e.target as Element).closest("a")) wake(name && layout.monitors[name].category);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        stage.current?.point(0, 0);
        if (!busy) wake(null);
      }}
      onClick={(e) => {
        const name = busy ? null : under(e);
        if (!name) return touched.current && !busy ? wake(null) : undefined;
        const { category } = layout.monitors[name];
        // a finger cannot hover, so its first tap wakes the screens and the second goes in
        if (touched.current && awake !== category) return wake(category);
        onEnter(name);
      }}
    >
      <div ref={holder} className="desk-picture" aria-hidden="true">
        {flat && <img src={`desk/still-${form}.jpg`} alt="" />}
      </div>
      <header ref={header} className="desk-name">
        <h1>{layout.name}</h1>
        <p>{layout.role}</p>
      </header>
      <nav aria-label="Work">
        {layout.categories.map(({ id, label }) => {
          const hold = (el: HTMLElement | null) => void (el ? labels.current.set(id, el) : labels.current.delete(id));
          const lit = awake === id ? " desk-lit" : "";
          // on a phone the list below is the way in, and the words on the screens only name them
          return form === "phone" ? (
            <span key={id} ref={hold} aria-hidden="true" className={`desk-label${lit}`}>
              {label}
            </span>
          ) : (
            <a key={id} ref={hold as never} {...link(id, `desk-label${lit}`, <span>{label}</span>)} />
          );
        })}
        {form === "phone" && <div className="desk-list">{layout.categories.map(({ id, label }) => <a key={id} {...link(id, awake === id ? "desk-lit" : "", label)} />)}</div>}
      </nav>
      {children}
    </div>
  );
}
