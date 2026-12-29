import { motion, useReducedMotion } from "motion/react";
import { ButtonLabel } from "./ButtonLabel";

export type DoorRect = { left: number; top: number; width: number; height: number };

type Props = {
  door: DoorRect;
  onArrive: () => void;
  label: string;
};

/** The two doorway sizes between the button and the full screen. */
export function doorSteps() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const height = Math.min(260, vh * 0.34, (vw * 0.7) / RATIO);
  const centred = (k: number) => {
    const h = height * k;
    const w = h * RATIO;
    return { left: (vw - w) / 2, top: (vh - h) / 2, width: w, height: h };
  };
  return { vw, vh, small: centred(1), held: centred(1.18) };
}

// the corridor's cross-section is 11 cells by 9, so the door takes the same shape
const RATIO = 11 / 9;

/**
 * The pressed button becomes a window onto the
 * corridor, takes the corridor's proportions, then widens until you are through it.
 */
export function Doorway({ door, onArrive, label }: Props) {
  const reduced = useReducedMotion();

  if (reduced)
    return (
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-background"
        initial={{ opacity: 1 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.5 }}
        onAnimationComplete={onArrive}
      />
    );

  const { vw, vh, small, held } = doorSteps();

  return (
    <motion.div
      aria-hidden="true"
      className="door"
      initial={{ ...door, borderRadius: door.height / 2 }}
      animate={{
        borderRadius: [door.height / 2, 0, 0, 0],
        left: [door.left, small.left, held.left, -4],
        top: [door.top, small.top, held.top, -4],
        width: [door.width, small.width, held.width, vw + 8],
        height: [door.height, small.height, held.height, vh + 8],
      }}
      // the hold in the middle lets the corridor's lines arrive before you step through
      transition={{ duration: 1.4, times: [0, 0.2, 0.46, 1], ease: ["easeInOut", "linear", [0.7, 0, 0.2, 1]] }}
      onAnimationComplete={onArrive}
    >
      <motion.div
        className="door-fill"
        initial={{ opacity: 1 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.25, delay: 0.05 }}
      >
        <ButtonLabel text={label} />
      </motion.div>
    </motion.div>
  );
}
