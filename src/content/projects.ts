import type { CorridorItem } from "@/components/ui/gallery-corridor";

// One entry per screen, in the order you walk past them. The films in videos/ are used as they
// are (public/videos links there); public/posters/ holds one still for each.
const film = (file: string, poster: string, title: string, meta: string, ratio = 1): CorridorItem => ({
  title,
  meta,
  ratio,
  color: "#8f8f8b",
  video: `videos/${encodeURIComponent(file)}`,
  poster: `posters/${poster}.jpg`,
});

export const projects: CorridorItem[] = [
  film("AMIN X NYKAA V3.mp4", "amin-x-nykaa", "Amin x Nykaa", "0:49"),
  film("Karan Johar Q&A(v18).mp4", "karan-johar-qa", "Karan Johar Q&A", "1:05"),
  film("NBA x BUDX ( bts ) .mp4", "nba-x-budx-bts", "NBA x BUDX", "Behind the scenes, 1:42", 4 / 3),
  film("ADIDAS COLLAB.mp4", "adidas-collab", "Adidas collab", "0:17"),
  film("T20 CAMPAIGN 01.mp4", "t20-campaign", "T20 campaign", "0:35"),
  film("HYPE CREATION.mp4", "hype-creation", "Hype creation", "0:26", 16 / 9),
  film("0729 (2)(2).mp4", "0729", "PYROX", "0:35"),
  film("VARUN R1 V2 .mp4", "varun-r1", "Varun R1", "0:45"),
  film("Hackathon Reel.mp4", "hackathon-reel", "Hackathon reel", "1:00", 4 / 3),
  film("Fitness influencer work.mp4", "fitness-influencer", "Fitness influencer", "0:10"),
];
