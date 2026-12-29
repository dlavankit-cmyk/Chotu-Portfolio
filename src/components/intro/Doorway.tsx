import { motion, useReducedMotion } from "motion/react";

export type DoorRect = { left: number; top: number; width: number; height: number };

type Props = {
  door: DoorRect | null;
  onEnter: (rect: DoorRect) => void;
  onArrive: () => void;
  label?: string;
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

// the corridor's cross-section is 6 cells by 5, so the door takes the same shape
const RATIO = 6 / 5;

/**
 * The blank screen and its one button. On click the button becomes a window onto the
 * corridor, takes the corridor's proportions, then widens until you are through it.
 */
export function Doorway({ door, onEnter, onArrive, label = "Watch my work" }: Props) {
  const reduced = useReducedMotion();

  if (!door)
    return (
      <div className="absolute inset-0 grid place-items-center bg-background">
        <button
          type="button"
          onClick={(e) => {
            const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
            onEnter({ left, top, width, height });
          }}
          className="door-button"
        >
          Watch my work
        </button>
      </div>
    );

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
      initial={door}
      animate={{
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
        {label}
      </motion.div>
    </motion.div>
  );
}
