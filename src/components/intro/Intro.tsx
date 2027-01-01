import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { intro } from "@/content/intro";
import { loadCamera } from "./camera-model";
import { ButtonLabel } from "./ButtonLabel";
import type { Tunnel } from "@/content/tunnels";
import type { DoorRect } from "./Doorway";

type Props = {
  /** True once the button was pressed: the button is a doorway by then, the rest fades. */
  leaving: boolean;
  tunnels: Tunnel[];
  picked: number;
  /** A swipe across the camera moves the choice along. */
  onSwipe: (step: number) => void;
  /** The camera is at rest and the choice is open. */
  onReady: () => void;
  /** With a rect, the button is to open as a doorway; with none, the way in is through the lens. */
  onEnter: (rect: DoorRect | null) => void;
  /** The opening in the glass as it grows: its middle, its radius, and how far the corridor has come up in it. */
  onDive: (x: number, y: number, r: number, shown: number) => void;
  onThrough: () => void;
};

// One shape carries the whole opening. A record light bounces up while the greeting rises, lands and
// bursts into a frame running his photos. The frame rounds off into the glass of a lens with the last
// photo still in it, and the view pulls back to show the camera that glass belongs to.
const HIT = 0.85; // the light lands and becomes the frame
const SHUT = 2.5; // the frame starts to round off
const LENS = 2.95; // it is the front glass of the camera
const WORDS = LENS + 0.55; // the lines and the button follow
const END = LENS + 1.5;
/** Through the lens: the camera turns to face you, then you go in. */
const FACE = 0.8;
const DIVE = 1.25;
/** Everything sits this much above the middle, to leave room for the choice. */
const LIFT = 44;

const DOT = 22;
const FRAME = { w: 168, h: 112, y: -20 };
const CAMERA = { w: 520, h: 340, y: -104 };
/** The angle it comes to rest at, three-quarters on. */
const REST = { turn: -0.3, tilt: 0.14 };
const LEAP = 130;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (x: number) => 1 - (1 - x) ** 3;
const outHard = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => x * x * (3 - 2 * x);
/** Quick away, long to come to rest. */
const settle = (x: number) => 1 - (1 - x) ** 4 * (1 + 4 * x * 0.5);
/** Leaves at 1, swings past 0 and settles on it. */
const wobble = (x: number, speed = 13, damp = 6) => (x < 0 ? 0 : Math.exp(-damp * x) * Math.cos(speed * x));

function Letters({ text }: { text: string }) {
  return [...text].map((c, i) => (
    <span key={i} className="inline-block whitespace-pre opacity-0">
      {c}
    </span>
  ));
}

export function Intro({ leaving, tunnels, picked, onSwipe, onReady, onEnter, onDive, onThrough }: Props) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);
  const [diving, setDiving] = useState(false);
  const live = useRef({ picked, onReady, onDive, onThrough });
  live.current = { picked, onReady, onDive, onThrough };
  const enter = useRef<() => boolean>(() => false);
  const show = useRef<((i: number) => void) | null>(null);
  useEffect(() => show.current?.(picked), [picked]);

  useEffect(() => {
    const el = root.current!;
    const get = <T extends Element = HTMLElement>(part: string) => el.querySelector<T & ElementCSSInlineStyle>(`[data-part="${part}"]`)!;
    const body = get("body");
    const rec = get("rec");
    const frame = get("frame");
    const strip = get("strip");
    const stage = get<HTMLCanvasElement>("camera");
    const corners = [...frame.querySelectorAll("b")];
    const hello = get("hello");
    const name = get("name");
    const words = [...el.querySelectorAll<HTMLElement>('[data-part="word"]')];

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
    let lean = 0;
    let camera: Awaited<ReturnType<typeof loadCamera>> | null = null;
    const look = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0 };

    const draw = (t: number, dt: number) => {
      // the shape: light, then frame
      let w: number, h: number, r: number, y: number;
      if (t < HIT) {
        const u = (t / HIT) * 2 - 1; // hangs at the top, quick at both ends
        const rush = u * u * out(seg(t, 0, 0.12));
        const d = DOT * out(seg(t, 0, 0.14));
        y = -LEAP * (1 - Math.abs(u) ** 3);
        w = d * (1 - 0.18 * rush);
        h = d * (1 + 0.4 * rush);
        r = d;
      } else if (t < SHUT) {
        const k = outHard(seg(t, HIT, HIT + 0.55));
        w = mix(DOT, FRAME.w, k);
        h = mix(DOT, FRAME.h, outHard(seg(t, HIT, HIT + 0.3)));
        r = 12;
        y = FRAME.y * k;
      } else {
        // the sides close in to a circle, in place
        const k = inOut(seg(t, SHUT, LENS));
        w = mix(FRAME.w, FRAME.h, k);
        h = FRAME.h;
        r = mix(12, FRAME.h / 2, k);
        y = FRAME.y;
      }
      body.style.width = `${w}px`;
      body.style.height = `${h}px`;
      body.style.borderRadius = `${r}px`;
      body.style.transform = `translate(-50%, -50%) translateY(${y}px)`;
      body.style.visibility = t < LENS || !camera ? "visible" : "hidden";

      // the red shrinks back to a record light in the corner
      const shrink = outHard(seg(t, HIT + 0.02, HIT + 0.5));
      const cx = mix(w / 2, w - 14, shrink);
      const cy = mix(h / 2, 14, shrink);
      rec.style.clipPath = t < HIT ? "none" : `circle(${mix(110, 4, shrink) * (1 - inOut(seg(t, SHUT, SHUT + 0.2)))}px at ${cx}px ${cy}px)`;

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

      stage.style.visibility = t < SHUT ? "hidden" : "visible";
      if (t < SHUT || !camera) return;
      // the camera comes up out of the dark around the photo; then the view draws back, the camera turns
      // three-quarters on while its rings turn, and from there it follows the pointer
      stage.style.opacity = String(inOut(seg(t, SHUT + 0.12, LENS)));
      const s = t - LENS;
      const goal = s < 1 ? { x: 0, y: 0 } : pointer;
      const ease = 1 - Math.exp(-dt * 4);
      look.x += (goal.x - look.x) * ease;
      look.y += (goal.y - look.y) * ease;
      const face = dive < 0 ? 0 : inOut(seg(dive, 0, FACE));
      const into = dive < 0 ? 0 : seg(dive, FACE - 0.1, FACE + DIVE);
      const back = settle(clamp(s / 1.35)) * (1 - face);
      const swing = settle(clamp((s - 0.12) / 1.5)) * (1 - face);
      // it leans a little towards the word that is chosen
      lean += ((live.current.picked - (tunnels.length - 1) / 2) * 0.13 - lean) * (1 - Math.exp(-dt * 3.5));
      const idle = seg(s, 1.2, 2.4);
      const fit = Math.min(1, (window.innerHeight / 2 - 12 - LIFT) / 190, Math.max(0.6, window.innerWidth / 620));
      // going in, the glass grows at an even pace until it is wider than the screen
      const across = Math.hypot(window.innerWidth, window.innerHeight) * 1.04;
      const grown = (across / FRAME.h) ** (into * into * (2 - into));
      const high = mix(FRAME.y, CAMERA.y * (0.13 + 0.87 * fit) - LIFT, back) * (1 - inOut(into));
      stage.style.transform = `translate(-50%, -50%) translateY(${high}px) scale(${mix(1, fit, back) * grown})`;
      if (dive >= 0) {
        const shown = inOut(seg(into, 0.1, 0.55));
        live.current.onDive(window.innerWidth / 2, window.innerHeight / 2 + high, (FRAME.h / 2) * grown * 0.98, shown);
        if (into >= 1) {
          dive = -1;
          over = true;
          gone = true;
          live.current.onThrough();
          return;
        }
      }
      camera.draw({
        near: 1 - back,
        turn: (REST.turn + lean) * swing + (look.x * 0.4 + Math.sin(t * 0.6) * 0.045 * idle) * (1 - face),
        tilt: REST.tilt * swing + (look.y * 0.26 + Math.sin(t * 0.8) * 0.02 * idle) * (1 - face),
        roll: look.x * -0.03 * (1 - face),
        photo: 1 - inOut(seg(s, 0.1, 0.95)),
        reel: inOut(seg(s, 0.7, 1.5)),
        focus: lean * 2.4 - 0.9 * (1 - inOut(seg(s, 0.2, 1.5))) + look.x * 0.35,
        aperture: 0.7 * (1 - inOut(seg(s, 0.5, 1.7))) - look.y * 0.3,
        sweep: -1 + 2 * (s < 2.2 ? seg(s, 0.3, 1.7) : ((t - LENS - 2.2) % 7) / 1.8),
      });
    };

    let raf = 0;
    let last = 0;
    let t = 0;
    let over = false;
    let gone = false;
    let waiting = true;
    loadCamera(stage, "intro/camera", intro.strip, intro.shots, tunnels.map((it) => it.items[0]), FRAME.h)
      .then((it) => {
        if (gone) return it.dispose();
        it.resize(CAMERA.w, CAMERA.h);
        // draw once out of sight, so the first real frame does not stutter
        it.draw({ near: 1, turn: 0, tilt: 0, roll: 0, photo: 1, reel: 0, focus: 0, aperture: 0, sweep: 0 });
        camera = it;
        it.show(live.current.picked);
        show.current = it.show;
        enter.current = () => {
          if (reduced) return false;
          if (dive < 0) {
            dive = 0;
            // it is about to fill the screen
            it.resize(CAMERA.w, CAMERA.h, 1.7);
          }
          return true;
        };
        if (reduced) draw(END + 2, 1);
      })
      // no WebGL here: the photo stays, round, and the words carry the opening
      .catch(() => {})
      .finally(() => (waiting = false));
    const finish = () => (t = Math.max(t, waiting ? SHUT : END));
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      t += dt;
      // the photo waits in its frame until the camera behind it is there
      if (waiting) t = Math.min(t, SHUT);
      if (dive >= 0) dive += dt;
      draw(t, dt);
      if (gone) return;
      if (!over && t >= WORDS + 0.3) {
        over = true;
        setDone(true);
        live.current.onReady();
      }
      raf = requestAnimationFrame(tick);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const box = body.getBoundingClientRect();
      const dx = e.clientX - box.left - box.width / 2;
      const dy = e.clientY - box.top - box.height / 2;
      const far = Math.hypot(dx, dy);
      const pull = Math.min(1, far / 220) / (far || 1);
      pointer.x = dx * pull;
      pointer.y = dy * pull;
    };
    window.addEventListener("pointermove", onMove);
    // no one has to sit through it twice
    window.addEventListener("pointerdown", finish);
    window.addEventListener("keydown", finish);

    if (reduced) {
      draw(END + 2, 1);
      setDone(true);
      live.current.onReady();
    } else {
      // wait for the font and the shots, but never for long
      const shots = new Image();
      shots.src = intro.strip;
      const ready = Promise.all([shots.decode().catch(() => {}), document.fonts.load('500 26px "Outfit"')]);
      Promise.race([ready, new Promise((r) => setTimeout(r, 1500))]).then(() => {
        if (!gone) raf = requestAnimationFrame(tick);
      });
    }
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      camera?.dispose();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", finish);
      window.removeEventListener("keydown", finish);
    };
  }, [reduced]);

  const swipe = useRef({ x: 0, y: 0 });

  return (
    <div
      ref={root}
      className={cn("intro", leaving && (diving ? "intro-diving" : "intro-leaving"))}
      onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        const dx = e.clientX - swipe.current.x;
        if (done && !leaving && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - swipe.current.y)) onSwipe(-Math.sign(dx));
      }}
    >
      <h1 className="sr-only">{`${intro.hello} ${intro.name}, ${intro.lines.join(" ")}`}</h1>

      <div aria-hidden="true">
        <p data-part="hello" className="intro-at text-[26px] font-medium">
          <Letters text={intro.hello} />
        </p>
        <p data-part="name" className="intro-at text-[22px] font-medium">
          <Letters text={intro.name} />
        </p>
        <canvas data-part="camera" className="intro-at invisible" style={{ width: CAMERA.w, height: CAMERA.h }} />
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
        <div className="intro-at intro-lines">
          {intro.lines.map((line) => (
            <p key={line} data-part="word" className="opacity-0">
              {line}
            </p>
          ))}
        </div>
      </div>

      <p className="intro-at intro-with" style={{ visibility: done ? "visible" : "hidden" }}>
        <span key={picked}>{tunnels[picked].with.join("  ·  ")}</span>
      </p>

      <div data-part="word" className="intro-at intro-button opacity-0" style={{ visibility: done && !leaving ? "visible" : "hidden" }}>
        <button
          type="button"
          aria-label={intro.button}
          onClick={(e) => {
            if (enter.current()) {
              setDiving(true);
              return onEnter(null);
            }
            const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
            onEnter({ left, top, width, height });
          }}
          className="door-button"
        >
          <ButtonLabel text={intro.button} />
        </button>
      </div>
    </div>
  );
}
