import type { Group } from "../reel";

// Where each film sits in its category's stack, in stack units (1 = height of a full vertical film).
// uv is its place in the combined video public/media/loop/stack-<name>.mp4: left, top, width, height.
// scripts/make-stacks.py lays those videos out the same way.
type Screen = { slug: string; x: number; y: number; w: number; h: number; uv: [number, number, number, number] };

export const stacks: Record<Group, { w: number; h: number; screens: Screen[] }> = {
  sport: {
    w: 1.2570, h: 1.4600,
    screens: [
      { slug: "varun-r1", x: 0.0000, y: 0.0000, w: 0.8213, h: 1.4600, uv: [0.0000, 0.0000, 0.6534, 1.0000] },
      { slug: "0729", x: 0.8563, y: 0.0000, w: 0.4008, h: 0.7125, uv: [0.6806, 0.0000, 0.3194, 0.4875] },
      { slug: "fitness-influencer", x: 0.8563, y: 0.7475, w: 0.4008, h: 0.7125, uv: [0.6806, 0.5125, 0.3194, 0.4875] },
    ],
  },
  people: {
    w: 1.1600, h: 1.4569,
    screens: [
      { slug: "nba-x-budx-bts", x: 0.0000, y: 0.0000, w: 0.5625, h: 0.4219, uv: [0.0000, 0.0000, 0.4843, 0.2891] },
      { slug: "hackathon-reel", x: 0.5975, y: 0.0000, w: 0.5625, h: 0.4219, uv: [0.5137, 0.0000, 0.4843, 0.2891] },
      { slug: "amin-x-nykaa", x: 0.0000, y: 0.4569, w: 0.5625, h: 1.0000, uv: [0.0000, 0.3141, 0.4843, 0.6859] },
      { slug: "karan-johar-qa", x: 0.5975, y: 0.4569, w: 0.5625, h: 1.0000, uv: [0.5137, 0.3141, 0.4843, 0.6859] },
    ],
  },
  brands: {
    w: 1.1600, h: 1.6150,
    screens: [
      { slug: "hype-creation", x: 0.0000, y: 0.0000, w: 1.1600, h: 0.5800, uv: [0.0000, 0.0000, 1.0000, 0.3594] },
      { slug: "adidas-collab", x: 0.0000, y: 0.6150, w: 0.5625, h: 1.0000, uv: [0.0000, 0.3812, 0.4848, 0.6188] },
      { slug: "t20-campaign", x: 0.5975, y: 0.6150, w: 0.5625, h: 1.0000, uv: [0.5152, 0.3812, 0.4848, 0.6188] },
    ],
  },
};
