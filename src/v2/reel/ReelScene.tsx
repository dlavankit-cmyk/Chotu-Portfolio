import { useEffect, useRef, useState } from "react";
import { REEL } from "../config";
import { groups, reel } from "../reel";
import { listen } from "./gesture";
import { Player } from "./Player";
import { createReel, type Reel } from "./stage";

const [GONE, BACK] = REEL.words;
type Box = { width: number; height: number };

/** The turning reel, the words beside the film in front, and the way to every other film. */
export function ReelScene({ from = 0 }: { from?: number }) {
  const root = useRef<HTMLElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const stage = useRef<Reel | null>(null);
  /** the film the reel stands at or turns to, and the one the words are about */
  const [film, setFilm] = useState(from);
  const [told, setTold] = useState(from);
  const [box, setBox] = useState<Box | null>(null);
  const [arrived, setArrived] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    // the words leave early in a turn and the next ones come late, and a turn asked for halfway goes on from where they are
    let seen = 1;
    let held = 1;
    const created = createReel(holder.current!, {
      from,
      onTurn: (to) => {
        held = seen;
        setFilm(to);
      },
      onTurning: (t, to) => {
        seen = t < GONE ? held * (1 - t / GONE) : t > BACK ? (t - BACK) / (1 - BACK) : 0;
        words.current!.style.opacity = `${seen}`;
        stage.current?.words(seen);
        if (t >= GONE) setTold(to);
      },
      onOpened: (open) => {
        setArrived(open);
        if (open) return;
        setBox(null);
        setClosing(false);
      },
    });
    stage.current = created;
    const stop = listen(root.current!, created.step);
    if (import.meta.env.DEV) Object.assign(window, { __reel: created });
    return () => {
      stop();
      created.dispose();
      stage.current = null;
    };
  }, [from]);

  const open = () => {
    const size = stage.current!.open();
    if (!size) return;
    opener.current = document.activeElement as HTMLElement | null;
    setBox(size);
  };
  // the keyboard goes back to where it was, once there is a page to go back to
  useEffect(() => {
    if (!box) opener.current?.focus({ preventScroll: true });
  }, [!box]);
  useEffect(() => {
    if (!box) return;
    const fit = () => setBox(stage.current!.boxFor(reel[film].ratio!));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [!box, film]);

  const { title, description, group } = reel[told];
  const mine = groups.find(({ id }) => id === group)!;

  return (
    <main ref={root} className={box ? "v2-reel v2-reel-open" : "v2-reel"}>
      <div
        ref={holder}
        className="v2-reel-picture"
        onClick={(e) => {
          const hit = stage.current!.at(e.clientX, e.clientY);
          if (hit === film) open();
          else if (hit >= 0) stage.current!.turnTo(hit);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse" && !e.buttons) e.currentTarget.style.cursor = stage.current!.at(e.clientX, e.clientY) >= 0 ? "pointer" : "";
        }}
      />
      <div className="v2-reel-page" inert={!!box}>
        <button type="button" className="door-button v2-reel-watch" onClick={open}>
          Watch {reel[film].title}
        </button>
        <div ref={words} className="v2-reel-words" aria-live="polite">
          <h1>{title}</h1>
          <p>{description}</p>
          <p className="v2-reel-count">
            {mine.name}, {mine.slugs.indexOf(reel[told].slug) + 1} of {mine.slugs.length}
          </p>
        </div>
        <nav className="v2-reel-nav" aria-label="Films">
          {groups.map(({ id, name, slugs }) => (
            <div key={id} data-current={reel[film].group === id || undefined}>
              <button type="button" aria-current={reel[film].group === id || undefined} onClick={() => stage.current!.turnTo(reel.findIndex((f) => f.group === id))}>
                <i />
                {name}
              </button>
              <ul>
                {slugs.map((slug) => {
                  const i = reel.findIndex((f) => f.slug === slug);
                  return (
                    <li key={slug}>
                      <button type="button" aria-label={reel[i].title} aria-current={i === film || undefined} onClick={() => stage.current!.turnTo(i)}>
                        <img src={reel[i].poster} alt="" draggable={false} style={{ aspectRatio: reel[i].ratio }} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      {box && (
        <Player
          film={reel[film]}
          box={box}
          arrived={arrived && !closing}
          onShown={() => stage.current?.hush(true)}
          onClose={() => {
            if (closing) return;
            setClosing(true);
            stage.current!.hush(false);
            // the real film fades off its loop first, then the loop goes back into the ring
            window.setTimeout(() => stage.current?.close(), arrived ? 220 : 0);
          }}
        />
      )}
    </main>
  );
}
