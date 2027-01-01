import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import type { Tunnel } from "@/content/tunnels";

type Props = {
  tunnels: Tunnel[];
  current: number;
  /** "middle" of the opening when there are no doorways, "foot" along the bottom, "away" out of sight. */
  place: "middle" | "foot" | "away";
  hidden: boolean;
  /** Given while pointing at a word is enough to choose it. */
  onHover?: (i: number) => void;
  onPick: (i: number, word: HTMLElement) => void;
  /** What lies beneath: a swipe or scroll that starts on the words belongs to it. */
  under?: () => Element | null | undefined;
};

/** The same row of words everywhere, so changing tunnels always works the way choosing the first one did. */
export function Picker({ tunnels, current, place, hidden, onHover, onPick, under }: Props) {
  const pass = (e: React.PointerEvent) => under?.()?.dispatchEvent(new PointerEvent(e.type, e.nativeEvent));
  return (
    <nav
      aria-label="Tunnels"
      className={cn("picker", place !== "middle" && "picker-foot", (hidden || place === "away") && "picker-away")}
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
          onPointerEnter={(e) => e.pointerType === "mouse" && onHover?.(i)}
          onClick={(e) => onPick(i, e.currentTarget)}
        >
          {tunnel.name}
          {i === current && <motion.i layoutId="tunnel" transition={{ duration: 0.45, ease: [0.3, 0.8, 0.2, 1] }} />}
        </button>
      ))}
    </nav>
  );
}
