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
    /** how far it goes above and below eye level: past the edges of every window */
    reach: 6,
    /** the film in front, shown once more behind itself: at least this wide and this high, in metres, and how softly it ends */
    echo: { width: 10, height: 6, edge: 2.2 },
    /** how much of the film's brightness and colour the wall gives back, and how much light the film throws on it */
    light: 0.27,
    color: 0.72,
    spill: 0.1,
    /** how far each look at the film is spread, in metres on the wall */
    soft: 0.035,
    /** where its light starts and ends falling off behind the words, as shares of the window's width, and what is left of it */
    fall: [0.24, 0.92],
    dark: 0.04,
    /** the old film hands the wall over to the new one between these shares of the turn */
    swap: [0.5, 0.85],
    /** and its light never changes faster than this many times over in a second */
    fastest: 14,
  },
  /** the lines on the wall. Columns are counted from film to film, so that the circle closes; the rest is in metres */
  grid: {
    columns: 21,
    row: 0.25,
    width: 0.004,
    light: 0.13,
    cross: { columns: 3, rows: 5, size: 0.105, width: 0.007, light: 0.7 },
    /** behind the words: where (left, bottom, right, top, as shares of the window) and how much of the crosses is left */
    quiet: { box: [0.53, 0.38, 0.95, 0.68], left: 0.08 },
  },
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
