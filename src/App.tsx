import { useEffect, useRef, useState } from "react";
import { GalleryCorridor } from "@/components/ui/gallery-corridor";
import { Doorway, type DoorRect } from "@/components/intro/Doorway";
import { EndPage } from "@/components/end/EndPage";
import { projects } from "@/content/projects";

export default function App() {
  // null on the blank screen; afterwards, where the button was when it was clicked
  const [door, setDoor] = useState<DoorRect | null>(null);
  const [arrived, setArrived] = useState(false);
  const [ended, setEnded] = useState(false);
  const tunnel = useRef<HTMLDivElement>(null);

  // hand the keyboard to the corridor once the doorway has gone
  useEffect(() => {
    if (arrived) tunnel.current?.querySelector<HTMLElement>('[data-slot="gallery-corridor"]')?.focus();
  }, [arrived, ended]);

  return (
    <main className="relative h-dvh w-full overflow-hidden">
      {/* mounted on click, so the corridor's own light-up plays inside the opening door */}
      {door && !ended && (
        <div ref={tunnel} inert={!arrived} className={arrived ? "tunnel absolute inset-0" : "tunnel tunnel-arriving absolute inset-0"}>
          <GalleryCorridor items={projects} onExit={() => setEnded(true)} className="h-full w-full" />
        </div>
      )}
      {ended && <EndPage onBack={() => setEnded(false)} />}
      {!arrived && <Doorway door={door} onEnter={setDoor} onArrive={() => setArrived(true)} />}
    </main>
  );
}
