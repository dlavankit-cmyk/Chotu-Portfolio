import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { intro } from "@/content/intro";
import { ButtonLabel } from "./ButtonLabel";
import type { DoorRect } from "./Doorway";

type Props = {
  /** True once the button was pressed: the button is a doorway by then, the rest fades. */
  leaving: boolean;
  onEnter: (rect: DoorRect) => void;
};

// One shape carries the whole opening. A record light bounces up while the greeting rises, lands and
// bursts into a frame running his shots, then snaps shut into a lens that looks around.
const HIT = 0.85; // the light lands and becomes the frame
const SHUT = 2.3; // the frame starts to close
const LENS = 2.42; // it is a lens
const WORDS = 3.1; // the lines and the button follow
const END = 4;

const DOT = 22;
const FRAME = { w: 176, h: 84, y: -20 };
const BALL = { d: 84, y: -84 };
const LEAP = 130;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (x: number) => 1 - (1 - x) ** 3;
const outHard = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => x * x * (3 - 2 * x);
/** Leaves at 1, swings past 0 and settles on it. */
const wobble = (x: number, speed = 13, damp = 6) => (x < 0 ? 0 : Math.exp(-damp * x) * Math.cos(speed * x));

const BLADES = 7;
const IRIS = 31;
/** The iris at a given opening: the ring of blades round the hole, and the seams between them. */
function irisPaths(hole: number) {
  const turn = 0.9 - hole / 40;
  const at = Array.from({ length: BLADES }, (_, i) => {
    const a = turn + (i / BLADES) * Math.PI * 2;
    return [Math.cos(a) * hole, Math.sin(a) * hole];
  });
  const ring = `M${IRIS} 0A${IRIS} ${IRIS} 0 1 1 ${-IRIS} 0A${IRIS} ${IRIS} 0 1 1 ${IRIS} 0Z`;
  const seams = at.map(([x, y], i) => {
    // each blade's edge runs on past the corner until it meets the rim
    const [px, py] = at[(i + BLADES - 1) % BLADES];
    const len = Math.hypot(x - px, y - py) || 1;
    const [dx, dy] = [(x - px) / len, (y - py) / len];
    const b = x * dx + y * dy;
    const far = -b + Math.sqrt(b * b - (x * x + y * y) + IRIS * IRIS);
    return `M${x} ${y}L${x + dx * far} ${y + dy * far}`;
  });
  return { blades: `${ring}M${at.map((p) => p.join(" ")).join("L")}Z`, seams: seams.join("") };
}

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
    const lens = get<SVGElement>("lens");
    const coat = get<SVGElement>("coat");
    const eye = get<SVGElement>("eye");
    const glint = get<SVGElement>("glint");
    const blades = get<SVGElement>("blades");
    const seams = get<SVGElement>("seams");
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

    const look = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0 };
    let blink = END + 1.5;

    const draw = (t: number, dt: number) => {
      // the shape: light, frame, lens
      let w: number, h: number, r: number, y: number;
      let scale = 1;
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
        const k = inOut(seg(t, SHUT, LENS));
        w = mix(FRAME.w, BALL.d, k);
        h = mix(FRAME.h, BALL.d, k);
        r = mix(12, BALL.d / 2, k);
        y = BALL.y + (FRAME.y - BALL.y) * (t < LENS ? 1 : wobble(t - LENS, 7, 7));
        scale = 1 + 0.16 * wobble(t - LENS);
      }
      body.style.width = `${w}px`;
      body.style.height = `${h}px`;
      body.style.borderRadius = `${r}px`;
      body.style.transform = `translate(-50%, -50%) translateY(${y}px) scale(${scale})`;

      // the red shrinks back to a record light in the corner, and ends up as the lamp on the lens
      const shrink = outHard(seg(t, HIT + 0.02, HIT + 0.5));
      const isLens = seg(t, SHUT, LENS);
      const cx = mix(mix(w / 2, w - 14, shrink), w / 2, isLens);
      const cy = mix(mix(h / 2, 14, shrink), 5.5, isLens);
      rec.style.clipPath = t < HIT ? "none" : `circle(${mix(mix(110, 4, shrink), 1.8, isLens)}px at ${cx}px ${cy}px)`;

      // shots cut past, each one sliding in
      const beat = (t - HIT - 0.3) / 0.25;
      const step = Math.min(intro.shots - 1, Math.max(0, Math.floor(beat)));
      const at = Math.min(intro.shots - 1, step + (beat > 0 ? outHard(clamp(beat - step)) : 0));
      strip.style.transform = `translateX(${-FRAME.w * at}px)`;
      const glass = seg(t, LENS - 0.07, LENS + 0.05);
      frame.style.opacity = String(1 - glass);
      lens.style.opacity = String(glass);

      // words
      rise(hello, t, 0.05, 0.075);
      const knocked = seg(t, HIT - 0.03, HIT + 0.05);
      hello.style.opacity = String(1 - knocked);
      hello.style.transform = `translate(-50%, -50%) translateY(${knocked * 14}px)`;
      rise(name, t, HIT + 0.04, 0.045);
      name.style.opacity = String(1 - seg(t, LENS - 0.06, LENS + 0.02));
      name.style.letterSpacing = `${0.12 * (1 - inOut(seg(t, SHUT - 0.1, LENS)))}em`;
      name.style.transform = `translate(-50%, -50%) translateY(${48 + 14 * wobble(t - HIT, 11, 7)}px)`;
      words.forEach((c, i) => (c.style.opacity = String(inOut(seg(t, WORDS + i * 0.12, WORDS + i * 0.12 + 0.45)))));

      if (t < LENS - 0.1) return;
      // the lens wakes up, glances about, then keeps an eye on the pointer and blinks now and then
      const s = t - LENS;
      const goal = s < 0.18 ? { x: -1, y: 0.5 } : s < 0.5 ? { x: 0.9, y: -0.6 } : s < 0.95 ? { x: 0.2, y: 0.9 } : pointer;
      const ease = 1 - Math.exp(-dt * (s < 1 ? 12 : 7));
      look.x += (goal.x - look.x) * ease;
      look.y += (goal.y - look.y) * ease;
      if (t > blink + 0.3) blink = t + 2.5 + Math.random() * 3.5;
      const lid = t < blink ? 1 : Math.abs(1 - 2 * seg(t, blink, blink + 0.3));
      const hole = Math.max(1.2, (3 + 14 * (1 - wobble(s - 0.12, 9, 5)) * seg(s, 0.1, 0.3)) * lid);
      const iris = irisPaths(hole);
      blades.setAttribute("d", iris.blades);
      seams.setAttribute("d", iris.seams);
      coat.setAttribute("transform", `rotate(${-170 * (1 - out(seg(s, 0, 1))) + Math.sin(t * 0.5) * 10})`);
      eye.setAttribute("transform", `translate(${look.x * 7} ${look.y * 7})`);
      glint.setAttribute("transform", `translate(${look.x * -3} ${look.y * -3})`);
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
      draw(END, 1);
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
          <svg data-part="lens" viewBox="-50 -50 100 100" className="absolute inset-0 h-full w-full opacity-0">
            <defs>
              <linearGradient id="barrel" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#55565e" />
                <stop offset="0.45" stopColor="#1b1b1f" />
                <stop offset="1" stopColor="#34343b" />
              </linearGradient>
              <radialGradient id="deep">
                <stop offset="0" stopColor="#0a0a1c" />
                <stop offset="1" stopColor="#2a2f9e" />
              </radialGradient>
              <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="7" />
              </filter>
              <clipPath id="glass">
                <circle r="38" />
              </clipPath>
            </defs>
            <circle r="50" fill="url(#barrel)" />
            <circle r="40.5" fill="#08080a" />
            <g clipPath="url(#glass)">
              <circle r="38" fill="url(#deep)" />
              <g data-part="coat" filter="url(#soft)">
                <circle cx="-20" cy="-20" r="19" fill="#7a4bff" />
                <circle cx="24" cy="-12" r="17" fill="#2f8bff" />
                <circle cx="8" cy="26" r="17" fill="#ff8a3c" />
              </g>
              <g data-part="eye">
                <circle r={IRIS} fill="#050508" />
                <path data-part="blades" fillRule="evenodd" fill="#0c0c14" fillOpacity="0.62" />
                <path data-part="seams" fill="none" stroke="#cfd4ff" strokeOpacity="0.5" strokeWidth="0.9" />
              </g>
              <g data-part="glint" fill="#ffffff">
                <ellipse cx="-14" cy="-17" rx="8" ry="5.5" transform="rotate(-40 -14 -17)" opacity="0.92" />
                <circle cx="15" cy="17" r="2.6" opacity="0.6" />
              </g>
            </g>
          </svg>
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
