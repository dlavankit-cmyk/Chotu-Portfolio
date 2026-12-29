import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { intro } from "@/content/intro";
import { buildCamera } from "./camera-model";
import { ButtonLabel } from "./ButtonLabel";
import type { DoorRect } from "./Doorway";

type Props = {
  /** True once the button was pressed: the button is a doorway by then, the rest fades. */
  leaving: boolean;
  onEnter: (rect: DoorRect) => void;
};

// One shape carries the whole opening. A record light bounces up while the greeting rises, lands and
// bursts into a frame running his photos, then flips over: its other side is a camera.
const HIT = 0.85; // the light lands and becomes the frame
const SHUT = 2.55; // the frame starts to turn
const LENS = 2.67; // edge-on: from here it is the camera
const WORDS = 3.35; // the lines and the button follow
const END = 4.25;

const DOT = 22;
const FRAME = { w: 168, h: 112, y: -20 };
const CAMERA = { w: 300, h: 260, y: -113 };
/** The angle it comes to rest at, three-quarters on. */
const REST = { turn: -0.5, tilt: 0.2 };
const LEAP = 130;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (x: number) => 1 - (1 - x) ** 3;
const outHard = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => x * x * (3 - 2 * x);
/** Leaves at 1, swings past 0 and settles on it. */
const wobble = (x: number, speed = 13, damp = 6) => (x < 0 ? 0 : Math.exp(-damp * x) * Math.cos(speed * x));

function Letters({ text }: { text: string }) {
  return [...text].map((c, i) => (
    <span key={i} className="inline-block whitespace-pre opacity-0">
      {c}
    </span>
  ));
}

export function Intro({ leaving, onEnter }: Props) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const el = root.current!;
    const get = <T extends Element = HTMLElement>(part: string) => el.querySelector<T & ElementCSSInlineStyle>(`[data-part="${part}"]`)!;
    const body = get("body");
    const rec = get("rec");
    const frame = get("frame");
    const strip = get("strip");
    const stage = get<HTMLCanvasElement>("camera");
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

    let camera: ReturnType<typeof buildCamera> | null = null;
    try {
      camera = buildCamera(stage, intro.plate, intro.lens);
      camera.resize(CAMERA.w, CAMERA.h);
    } catch {
      // no WebGL here: the words carry the opening on their own
    }
    const look = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0 };
    let blink = END + 1.5;

    const draw = (t: number, dt: number) => {
      // the shape: light, then frame
      let w: number, h: number, r: number, y: number;
      let turn = 0;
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
        // swings edge-on while it moves up to where the camera will stand
        const k = seg(t, SHUT, LENS) ** 1.6;
        w = FRAME.w;
        h = FRAME.h;
        r = 12;
        y = mix(FRAME.y, CAMERA.y, k * 0.6);
        turn = k * 90;
      }
      body.style.width = `${w}px`;
      body.style.height = `${h}px`;
      body.style.borderRadius = `${r}px`;
      body.style.transform = `translate(-50%, -50%) translateY(${y}px) perspective(700px) rotateY(${turn}deg)`;
      body.style.visibility = t < LENS ? "visible" : "hidden";

      // the red shrinks back to a record light in the corner
      const shrink = outHard(seg(t, HIT + 0.02, HIT + 0.5));
      const cx = mix(w / 2, w - 14, shrink);
      const cy = mix(h / 2, 14, shrink);
      rec.style.clipPath = t < HIT ? "none" : `circle(${mix(110, 4, shrink)}px at ${cx}px ${cy}px)`;

      // shots cut past, each one sliding in
      const beat = (t - HIT - 0.3) / 0.25;
      const step = Math.min(intro.shots - 1, Math.max(0, Math.floor(beat)));
      const at = Math.min(intro.shots - 1, step + (beat > 0 ? outHard(clamp(beat - step)) : 0));
      strip.style.transform = `translateX(${-FRAME.w * at}px)`;
      // words
      rise(hello, t, 0.05, 0.075);
      const knocked = seg(t, HIT - 0.03, HIT + 0.05);
      hello.style.opacity = String(1 - knocked);
      hello.style.transform = `translate(-50%, -50%) translateY(${knocked * 14}px)`;
      rise(name, t, HIT + 0.04, 0.034);
      name.style.opacity = String(1 - seg(t, LENS - 0.06, LENS + 0.02));
      name.style.letterSpacing = `${0.12 * (1 - inOut(seg(t, SHUT - 0.1, LENS)))}em`;
      name.style.transform = `translate(-50%, -50%) translateY(${62 + 14 * wobble(t - HIT, 11, 7)}px)`;
      words.forEach((c, i) => (c.style.opacity = String(inOut(seg(t, WORDS + i * 0.12, WORDS + i * 0.12 + 0.45)))));

      stage.style.visibility = t < LENS ? "hidden" : "visible";
      if (t < LENS || !camera) return;
      // carries the turn on into the camera, which swings past its mark and settles, zooms, focuses,
      // then follows the pointer and works its shutter now and then
      const s = t - LENS;
      const goal = s < 0.9 ? { x: 0, y: 0 } : pointer;
      const ease = 1 - Math.exp(-dt * 5);
      look.x += (goal.x - look.x) * ease;
      look.y += (goal.y - look.y) * ease;
      if (t > blink + 0.3) blink = t + 2.5 + Math.random() * 3.5;
      const lid = t < blink ? 1 : Math.abs(1 - 2 * seg(t, blink, blink + 0.3));
      const spin = wobble(s, 6.2, 4.2);
      const lift = wobble(s, 7, 6);
      const fit = clamp((window.innerHeight / 2 - 12) / 190);
      const drift = Math.min(1, s / 1.5);
      stage.style.transform = `translate(-50%, -50%) translateY(${CAMERA.y * mix(0.9, 1, fit) + (FRAME.y - CAMERA.y) * 0.4 * lift}px) scale(${fit * (1 - 0.18 * lift)})`;
      camera.draw({
        turn: REST.turn + (-Math.PI / 2 - REST.turn) * spin + look.x * 0.42 + Math.sin(t * 0.7) * 0.05 * drift,
        tilt: REST.tilt + look.y * 0.28 + Math.sin(t * 0.9) * 0.025 * drift,
        roll: 0.1 * lift + look.x * -0.04,
        zoom: 1 - wobble(s - 0.35, 5, 5) * (s < 0.35 ? 0 : 1) - (s < 0.35 ? 1 : 0),
        hole: (0.35 + 0.5 * out(seg(s, 0.4, 0.9))) * mix(0.15, 1, lid),
        focus: -1.6 * (1 - inOut(seg(s, 0.3, 1.2))) + look.x * 0.5,
        lamp: 2 + Math.sin(t * 3) * 1.2,
      });
    };

    let raf = 0;
    let last = 0;
    let t = 0;
    let over = false;
    let gone = false;
    const finish = () => (t = Math.max(t, END));
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      t += dt;
      draw(t, dt);
      if (!over && t >= WORDS + 0.3) {
        over = true;
        setDone(true);
      }
      raf = requestAnimationFrame(tick);
    };
    const onMove = (e: PointerEvent) => {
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

  return (
    <div ref={root} className={leaving ? "intro intro-leaving" : "intro"}>
      <h1 className="sr-only">{`${intro.hello} ${intro.name}, ${intro.lines.join(", ")}`}</h1>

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
        <canvas data-part="camera" className="intro-at invisible" style={{ width: CAMERA.w, height: CAMERA.h }} />
        <div className="intro-at intro-lines">
          {intro.lines.map((line) => (
            <p key={line} data-part="word" className="opacity-0">
              {line}
            </p>
          ))}
        </div>
      </div>

      <div data-part="word" className="intro-at intro-button opacity-0" style={{ visibility: done && !leaving ? "visible" : "hidden" }}>
        <button
          type="button"
          aria-label={intro.button}
          onClick={(e) => {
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
