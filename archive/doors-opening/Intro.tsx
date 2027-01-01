import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { intro } from "@/content/intro";
import { createPortals } from "./portals";
import type { Tunnel } from "@/content/tunnels";
import type { DoorRect } from "./Doorway";

type Props = {
  /** True once a doorway was chosen. */
  leaving: boolean;
  tunnels: Tunnel[];
  picked: number;
  onPick: (i: number) => void;
  /** The light is on and the choice is open. `flat` when there is no WebGL to draw the doorways with. */
  onReady: (flat: boolean) => void;
  /** With a rect, the button is to open as a doorway; with none, the way in is through the one that is lit. */
  onEnter: (rect: DoorRect | null, i: number) => void;
  /** The doorway as it comes closer: its outline on the screen, and how far the corridor has come up in it. */
  onDive: (outline: string, shown: number) => void;
  onThrough: () => void;
};

// One shape carries the whole opening. A record light bounces up while the greeting rises, lands and
// bursts into a frame running his photos. The frame folds back into the light, which crouches and jumps
// clean off the top of the screen. From up there it comes on again as a lamp, and its light falls on
// the doorways that have been standing in the dark below.
const HIT = 0.85; // the light lands and becomes the frame
const SHUT = 2.45; // the frame starts to fold up
const DOWN = SHUT + 0.42; // it is the record light again
const JUMP = DOWN + 0.16; // it has crouched, and goes
const AWAY = JUMP + 0.5; // it is out of sight
const LAMP = AWAY + 0.12; // the lamp is on
const LAND = LAMP + 0.62; // and its light reaches the floor
const WORDS = LAND + 0.45; // the lines follow
const END = LAND + 1.8;
/** From the click until you are through the doorway. */
const ENTER = 1.9;

const DOT = 22;
const FRAME = { w: 168, h: 112, y: -20 };
const LEAP = 130;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (x: number) => 1 - (1 - x) ** 3;
const outHard = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => x * x * (3 - 2 * x);
/** Quick away, long to come to rest. */
const settle = (x: number) => 1 - (1 - x) ** 3 * (1 + 3 * x);
/** Leaves at 1, swings past 0 and settles on it. */
const wobble = (x: number, speed = 13, damp = 6) => (x < 0 ? 0 : Math.exp(-damp * x) * Math.cos(speed * x));

function Letters({ text }: { text: string }) {
  return [...text].map((c, i) => (
    <span key={i} className="inline-block whitespace-pre opacity-0">
      {c}
    </span>
  ));
}

export function Intro({ leaving, tunnels, picked, onPick, onReady, onEnter, onDive, onThrough }: Props) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);
  const [flat, setFlat] = useState(false);
  const [diving, setDiving] = useState(false);
  const live = useRef({ picked, onReady, onDive, onThrough });
  live.current = { picked, onReady, onDive, onThrough };
  const into = useRef<() => boolean>(() => false);
  const show = useRef<((i: number) => void) | null>(null);
  useEffect(() => show.current?.(picked), [picked]);

  useEffect(() => {
    const el = root.current!;
    const get = <T extends Element = HTMLElement>(part: string) => el.querySelector<T & ElementCSSInlineStyle>(`[data-part="${part}"]`)!;
    const body = get("body");
    const rec = get("rec");
    const frame = get("frame");
    const strip = get("strip");
    const stage = get<HTMLCanvasElement>("stage");
    const corners = [...frame.querySelectorAll("b")];
    const hello = get("hello");
    const name = get("name");
    const words = [...el.querySelectorAll<HTMLElement>('[data-part="word"]')];
    const gates = [...el.querySelectorAll<HTMLElement>('[data-part="gate"]')];
    const foot = get("foot");

    const rise = (group: HTMLElement, t: number, from: number, step: number) => {
      [...group.children].forEach((c, i) => {
        const k = out(seg(t, from + i * step, from + i * step + 0.22));
        const s = (c as HTMLElement).style;
        s.opacity = String(k);
        s.transform = `translateY(${(1 - k) * 16}px)`;
      });
    };

    // seconds since the way in was taken, or -1
    let dive = -1;
    let scene: ReturnType<typeof createPortals> | null = null;
    const look = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0 };

    const draw = (t: number, dt: number) => {
      // the shape: light, then frame
      let x = 0;
      let tilt = 0;
      let w: number, h: number, r: number, y: number;
      if (t < HIT) {
        const u = (t / HIT) * 2 - 1; // hangs at the top, quick at both ends
        const rush = u * u * out(seg(t, 0, 0.12));
        const d = DOT * out(seg(t, 0, 0.14));
        y = -LEAP * (1 - Math.abs(u) ** 3);
        w = d * (1 - 0.18 * rush);
        h = d * (1 + 0.4 * rush);
        r = d;
      } else if (t < SHUT || !scene) {
        const k = outHard(seg(t, HIT, HIT + 0.55));
        w = mix(DOT, FRAME.w, k);
        h = mix(DOT, FRAME.h, outHard(seg(t, HIT, HIT + 0.3)));
        r = 12;
        y = FRAME.y * k;
      } else {
        // everything it did to open, backwards
        const k = inOut(seg(t, SHUT, DOWN));
        w = mix(FRAME.w, DOT, k);
        h = mix(FRAME.h, DOT, inOut(seg(t, SHUT + 0.06, DOWN)));
        r = mix(12, DOT, k);
        y = FRAME.y * (1 - k);
        // down on its heels, then up, losing a little speed to gravity on the way
        const crouch = Math.sin(Math.PI * seg(t, DOWN - 0.04, JUMP + 0.03));
        const u = seg(t, JUMP, AWAY);
        const gone = u * (1.45 - 0.45 * u);
        const stretch = u > 0 ? 0.9 * (1 - u * 0.35) : 0;
        w *= 1 + 0.3 * crouch - 0.28 * stretch;
        h *= 1 - 0.32 * crouch + 0.8 * stretch;
        const lamp = scene?.lamp() ?? { x: window.innerWidth / 2, y: 0 };
        x = (Math.max(window.innerWidth * 0.06, lamp.x) - window.innerWidth / 2) * gone;
        y += 5 * crouch - (window.innerHeight / 2 + 60) * gone;
        tilt = u > 0 ? Math.atan2(x, window.innerHeight / 2 + 60) : 0;
      }
      body.style.width = `${w}px`;
      body.style.height = `${h}px`;
      body.style.borderRadius = `${r}px`;
      body.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) rotate(${tilt}rad)`;
      body.style.visibility = t < AWAY || !scene ? "visible" : "hidden";

      // the red shrinks back to a record light in the corner
      const shrink = t < SHUT || !scene ? outHard(seg(t, HIT + 0.02, HIT + 0.5)) : 1 - inOut(seg(t, SHUT, DOWN - 0.06));
      const cx = mix(w / 2, w - 14, shrink);
      const cy = mix(h / 2, 14, shrink);
      rec.style.clipPath = t < HIT || (scene && t > DOWN) ? "none" : `circle(${mix(110, 4, shrink)}px at ${cx}px ${cy}px)`;

      // shots cut past, each one sliding in
      const beat = (t - HIT - 0.3) / 0.25;
      const step = Math.min(intro.shots - 1, Math.max(0, Math.floor(beat)));
      const at = Math.min(intro.shots - 1, step + (beat > 0 ? outHard(clamp(beat - step)) : 0));
      strip.style.transform = `translateX(${-FRAME.w * at}px)`;
      corners.forEach((c) => (c.style.opacity = String(1 - seg(t, SHUT, SHUT + 0.15))));

      // words
      rise(hello, t, 0.05, 0.075);
      const knocked = seg(t, HIT - 0.03, HIT + 0.05);
      hello.style.opacity = String(1 - knocked);
      hello.style.transform = `translate(-50%, -50%) translateY(${knocked * 14}px)`;
      rise(name, t, HIT + 0.04, 0.034);
      name.style.opacity = String(1 - inOut(seg(t, SHUT + 0.05, SHUT + 0.3)));
      name.style.letterSpacing = "0.12em";
      name.style.transform = `translate(-50%, -50%) translateY(${62 + 14 * wobble(t - HIT, 11, 7)}px)`;
      words.forEach((c, i) => (c.style.opacity = String(inOut(seg(t, WORDS + i * 0.12, WORDS + i * 0.12 + 0.45)))));

      if (t < SHUT || !scene) return;
      // the night comes up once the photo has gone from it
      stage.style.opacity = String(inOut(seg(t, DOWN - 0.1, AWAY)));
      const ease = 1 - Math.exp(-dt * 3);
      look.x += (pointer.x - look.x) * ease;
      look.y += (pointer.y - look.y) * ease;
      const k = seg(dive, 0, ENTER);
      const enter = dive < 0 ? 0 : k ** 1.5 * (1.5 - 0.5 * k);
      // light has weight here: it starts slowly and lands at full speed
      const drop = seg(t, LAMP, LAND);
      scene.draw({ dt, near: settle(seg(t, DOWN - 0.1, LAND + 0.9)), fall: drop ** 1.7 * mix(0.75, 1, seg(t, LAND - 0.1, LAND + 0.5)), landed: t - LAND, enter, look });
      gates.forEach((gate, i) => {
        const c = scene!.corners(i);
        const f = scene!.foot(i);
        const s = gate.style;
        s.transform = `translate(${f.x}px, ${c[0].y}px) translateX(-50%)`;
        s.width = `${Math.abs(c[1].x - c[0].x) + 24}px`;
        s.height = `${f.y - c[0].y}px`;
        s.opacity = String(inOut(seg(t, WORDS + Math.abs(i - live.current.picked) * 0.12, WORDS + 0.45 + Math.abs(i - live.current.picked) * 0.12)));
      });
      if (dive < 0) return;
      const c = scene.corners(live.current.picked);
      // the corridor wakes inside the doorway once there is room to see it
      live.current.onDive(`polygon(${c.map((p) => `${p.x}px ${p.y}px`).join(", ")})`, inOut(seg(enter, 0.42, 0.8)));
      if (k >= 1) {
        gone = true;
        live.current.onThrough();
      }
    };

    let raf = 0;
    let last = 0;
    let t = 0;
    let over = false;
    let gone = false;
    const resize = () => scene?.resize(window.innerWidth, window.innerHeight, foot.getBoundingClientRect().top - (window.innerHeight < 440 ? 44 : 58));
    try {
      const made = createPortals(stage, tunnels.map((it) => it.palette));
      scene = made;
      resize();
      made.pick(live.current.picked);
      show.current = (i) => {
        made.pick(i);
        if (reduced) draw(END, 0);
      };
      // drawn once out of sight, so the first real frame does not stutter
      made.draw({ dt: 0, near: 0, fall: 0, landed: -1, enter: 0, look });
      into.current = () => {
        if (reduced) return false;
        if (dive < 0) dive = 0;
        return true;
      };
    } catch {
      // no WebGL here: the photo stays, and a row of words carries the choice
      setFlat(true);
    }
    const ready = () => {
      setDone(true);
      live.current.onReady(!scene);
    };
    const finish = () => (t = Math.max(t, WORDS));
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      t += dt;
      if (dive >= 0) dive += dt;
      draw(t, dt);
      if (gone) return;
      if (!over && t >= WORDS + 0.1) {
        over = true;
        ready();
      }
      raf = requestAnimationFrame(tick);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = 1 - (e.clientY / window.innerHeight) * 2;
    };
    const onResize = () => {
      resize();
      if (reduced) draw(END, 0);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove);
    // no one has to sit through it twice
    window.addEventListener("pointerdown", finish);
    window.addEventListener("keydown", finish);

    if (reduced) {
      draw(END, 0);
      ready();
    } else {
      // wait for the font and the shots, but never for long
      const shots = new Image();
      shots.src = intro.strip;
      const loaded = Promise.all([shots.decode().catch(() => {}), document.fonts.load('500 26px "Outfit"')]);
      Promise.race([loaded, new Promise((r) => setTimeout(r, 1500))]).then(() => {
        if (!gone) raf = requestAnimationFrame(tick);
      });
    }
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      scene?.dispose();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", finish);
      window.removeEventListener("keydown", finish);
    };
  }, [reduced]);

  const enter = (i: number, el: HTMLElement) => {
    if (into.current()) {
      setDiving(true);
      return onEnter(null, i);
    }
    const { left, top, width, height } = el.getBoundingClientRect();
    onEnter({ left, top, width, height }, i);
  };
  /** A doorway that was tapped out of the dark is given its light before you go in. */
  const soon = useRef(0);
  useEffect(() => () => clearTimeout(soon.current), []);
  const choose = (i: number, el: HTMLElement) => {
    clearTimeout(soon.current);
    if (i === picked || reduced) {
      onPick(i);
      return enter(i, el);
    }
    onPick(i);
    soon.current = window.setTimeout(() => enter(i, el), 520);
  };
  // a finger has no hover: sliding it along the doorways takes the light with it
  const slid = useRef({ x: 0, on: false });
  const slide = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || !done || leaving) return;
    if (!slid.current.on && Math.abs(e.clientX - slid.current.x) < 14) return;
    slid.current.on = true;
    clearTimeout(soon.current);
    const far = [...root.current!.querySelectorAll(".gate")].map((gate) => {
      const { left, width } = gate.getBoundingClientRect();
      return Math.abs(left + width / 2 - e.clientX);
    });
    if (far.length) onPick(far.indexOf(Math.min(...far)));
  };

  return (
    <div
      ref={root}
      className={cn("intro", leaving && (diving ? "intro-diving" : "intro-leaving"))}
      onPointerDown={(e) => (slid.current = { x: e.clientX, on: false })}
      onPointerMove={slide}
    >
      <h1 className="sr-only">{`${intro.hello} ${intro.name}, ${intro.lines.join(" ")}`}</h1>

      <canvas data-part="stage" aria-hidden="true" className="absolute inset-0 size-full opacity-0" />

      <div aria-hidden="true">
        <p data-part="hello" className="intro-at text-[26px] font-medium">
          <Letters text={intro.hello} />
        </p>
        <p data-part="name" className="intro-at text-[22px] font-medium">
          <Letters text={intro.name} />
        </p>
        <div data-part="body" className="intro-body">
          <div data-part="frame" className="absolute inset-0 bg-[#141416]">
            <div
              data-part="strip"
              className="absolute inset-y-0 left-1/2 bg-cover"
              style={{ width: FRAME.w * intro.shots, marginLeft: -FRAME.w / 2, backgroundImage: `url(${intro.strip})` }}
            />
            <b className="top-2 left-2 border-t border-l" />
            <b className="bottom-2 left-2 border-b border-l" />
            <b className="right-2 bottom-2 border-r border-b" />
          </div>
          <div data-part="rec" className="absolute inset-0 bg-[#ff2d2d]" />
        </div>
      </div>

      {!flat && (
        <nav aria-label="Tunnels" style={{ visibility: done ? "visible" : "hidden" }}>
          {tunnels.map((tunnel, i) => (
            <button
              key={tunnel.id}
              type="button"
              data-part="gate"
              className="gate"
              aria-label={[tunnel.name, ...tunnel.with].join(", ")}
              aria-current={i === picked ? "true" : undefined}
              onPointerEnter={(e) => e.pointerType === "mouse" && !leaving && onPick(i)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && !leaving && onPick(i)}
              onClick={(e) => !slid.current.on && choose(i, e.currentTarget)}
            >
              <span>{tunnel.name}</span>
            </button>
          ))}
        </nav>
      )}

      <div data-part="foot" className="intro-foot">
        <p data-part="word" className="intro-with opacity-0">
          <span key={picked}>{tunnels[picked].with.join("  ·  ")}</span>
        </p>
        <p data-part="word" className="intro-line opacity-0">
          {intro.lines.join(" ")}
        </p>
        {/* said one way to a mouse and another to a finger */}
        <p data-part="word" className={cn("intro-hint opacity-0", flat && "hidden")}>
          {(["mouse", "finger"] as const).map((by) => (
            <span key={by} className={by}>
              {intro.hint[by]}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
