import { useEffect, useRef, useState } from "react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { GalleryCorridor } from "@/components/ui/gallery-corridor";
import { Doorway, type DoorRect } from "@/components/intro/Doorway";
import { ExitDoor } from "@/components/intro/ExitDoor";
import { Grain } from "@/components/Grain";
import { Picker } from "@/components/Picker";
import { EndPage } from "@/components/end/EndPage";
import { tunnels } from "@/content/tunnels";

const BACK = "Back to the corridor";

/**
 * opening: his name and the choice. entering: in through a word or a button that opens as a doorway.
 * leaving: the corridor folds into the last page's button. ended: that page.
 */
type Stage = "opening" | "entering" | "inside" | "leaving" | "ended";

const asked = () => Math.max(0, tunnels.findIndex((it) => `#${it.id}` === window.location.hash));

export default function App() {
  const [stage, setStage] = useState<Stage>("opening");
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

  const enter = (rect: DoorRect, i: number) => {
    setPicked(i);
    setTunnel(i);
    address(i);
    setLabel(tunnels[i].name);
    setDoor(rect);
    setAwake(true);
    setStage("entering");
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
      style={{ opacity: stage === "opening" ? 0 : 1 }}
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
        {stage !== "ended" && (
          <ExitDoor active={leaving} target={backButton} label={BACK} onDone={() => setStage("ended")}>
            {corridor}
          </ExitDoor>
        )}
        {stage === "entering" && door && <Doorway door={door} label={label} onArrive={() => setStage("inside")} />}
        {/* stays a moment after the click, so his name fades while the way in opens */}
        {(stage === "opening" || (stage === "entering" && label !== BACK)) && (
          <div className={stage === "opening" ? "opening" : "opening opening-leaving"}>
            <h1>Bhavya</h1>
          </div>
        )}
        <Picker
          tunnels={tunnels}
          current={goal ?? (stage === "opening" ? picked : tunnel)}
          place={stage === "opening" ? "middle" : leaving || watching ? "away" : "foot"}
          onHover={stage === "opening" ? setPicked : undefined}
          onPick={pick}
          under={() => (inside ? wrap.current?.querySelector("canvas") : null)}
        />
        <Grain />
      </main>
    </MotionConfig>
  );
}
