import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { GalleryCorridor } from "@/components/ui/gallery-corridor";
import { Doorway, type DoorRect } from "@/components/intro/Doorway";
import { ExitDoor } from "@/components/intro/ExitDoor";
import { EndPage } from "@/components/end/EndPage";
import { projects } from "@/content/projects";

const BACK = "Back to the corridor";

export default function App() {
  // door: null on the first screen, otherwise where the clicked button was
  const [door, setDoor] = useState<DoorRect | null>(null);
  const [stage, setStage] = useState<"entering" | "inside" | "leaving" | "ended">("entering");
  const [label, setLabel] = useState("Watch my work");
  const tunnel = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();

  const inside = stage === "inside";
  const leaving = stage === "leaving";

  // hand the keyboard to the corridor once the doorway has gone
  useEffect(() => {
    if (inside) tunnel.current?.querySelector<HTMLElement>('[data-slot="gallery-corridor"]')?.focus();
  }, [inside]);

  const corridor = (
    <div ref={tunnel} inert={!inside} className={stage === "entering" ? "tunnel tunnel-arriving absolute inset-0" : "tunnel absolute inset-0"}>
      <GalleryCorridor items={projects} onExit={() => setStage(reduced ? "ended" : "leaving")} className="h-full w-full" />
    </div>
  );

  return (
    <main className="relative h-dvh w-full overflow-hidden">
      {(leaving || stage === "ended") && (
        <EndPage
          buttonRef={backButton}
          buttonHidden={leaving}
          onBack={(rect) => {
            setLabel(BACK);
            setDoor(rect);
            setStage("entering");
          }}
        />
      )}
      {/* one wrapper for every stage, so the corridor is never remounted on the way out */}
      {door && stage !== "ended" && (
        <ExitDoor active={leaving} target={backButton} label={BACK} onDone={() => setStage("ended")}>
          {corridor}
        </ExitDoor>
      )}
      {stage === "entering" && <Doorway door={door} label={label} onEnter={setDoor} onArrive={() => setStage("inside")} />}
    </main>
  );
}
