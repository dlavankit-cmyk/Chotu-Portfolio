import type { CorridorItem } from "@/components/ui/gallery-corridor";
import { films } from "@/content/projects";
import { LOOP } from "./config";

export type Group = "sport" | "people" | "brands";
export type Film = CorridorItem & { slug: string; group: Group; loop: string };

const slugOf = (film: CorridorItem) => film.hd!.replace(/^.*\/|\.mp4$/g, "");
const bySlug = new Map(Object.values(films).map((film) => [slugOf(film), film]));

/** The three groups and their films, in the order the reel turns through them. */
export const groups: { id: Group; name: string; slugs: string[] }[] = [
  { id: "sport", name: "Sport", slugs: ["varun-r1", "0729", "fitness-influencer"] },
  { id: "people", name: "People", slugs: ["amin-x-nykaa", "nba-x-budx-bts", "karan-johar-qa", "hackathon-reel"] },
  { id: "brands", name: "Brands", slugs: ["adidas-collab", "t20-campaign", "hype-creation"] },
];

export const reel: Film[] = groups.flatMap(({ id, slugs }) =>
  slugs.map((slug) => {
    const film = bySlug.get(slug);
    if (!film) throw new Error(`There is no film called ${slug} in projects.ts`);
    return { ...film, slug, group: id, loop: `${LOOP.folder}/${slug}.mp4` };
  }),
);
