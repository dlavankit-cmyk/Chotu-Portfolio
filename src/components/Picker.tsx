import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import type { Tunnel } from "@/content/tunnels";

type Props = {
  tunnels: Tunnel[];
  current: number;
  /** "foot" along the bottom, "away" out of sight. */
  place: "foot" | "away";
  onPick: (i: number) => void;
  /** What lies beneath: a swipe or scroll that starts on the words belongs to it. */
  under?: () => Element | null | undefined;
};

/** The same row of words everywhere, inside every tunnel and after it. */
export function Picker({ tunnels, current, place, onPick, under }: Props) {
  const pass = (e: React.PointerEvent) => under?.()?.dispatchEvent(new PointerEvent(e.type, e.nativeEvent));
  return (
    <nav
      aria-label="Tunnels"
      className={cn("picker", place === "away" && "picker-away")}
      onPointerDown={pass}
      onPointerMove={pass}
      onPointerUp={pass}
      onPointerCancel={pass}
      onWheel={(e) => under?.()?.dispatchEvent(new WheelEvent("wheel", e.nativeEvent))}
    >
      {tunnels.map((tunnel, i) => (
        <button
          key={tunnel.id}
          type="button"
          aria-current={i === current ? "true" : undefined}
          onClick={() => onPick(i)}
        >
          {tunnel.name}
          {i === current && <motion.i layoutId="tunnel" transition={{ duration: 0.45, ease: [0.3, 0.8, 0.2, 1] }} />}
        </button>
      ))}
    </nav>
  );
}
