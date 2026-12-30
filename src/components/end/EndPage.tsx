import { type CSSProperties, type RefObject, useRef, useState } from "react";
import type { DoorRect } from "@/components/intro/Doorway";
import { contact } from "@/content/contact";

/** Where the corridor lets you out: he is in the glass of a lens, the ways to reach him ride on its ring. */
type Props = {
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** True while the corridor is still closing into the button. */
  buttonHidden: boolean;
  onBack: (from: DoorRect) => void;
};

/** Degrees between two icons on the ring. */
const APART = 34;

export function EndPage({ buttonRef, buttonHidden, onBack }: Props) {
  const lens = useRef<HTMLDivElement>(null);
  const [named, setNamed] = useState("");

  return (
    <section
      className="absolute inset-0 overflow-x-hidden overflow-y-auto bg-background"
      onPointerMove={(e) => {
        // the photo sits deep in the glass, so it slides a little against the ring
        const style = lens.current!.style;
        style.setProperty("--x", String(e.clientX / window.innerWidth - 0.5));
        style.setProperty("--y", String(e.clientY / window.innerHeight - 0.5));
      }}
    >
      <div className="end-page">
        <div ref={lens} className={buttonHidden ? "lens lens-soft" : "lens"}>
          <div className="lens-glass">
            <img src={contact.photo} alt={contact.photoAlt} />
            <p aria-hidden="true" className={named ? "opacity-100" : "opacity-0"}>
              {named}
            </p>
          </div>
          <div className="lens-ring">
            <svg viewBox="-50 -50 100 100" aria-hidden="true">
              <defs>
                <linearGradient id="barrel" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#2c2c30" />
                  <stop offset="0.4" stopColor="#101012" />
                  <stop offset="1" stopColor="#1d1d20" />
                </linearGradient>
              </defs>
              <circle r="42.6" fill="none" stroke="url(#barrel)" strokeWidth="13.4" />
              <circle r="48.5" fill="none" stroke="#3c3c42" strokeWidth="1.6" pathLength="720" strokeDasharray="2.4 1.6" />
              <circle r="36" fill="none" stroke="#000" strokeWidth="1.2" />
              <circle r="35.3" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="0.2" />
              {Array.from({ length: 41 }, (_, i) => (
                <path
                  key={i}
                  d={`M0 -38.4V${i % 5 ? -39.8 : -41.6}`}
                  transform={`rotate(${(i - 20) * 5})`}
                  stroke={i === 20 ? "#ff2d2d" : "#fff"}
                  strokeOpacity={i === 20 ? 1 : 0.5}
                  strokeWidth={i === 20 ? 0.7 : 0.25}
                />
              ))}
            </svg>
            <ul>
              {contact.links.map(({ label, href, icon }, i) => (
                <li key={label} style={{ "--at": `${180 + (1 - i) * APART}deg` } as CSSProperties}>
                  <a
                    {...(href ? { href, target: "_blank", rel: "noreferrer" } : {})}
                    aria-label={label}
                    onPointerEnter={() => setNamed(label)}
                    onPointerLeave={() => setNamed("")}
                    onFocus={() => setNamed(label)}
                    onBlur={() => setNamed("")}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d={icon} />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="end-words">
          <h1>{contact.heading}</h1>
          <p>{contact.name}</p>
          <button
            ref={buttonRef}
            type="button"
            onClick={(e) => {
              const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
              onBack({ left, top, width, height });
            }}
            className={buttonHidden ? "door-button invisible" : "door-button"}
          >
            Back to the corridor
          </button>
        </div>
      </div>
    </section>
  );
}
