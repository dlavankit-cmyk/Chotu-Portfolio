import { useEffect, useRef, useState } from "react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { GalleryCorridor } from "@/components/ui/gallery-corridor";
import { Doorway, type DoorRect } from "@/components/intro/Doorway";
import { Intro } from "@/components/intro/Intro";
import { ExitDoor } from "@/components/intro/ExitDoor";
import { Grain } from "@/components/Grain";
import { Picker } from "@/components/Picker";
import { EndPage } from "@/components/end/EndPage";
import { tunnels } from "@/content/tunnels";

const BACK = "Back to the corridor";

/**
 * opening: the doorways and the choice. diving: in through the one that is lit. entering: in through a button
 * that opens as a doorway. leaving: the corridor folds into the last page's button. ended: that page.
 */
type Stage = "opening" | "diving" | "entering" | "inside" | "leaving" | "ended";

const asked = () => Math.max(0, tunnels.findIndex((it) => `#${it.id}` === window.location.hash));

export default function App() {
  const [stage, setStage] = useState<Stage>("opening");
  const [ready, setReady] = useState(false);
  // no WebGL: a row of words stands in for the doorways
  const [flat, setFlat] = useState(false);
  // the corridor stands still until there is something of it to see
  const [awake, setAwake] = useState(false);
  const [picked, setPicked] = useState(asked);
  // the tunnel that is built, and the one being rushed to, if any
  const [tunnel, setTunnel] = useState(picked);
  const [goal, setGoal] = useState<number | null>(null);
  const [watching, setWatching] = useState(false);
  const [door, setDoor] = useState<DoorRect | null>(null);
  const [label, setLabel] = useState(BACK);
  const wrap = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  /** How far you got in each tunnel, to find your place again. */
  const places = useRef(tunnels.map(() => 0));
  const reduced = useReducedMotion();

  const inside = stage === "inside";
  const leaving = stage === "leaving";

  // hand the keyboard to the corridor once the way in has gone, and again after a change of tunnel
  useEffect(() => {
    if (inside) wrap.current?.querySelector<HTMLElement>('[data-slot="gallery-corridor"]')?.focus();
  }, [inside, goal]);

  const address = (i: number) => {
    try {
      window.history.replaceState(null, "", `#${tunnels[i].id}`);
    } catch {
      // an embedded preview may not allow it
    }
  };

  const enter = (rect: DoorRect | null, i: number) => {
    setPicked(i);
    setTunnel(i);
    address(i);
    setLabel(tunnels[i].name);
    setDoor(rect);
    if (rect) setAwake(true);
    setStage(rect ? "entering" : "diving");
  };

  const pick = (i: number, word: HTMLElement) => {
    if (stage === "opening") {
      const { left, top, width, height } = word.getBoundingClientRect();
      return enter({ left, top, width, height }, i);
    }
    if (inside && goal === null && i !== tunnel) {
      address(i);
      return setGoal(i);
    }
    if (stage === "ended") {
      address(i);
      setTunnel(i);
      goBack();
    }
  };

  // the last page's button opens up again, into whichever tunnel was asked for
  const goBack = () => {
    const r = backButton.current?.getBoundingClientRect();
    if (!r) return;
    setLabel(BACK);
    setDoor({ left: r.left, top: r.top, width: r.width, height: r.height });
    setStage("entering");
  };

  const corridor = (
    <div
      ref={wrap}
      inert={!inside}
      className={inside || leaving ? "tunnel absolute inset-0" : "tunnel tunnel-arriving absolute inset-0"}
      style={{ opacity: stage === "opening" || stage === "diving" ? 0 : 1 }}
    >
      <GalleryCorridor
        items={tunnels[tunnel].items}
        palette={tunnels[tunnel].palette}
        start={places.current[tunnel]}
        onIndex={(i) => (places.current[tunnel] = i)}
        hold={!awake}
        switching={goal !== null}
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
      <main className="relative h-dvh w-full overflow-hidden">
        {(leaving || stage === "ended") && <EndPage buttonRef={backButton} buttonHidden={leaving} label={BACK} onBack={goBack} />}
        {/* one wrapper for every stage, so the corridor is never remounted on the way in or out */}
        {ready && stage !== "ended" && (
          <ExitDoor active={leaving} target={backButton} label={BACK} onDone={() => setStage("ended")}>
            {corridor}
          </ExitDoor>
        )}
        {stage === "entering" && door && <Doorway door={door} label={label} onArrive={() => setStage("inside")} />}
        {/* stays a moment after the click, so its words fade while the way in opens */}
        {(stage === "opening" || stage === "diving" || (stage === "entering" && label !== BACK)) && (
          <Intro
            leaving={stage !== "opening"}
            tunnels={tunnels}
            picked={picked}
            onPick={setPicked}
            onReady={(without) => {
              setFlat(without);
              setReady(true);
            }}
            onEnter={enter}
            onDive={(outline, shown) => {
              // the corridor is seen through the doorway until its edges are past those of the screen
              if (!wrap.current || shown <= 0) return;
              setAwake(true);
              const s = wrap.current.style;
              s.zIndex = "13";
              s.opacity = String(shown);
              s.clipPath = outline;
            }}
            onThrough={() => {
              if (wrap.current) wrap.current.style.zIndex = wrap.current.style.clipPath = "";
              setStage("inside");
            }}
          />
        )}
        <Picker
          tunnels={tunnels}
          current={goal ?? (stage === "opening" ? picked : tunnel)}
          place={stage === "opening" && flat ? "middle" : stage === "opening" || stage === "diving" || leaving || watching ? "away" : "foot"}
          hidden={!ready}
          onHover={stage === "opening" ? setPicked : undefined}
          onPick={pick}
          under={() => (inside ? wrap.current?.querySelector("canvas") : null)}
        />
        <Grain />
      </main>
    </MotionConfig>
  );
}
