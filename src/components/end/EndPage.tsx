import { type RefObject, useState } from "react";
import { ButtonLabel } from "@/components/intro/ButtonLabel";
import type { DoorRect } from "@/components/intro/Doorway";
import { contact } from "@/content/contact";

/** Where the corridor lets you out. It ends as it began: his photo in the frame, a line, the button. */
type Props = {
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** True while the corridor is still closing into the button. */
  buttonHidden: boolean;
  /** What the button says. */
  label: string;
  onBack: (from: DoorRect) => void;
};

export function EndPage({ buttonRef, buttonHidden, label, onBack }: Props) {
  const [over, setOver] = useState<(typeof contact.links)[number] | null>(null);
  // each icon cuts to a shot of its own
  const shot = over?.shot ?? contact.rest;

  return (
    <section className="absolute inset-0 overflow-y-auto bg-background">
      {/* the button lands on an empty page, and only then does the rest come in */}
      <div className={buttonHidden ? "end-page end-waiting" : "end-page"}>
        <div className="end-frame" role="img" aria-label={contact.photoAlt}>
          <div
            style={{
              width: `${contact.shots * 100}%`,
              backgroundImage: `url(${contact.strip})`,
              transform: `translateX(${(-100 * shot) / contact.shots}%)`,
            }}
          />
          <b className="top-3 left-3 border-t border-l" />
          <b className="bottom-3 left-3 border-b border-l" />
          <b className="right-3 bottom-3 border-r border-b" />
          <i />
        </div>
        <h1>{contact.heading}</h1>
        <p>{over?.label ?? contact.name}</p>
        <ul>
          {contact.links.map((link) => (
            <li key={link.label}>
              <a
                {...(link.href ? { href: link.href, target: "_blank", rel: "noreferrer" } : {})}
                aria-label={link.label}
                onPointerEnter={() => setOver(link)}
                onPointerLeave={() => setOver(null)}
                onFocus={() => setOver(link)}
                onBlur={() => setOver(null)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={link.icon} />
                </svg>
              </a>
            </li>
          ))}
        </ul>
        <button
          ref={buttonRef}
          type="button"
          aria-label={label}
          onClick={(e) => {
            const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
            onBack({ left, top, width, height });
          }}
          className={buttonHidden ? "door-button invisible" : "door-button"}
        >
          <ButtonLabel text={label} />
        </button>
      </div>
    </section>
  );
}
