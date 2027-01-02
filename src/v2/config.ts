/** Every number version 2 is built from. */
export const REEL = {
  /** degrees from one film to the next: ten of them close the circle */
  step: 36,
  panel: {
    radius: 8.5,
    /** heights by shape; the width follows from the film's ratio */
    height: { tall: 2.0, classic: 1.32, wide: 1.0 },
  },
  camera: { fov: 40, x: -1.8, y: 0, z: -5.2, right: 40 },
  wall: {
    radius: 9.5,
    /** how far the film on the wall reaches above and below eye level */
    reach: 1.45,
    /** how much of the film's brightness the wall gives back */
    light: 0.3,
    /** how far each look at the film is spread, as a share of its frame */
    soft: 0.006,
    /** where the film on the wall starts and ends falling to black, as shares of the window's width */
    fall: [0.4, 0.62],
    dark: 0.015,
    /** which part of a tall film is kept when it is cropped to fill the wall: 0 is the top, 1 the bottom */
    crop: 0.4,
    /** the old film hands the wall over to the new one between these shares of the turn */
    swap: [0.5, 0.85],
    /** and its light never changes faster than this many times over in a second */
    fastest: 14,
  },
  /** the dark line between two films, in degrees */
  gap: 2.4,
  /** the holes along both edges of the strip, in metres */
  holes: {
    from: 1.55,
    to: 1.85,
    wide: 0.2,
    round: 0.055,
    each: 12,
    /** how bright they are with no film near, and how much of the film's light they catch */
    dark: 0.045,
    catch: 0.9,
  },
  marks: { light: 0.42, size: 0.115 },
  /** the words next to a film are gone by the first of these shares of a turn, and the next ones start at the second */
  words: [0.2, 0.8],
  /** a film that is opened: how long it takes to come forward, and how much of the window it may fill */
  player: { ms: 700, width: 0.88, height: 0.82, near: 1.2 },
  turn: {
    ms: 900,
    /** how much longer each further film makes it */
    more: 220,
    /** a spring: how fast it goes, and how little it swings past */
    speed: 7.6,
    damping: 0.75,
    /** from this share of the time on it is drawn into its place */
    lock: 0.78,
  },
  /** a dip in the light of the wall at the fastest moment, never on the films themselves */
  shutter: { depth: 0.08, ms: 110, apart: 340, from: 2.6 },
} as const;

export const LOOP = { seconds: 8, folder: "media/loop" } as const;
/** No scene is drawn sharper than this. */
export const SHARPEST = 1.5;

/** The street at night. Everything worth tuning by eye. */
export const LOOK = {
  fov: 46,
  eye: 1.45, // height of the eyes above the road
  tilt: 6, // degrees the head is tipped back to take in the buildings
  fog: 0.022,
  bloom: 0.5,
  bloomRadius: 0.85,
  exposure: 1.15,
  wet: 1, // strength of the reflections
  grid: 0.8, // strength of the lines in the road
  led: 1, // how much of the LED texture shows on the films
  lines: 0.13, // scanlines over the whole picture
  behind: 0.8, // brightness of the city behind the three buildings
  haze: 1, // the soft glow that hangs around each lit tower
  rain: 240, // drops in the air
  rest: 0.1, // softness of the two buildings that are not in focus, when nothing is pointed at
  away: 0.85, // and when something else is
};
