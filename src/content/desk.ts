export type MonitorName = "topCentre" | "midRight" | "midLeft" | "topRight" | "topLeft" | "lowRight" | "lowLeft";

/** Everything the desk shows that is a choice. A monitor with no tunnel plays ambient footage and cannot be opened. */
export const desk = {
  name: "Bhavya",
  /** Each monitor and the tunnel (by id, see tunnels.ts) it opens. */
  monitors: {
    topCentre: "commercials",
    midRight: "edits",
    midLeft: "influencers",
    topRight: "cafes",
    topLeft: null,
    lowRight: null,
    lowLeft: null,
  } satisfies Record<MonitorName, string | null>,
};
