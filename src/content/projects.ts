import type { CorridorItem } from "@/components/ui/gallery-corridor";

// One entry per screen, in the order you walk past them. videos/ holds the originals;
// public/media/ has the web copies made from them (lite for the walls, hd for the opened view).
// ratio is the shape the film plays at. Most of the files store square pixels plus a flag that says
// "show at 9:16", so go by the display aspect ratio, not the pixel size.
const PORTRAIT = 9 / 16;
const film = (slug: string, title: string, meta: string, ratio = PORTRAIT): CorridorItem => ({
  title,
  meta,
  ratio,
  description: "Add a few lines about this film here: the brief, your role and what you shot.",
  color: "#8f8f8b",
  video: `media/lite/${slug}.mp4`,
  hd: `media/hd/${slug}.mp4`,
  poster: `posters/${slug}.jpg`,
  stills: [1, 2, 3].map((n) => `stills/${slug}-${n}.jpg`),
});

export const projects: CorridorItem[] = [
  film("amin-x-nykaa", "Amin x Nykaa", "0:49"),
  film("fitness-influencer", "Fitness influencer", "0:10"),
  film("hackathon-reel", "Hackathon reel", "1:00", 4 / 3),
  film("varun-r1", "Varun R1", "0:45"),
  film("karan-johar-qa", "Karan Johar Q&A", "1:05"),
  film("nba-x-budx-bts", "NBA x BUDX", "Behind the scenes, 1:42", 4 / 3),
  film("adidas-collab", "Adidas collab", "0:17"),
  film("t20-campaign", "T20 campaign", "0:35"),
  film("hype-creation", "Hype creation", "0:26", 2),
  film("0729", "PYROX", "0:35"),
];
