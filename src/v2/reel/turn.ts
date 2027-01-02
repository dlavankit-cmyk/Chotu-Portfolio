import { REEL } from "../config";

const { turn, wall } = REEL;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * How far along a turn is after `t` of its time (0 to 1): off at once, a little too far, then pulled into place.
 * `push` is the speed it starts with, in whole turns per spring second, so that a turn asked for during another runs on.
 */
export function spring(t: number, push = 0) {
  if (t >= 1) return 1;
  const s = (t * turn.ms) / 1000;
  const swing = turn.speed * Math.sqrt(1 - turn.damping ** 2);
  const fall = turn.speed * turn.damping;
  const p = 1 - Math.exp(-fall * s) * (Math.cos(swing * s) + ((fall - push) / swing) * Math.sin(swing * s));
  return p + (1 - p) * smooth(turn.lock, 1, t);
}

export type Turn = { from: number; to: number; start: number; ms: number; push: number };

/** A turn from `at` to `to` for a reel that is already going at `speed` films a second. */
export function startTurn(at: number, to: number, speed: number, start: number): Turn {
  const ms = turn.ms + Math.max(0, Math.abs(to - at) - 1) * turn.more;
  return { from: at, to, start, ms, push: (speed / (to - at)) * (ms / turn.ms) };
}

/**
 * How brightly the wall shows the two films the reel is between, while it stands at `at` on its way to `to`.
 * Positions count films and never wrap, so that going round the circle has no seam.
 */
export function wallLight(at: number, to: number): [film: number, light: number][] {
  const dir = Math.sign(to - at);
  // at rest, and while it swings back into place, there is one film only
  if (!dir || Math.abs(to - at) < 1 - wall.swap[1]) return [[to, 1]];
  const old = dir > 0 ? Math.floor(at) : Math.ceil(at);
  const light = smooth(wall.swap[0], wall.swap[1], Math.abs(at - old));
  return [
    [old, 1 - light],
    [old + dir, light],
  ];
}
