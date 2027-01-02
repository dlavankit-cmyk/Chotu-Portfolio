import { useEffect, useRef } from "react";
import { reel } from "../reel";
import { listen } from "./gesture";
import { createReel } from "./stage";

/** The turning reel. */
export function ReelScene({ from = 0 }: { from?: number }) {
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = holder.current!;
    const stage = createReel(el, { from });
    const stop = listen(el, stage.step);
    if (import.meta.env.DEV) Object.assign(window, { __reel: stage });
    return () => {
      stop();
      stage.dispose();
    };
  }, [from]);

  return <div ref={holder} className="v2-reel" role="group" aria-label={`A reel of ${reel.length} films. Scroll, drag or use the arrow keys to turn it.`} tabIndex={0} />;
}
