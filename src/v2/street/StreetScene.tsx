import { useEffect, useRef, useState } from "react";
import { groups } from "../reel";
import { createStreet, loadLetters, type Street } from "./street";

/** The street at night: three buildings, and on each of them every film of its category. */
export function StreetScene() {
  const root = useRef<HTMLDivElement>(null);
  const street = useRef<Street | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let left = false;
    loadLetters()
      .then((letters) => {
        if (left) return;
        street.current = createStreet(root.current!, letters);
        if (import.meta.env.DEV) Object.assign(window, { __street: street.current });
      })
      .catch((e) => {
        console.error(e);
        if (!left) setFailed(true);
      });
    return () => {
      left = true;
      street.current?.dispose();
      street.current = null;
    };
  }, []);

  return (
    <main className="v2-street">
      <div ref={root} className="v2-street-picture" />
      <div className="v2-street-view" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <nav aria-label="Films">
        {groups.map(({ id, name, slugs }, i) => (
          <button
            key={id}
            type="button"
            onFocus={() => street.current?.focus(i)}
            onClick={() => street.current?.focus(i)}
            onBlur={() => street.current?.focus(-1)}
          >
            {name}, {slugs.length} films
          </button>
        ))}
      </nav>
      {failed && <p className="v2-street-none">This street needs WebGL, which is switched off in this browser.</p>}
    </main>
  );
}
