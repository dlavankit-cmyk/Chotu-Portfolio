import type { CorridorItem, Spot } from "@/components/ui/gallery-corridor";

// One entry per film. videos/ holds the originals;
// public/media/ has the web copies made from them (lite for the walls, hd for the opened view).
// ratio is the shape the film plays at. Most of the files store square pixels plus a flag that says
// "show at 9:16", so go by the display aspect ratio, not the pixel size.
const PORTRAIT = 9 / 16;
const film = (
  slug: string,
  title: string,
  description: string,
  { ratio = PORTRAIT, spots = ["ceiling", "side"], ...rest }: Partial<CorridorItem> & { spots?: Spot[] } = {},
): CorridorItem => ({
  title,
  ratio,
  description,
  color: "#8f8f8b",
  video: `media/lite/${slug}.mp4`,
  hd: `media/hd/${slug}.mp4`,
  poster: `posters/${slug}.jpg`,
  // stills/<slug>-1.jpg hangs in the first spot, -2 in the second, and so on
  stills: spots.map((spot, k) => ({ src: `stills/${slug}-${k + 1}.jpg`, spot })),
  ...rest,
});

const ALL: Spot[] = ["ceiling", "floor", "side"];

/** Every film on the site. tunnels.ts decides which tunnel each one hangs in. */
export const films = {
  varun: film("varun-r1", "Varun R1", "Varun takes the court in his MPBL jersey and talks about the game he grew up playing. Fast handheld drives and shots at the rim, then a quiet moment in the stands.", { spots: ALL }),
  amin: film("amin-x-nykaa", "Amin x Nykaa", "One day with Amin before his set at Nykaaland in New Delhi. It starts with picking an outfit on the app in a hotel room and ends in front of the festival crowd.", { spots: ALL }),
  hackathon: film("hackathon-reel", "Hackathon reel", "An AI agent hackathon in San Francisco, from the opening talk to the winning team. Warm, candid shots of people building against the clock.", { ratio: 4 / 3, spots: ALL }),
  fitness: film("fitness-influencer", "Fitness influencer", "A short, hard-hitting gym edit. Low light, close-ups of every rep, and titles that land on the beat."),
  karan: film("karan-johar-qa", "Karan Johar Q&A", "Karan Johar rates Gen Z romance out of ten, from sending reels to making playlists. A quick studio Q&A with bold on-screen questions and scores."),
  // its stills come from widescreen shots, cut free of the black bars
  nba: film("nba-x-budx-bts", "NBA x BUDX", "Behind the scenes at the BUDX NBA House. Passes on, cameras up, and a look at the crew working the courtside, the crowd and the lights.", { ratio: 4 / 3, stillRatio: 1.8 }),
  adidas: film("adidas-collab", "Adidas collab", "A playful adidas spot shot around the city. Sneakers fall from the sky, grow bigger than the person wearing them, and never stop moving."),
  t20: film("t20-campaign", "T20 campaign", "Match night at home with Instamart. Three fans in India jerseys, one phone, and snacks that arrive before the next over."),
  hype: film("hype-creation", "Hype creation", "The story behind a clothing brand, told in the studio. Sketches, fabric and late nights, up to the finished piece on the stand.", { ratio: 2 }),
  hyrox: film("0729", "HYROX", "Race day on the floor, station by station. Rowing, ski pulls and heavy carries, with the camera close enough to feel the effort.", { spots: ALL }),
};
