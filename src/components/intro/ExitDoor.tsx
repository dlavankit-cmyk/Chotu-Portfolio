import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { motion } from "motion/react";
import { ButtonLabel } from "./ButtonLabel";
import { doorSteps, type DoorRect } from "./Doorway";

type Props = {
  active: boolean;
  /** The button on the page behind that the corridor folds away into. */
  target: RefObject<HTMLButtonElement | null>;
  label: string;
  onDone: () => void;
  children: ReactNode;
};

/** The entry played backwards: the full screen draws in to a doorway, then to a button. */
export function ExitDoor({ active, target, label, onDone, children }: Props) {
  const [end, setEnd] = useState<DoorRect | null>(null);

  useLayoutEffect(() => {
    if (!active) return;
    const r = target.current?.getBoundingClientRect();
    if (r) setEnd({ left: r.left, top: r.top, width: r.width, height: r.height });
    else onDone();
  }, [active]);

  const { vw, vh, small, held } = doorSteps();
  const steps = end ? [{ left: -4, top: -4, width: vw + 8, height: vh + 8 }, held, small, end] : null;
  const page = useRef<HTMLDivElement>(null);
  const timing = { duration: 1.4, times: [0, 0.54, 0.8, 1], ease: ["easeOut", "linear", "easeInOut"] as const };

  return (
    <>
      <div ref={page} className={active ? "absolute inset-0 z-10" : "absolute inset-0"}>
        {children}
      </div>
      {steps && (
        <motion.div
          aria-hidden="true"
          className="door-frame"
          initial={{ ...steps[0], borderRadius: 0 }}
          animate={{
            borderRadius: [0, 0, 0, steps[3].height / 2],
            left: steps.map((r) => r.left),
            top: steps.map((r) => r.top),
            width: steps.map((r) => r.width),
            height: steps.map((r) => r.height),
          }}
          transition={{ ...timing, ease: [...timing.ease] }}
          // the corridor is cut to the frame on every tick, so the two can never drift apart
          onUpdate={(v) => {
            const [left, top, width, height, round] = [v.left, v.top, v.width, v.height, v.borderRadius].map((n) => parseFloat(String(n)));
            if (page.current)
              page.current.style.clipPath = `inset(${top}px ${vw - left - width}px ${vh - top - height}px ${left}px round ${round}px)`;
          }}
          onAnimationComplete={onDone}
        >
          <motion.div
            className="door-fill"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.15, duration: 0.25 }}
          >
            <ButtonLabel text={label} />
          </motion.div>
        </motion.div>
      )}
    </>
  );
}
