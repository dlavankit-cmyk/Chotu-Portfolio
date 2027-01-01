import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { GalleryCorridor, type Carry, type CorridorItem } from "@/components/ui/gallery-corridor";
import { Doorway, type DoorRect } from "@/components/intro/Doorway";
import { ExitDoor } from "@/components/intro/ExitDoor";
import { Desk, type DeskHandle } from "@/components/desk/Desk";
import { layout, mainOf } from "@/components/desk/layout";
import { landing, PUSH, type Film, type FilmKey } from "@/components/desk/stage";
import { Grain } from "@/components/Grain";
import { Picker } from "@/components/Picker";
import { EndPage } from "@/components/end/EndPage";
import { films } from "@/content/projects";
import { tunnels } from "@/content/tunnels";

// the edit mode exists only while developing: in a build this is null and its code is left out
const Editor = import.meta.env.DEV && new URLSearchParams(window.location.search).has("edit") ? lazy(() => import("@/components/desk/edit/Editor")) : null;

const BACK = "Back to the corridor";

/**
 * desk: his table, where you choose. entering: into a screen, and its film comes down onto the tunnel's wall.
 * returning: the same backwards. door: back into the tunnel from the last page, through its button.
 * leaving: the corridor folds into that button. ended: the last page.
 */
type Stage = "desk" | "entering" | "inside" | "returning" | "door" | "leaving" | "ended";
/** Who is moving: the camera at the desk, or the film in the tunnel. Kept outside React, as both change between renders. */
type Move = null | "push" | "settle" | "lift" | "pull";

const asked = () => tunnels.findIndex((it) => `#${it.id}` === window.location.hash);
const keyOf = (item: CorridorItem) => (Object.keys(films) as FilmKey[]).find((k) => films[k] === item)!;

export default function App() {
  return Editor ? (
    <Suspense>
      <Editor />
    </Suspense>
  ) : (
    <Site />
  );
}

function Site() {
  // an address with a tunnel in it goes straight there
  const [stage, setStage] = useState<Stage>(() => (asked() < 0 ? "desk" : "inside"));
  const [tunnel, setTunnel] = useState(() => Math.max(0, asked()));
  const [goal, setGoal] = useState<number | null>(null);
  // the corridor is built a little ahead of time, and stands still and unseen until it is needed
  const [built, setBuilt] = useState(stage === "inside");
  const [awake, setAwake] = useState(stage === "inside");
  const [seen, setSeen] = useState(stage === "inside");
  const [carry, setCarry] = useState<Carry | null>(null);
  const [lifting, setLifting] = useState<((index: number) => Carry["window"]) | null>(null);
  const [fading, setFading] = useState(false);
  const [watching, setWatching] = useState(false);
  const [door, setDoor] = useState<DoorRect | null>(null);
  const page = useRef<HTMLElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const desk = useRef<DeskHandle>(null);
  /** How far you got in each tunnel, to find your place again. */
  const places = useRef(tunnels.map(() => 0));
  const move = useRef<Move>(null);
  /** The screen you went in by, which is the one you come back out of. */
  const through = useRef<string | null>(null);
  const back = useRef({ film: null as Film | null, ready: false });
  /** What the browser's Back or Forward asked for while something was still moving. */
  const pending = useRef(false);
  const refocus = useRef(false);
  const flat = useRef(false);
  const timer = useRef(0);
  const reduced = useReducedMotion() ?? false;

  const inside = stage === "inside";
  const leaving = stage === "leaving";

  // hand the keyboard to the corridor once the way in has gone, and again after a change of tunnel
  useEffect(() => {
    if (inside) wrap.current?.querySelector<HTMLElement>('[data-slot="gallery-corridor"]')?.focus();
  }, [inside, goal]);

  const address = (to: string, how: "pushState" | "replaceState") => {
    try {
      window.history[how](how === "pushState" ? { desk: true } : window.history.state, "", to || window.location.pathname + window.location.search);
    } catch {
      // an embedded preview may not allow it
    }
  };

  /** Everything has come to rest; now what was asked for on the way can happen. */
  const rest = () => {
    move.current = null;
    if (!pending.current) return;
    pending.current = false;
    // the address says where; a moment for the page to have caught up
    window.setTimeout(() => onPop.current(), 50);
  };

  const indexIn = (i: number, monitor: string) => Math.max(0, tunnels[i].items.indexOf(films[layout.loops[layout.monitors[monitor].loop].film]));
  const carryOf = (i: number, monitor: string, due: number): Carry | null => {
    const now = desk.current?.carry(monitor);
    // read when it is used: by then the loop may have taken over from its still
    return now ? { index: indexIn(i, monitor), window: now.window, at: now.at, due, get source() { return desk.current?.carry(monitor)?.source ?? now.source; } } : null;
  };

  const prepare = (category: string) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (move.current || stage !== "desk" || flat.current) return;
      const i = tunnels.findIndex((it) => it.id === category);
      setBuilt(true);
      setTunnel(i);
      if (!reduced) setCarry(carryOf(i, mainOf(category), 0));
    }, 140);
  };

  const enter = (monitor: string, record = true) => {
    if (move.current || stage !== "desk") return;
    clearTimeout(timer.current);
    const { category } = layout.monitors[monitor];
    const i = tunnels.findIndex((it) => it.id === category);
    through.current = monitor;
    places.current[i] = indexIn(i, monitor);
    if (record) address(`#${category}`, "pushState");
    setTunnel(i);
    setBuilt(true);
    setStage("entering");
    const now = reduced || flat.current ? null : carryOf(i, monitor, PUSH);
    setCarry(now);
    if (!now) {
      // no flying: the desk fades off a corridor that is already there
      move.current = "push";
      setAwake(true);
      setSeen(true);
      setFading(true);
      window.setTimeout(() => {
        setFading(false);
        setStage("inside");
        rest();
      }, 220);
      return;
    }
    move.current = "push";
    desk.current!.push(monitor, () => {
      move.current = "settle";
      setAwake(true);
    });
  };

  const atDesk = () => {
    setStage("desk");
    setAwake(false);
    setSeen(false);
    setLifting(null);
    setCarry(null);
    setGoal(null);
    refocus.current = true;
    settleFocus();
    rest();
  };
  /** The keyboard goes back to the screen you came out of, as soon as the desk is there to take it. */
  const settleFocus = () => {
    if (!refocus.current || !through.current || !desk.current?.focus(layout.monitors[through.current].category)) return;
    refocus.current = false;
  };

  const lift = (monitor: string) => {
    move.current = "lift";
    back.current.film = null;
    const { clientWidth: w, clientHeight: h } = page.current!;
    setLifting(() => (index: number) => landing(monitor, keyOf(tunnels[tunnel].items[index]), w, h));
  };

  /** Once the film fills the window here and the desk stands ready behind it, the desk takes over. */
  const handBack = () => {
    const { film, ready } = back.current;
    if (!film || !ready || move.current !== "lift") return;
    move.current = "pull";
    desk.current!.show(film);
    // a couple of frames for the desk to have drawn the same picture
    window.setTimeout(() => {
      setSeen(false);
      setAwake(false);
      desk.current!.pull(atDesk);
    }, 50);
  };

  const goHome = () => {
    if (move.current === "push" && !fading) {
      move.current = "pull";
      return desk.current!.pull(atDesk);
    }
    if (move.current === "settle") {
      back.current.ready = true;
      return lift(through.current!);
    }
    if (move.current) return void (pending.current = true);
    if (stage === "desk") return;
    const { id } = tunnels[tunnel];
    if (!through.current || layout.monitors[through.current].category !== id) through.current = mainOf(id);
    if (stage === "inside" && goal === null && !reduced && !flat.current) {
      back.current = { film: null, ready: false };
      setStage("returning");
      return lift(through.current);
    }
    // from the last page, or where nothing may fly, the desk simply fades in
    setBuilt(false);
    atDesk();
  };

  const onPop = useRef(() => {});
  onPop.current = () => {
    const i = asked();
    if (i < 0) return goHome();
    if (move.current) return void (pending.current = true);
    if (stage === "desk") enter(mainOf(tunnels[i].id), false);
    else if (inside && goal === null && i !== tunnel) setGoal(i);
  };
  useEffect(() => {
    const go = () => onPop.current();
    window.addEventListener("popstate", go);
    return () => window.removeEventListener("popstate", go);
  }, []);

  const pick = (i: number) => {
    if (inside && goal === null && i !== tunnel) {
      address(`#${tunnels[i].id}`, "replaceState");
      return setGoal(i);
    }
    if (stage === "ended") {
      address(`#${tunnels[i].id}`, "replaceState");
      setTunnel(i);
      goBack();
    }
  };

  // the last page's button opens up again, into whichever tunnel was asked for
  const goBack = () => {
    const r = backButton.current?.getBoundingClientRect();
    if (!r) return;
    setDoor({ left: r.left, top: r.top, width: r.width, height: r.height });
    setSeen(true);
    setAwake(true);
    setBuilt(true);
    setStage("door");
  };

  const corridor = (
    <div ref={wrap} inert={!inside} className={inside || leaving ? "tunnel absolute inset-0" : "tunnel tunnel-arriving absolute inset-0"} style={{ opacity: seen ? 1 : 0 }}>
      <GalleryCorridor
        items={tunnels[tunnel].items}
        palette={tunnels[tunnel].palette}
        start={places.current[tunnel]}
        onIndex={(i) => (places.current[tunnel] = i)}
        hold={!awake}
        switching={goal !== null}
        carry={carry}
        onCarried={() => setSeen(true)}
        onSettled={() => {
          setStage("inside");
          setCarry(null);
          rest();
        }}
        lifting={lifting}
        onLifted={(index, source) => {
          back.current.film = { key: keyOf(tunnels[tunnel].items[index]), source };
          handBack();
        }}
        onOpenChange={setWatching}
        onExit={() => {
          if (goal !== null) {
            setTunnel(goal);
            return setGoal(null);
          }
          places.current[tunnel] = 0;
          setStage(reduced ? "ended" : "leaving");
        }}
        className="h-full w-full"
      />
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <main ref={page} className="relative h-dvh w-full overflow-hidden">
        {(stage === "desk" || stage === "entering" || stage === "returning") && (
          <div className={fading ? "desk-over desk-over-out" : "absolute inset-0"}>
            <Desk
              ref={desk}
              from={stage === "returning" ? through.current! : undefined}
              calm={reduced}
              busy={stage !== "desk"}
              onWake={prepare}
              onEnter={enter}
              onReady={(without) => {
                flat.current = without;
                back.current.ready = true;
                handBack();
                // the links take focus once they are shown, which is a moment from now
                window.setTimeout(settleFocus, 30);
                // a finger says what it wants only when it lands, so there nothing is built ahead
                if (stage === "desk" && window.matchMedia("(hover: hover)").matches) timer.current = window.setTimeout(() => setBuilt(true), 1500);
              }}
            />
          </div>
        )}
        {(leaving || stage === "ended") && <EndPage buttonRef={backButton} buttonHidden={leaving} label={BACK} onBack={goBack} />}
        {/* one wrapper for every stage, so the corridor is never remounted on the way in or out */}
        {(built || stage !== "desk") && stage !== "ended" && (
          <div className={seen ? "" : "pointer-events-none"}>
            <ExitDoor active={leaving} target={backButton} label={BACK} onDone={() => setStage("ended")}>
              {corridor}
            </ExitDoor>
          </div>
        )}
        {stage === "door" && door && <Doorway door={door} label={BACK} onArrive={() => setStage("inside")} />}
        {((inside && !watching) || stage === "ended") && (
          <button
            type="button"
            className="back-button"
            aria-label="Back to the desk"
            onClick={() => {
              if (window.history.state?.desk) return window.history.back();
              address("", "replaceState");
              goHome();
            }}
          >
            Back
          </button>
        )}
        <Picker
          tunnels={tunnels}
          current={goal ?? tunnel}
          place={(inside && !watching) || stage === "door" || stage === "ended" ? "foot" : "away"}
          onPick={pick}
          under={() => (inside ? wrap.current?.querySelector("canvas") : null)}
        />
        <Grain away={!seen && stage !== "ended"} />
      </main>
    </MotionConfig>
  );
}
