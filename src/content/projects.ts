import type { CorridorItem, Spot } from "@/components/ui/gallery-corridor";

// One entry per screen, in the order you walk past them. videos/ holds the originals;
// public/media/ has the web copies made from them (lite for the walls, hd for the opened view).
// ratio is the shape the film plays at. Most of the files store square pixels plus a flag that says
// "show at 9:16", so go by the display aspect ratio, not the pixel size.
const PORTRAIT = 9 / 16;
const film = (
  slug: string,
  title: string,
  { ratio = PORTRAIT, spots = ["ceiling", "side"], ...rest }: Partial<CorridorItem> & { spots?: Spot[] } = {},
): CorridorItem => ({
  title,
  ratio,
  description: "Add a few lines about this film here: the brief, your role and what you shot.",
  color: "#8f8f8b",
  video: `media/lite/${slug}.mp4`,
  hd: `media/hd/${slug}.mp4`,
  poster: `posters/${slug}.jpg`,
  // stills/<slug>-1.jpg hangs in the first spot, -2 in the second, and so on
  stills: spots.map((spot, k) => ({ src: `stills/${slug}-${k + 1}.jpg`, spot })),
  ...rest,
});

const ALL: Spot[] = ["ceiling", "floor", "side"];

export const projects: CorridorItem[] = [
  film("varun-r1", "Varun R1", { spots: ALL }),
  film("amin-x-nykaa", "Amin x Nykaa", { spots: ALL }),
  film("hackathon-reel", "Hackathon reel", { ratio: 4 / 3, spots: ALL }),
  film("fitness-influencer", "Fitness influencer", { spots: ["ceiling", "floor"] }),
  film("karan-johar-qa", "Karan Johar Q&A"),
  // its stills come from widescreen shots, cut free of the black bars
  film("nba-x-budx-bts", "NBA x BUDX", { meta: "Behind the scenes", ratio: 4 / 3, stillRatio: 1.8 }),
  film("adidas-collab", "Adidas collab"),
  film("t20-campaign", "T20 campaign"),
  film("hype-creation", "Hype creation", { ratio: 2 }),
  film("0729", "PYROX", { spots: ALL }),
];
