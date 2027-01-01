import type { CorridorItem } from "@/components/ui/gallery-corridor";
import { films } from "./projects";

export type Tunnel = {
  /** Also its address: the site opens on it at /#cafes. */
  id: string;
  name: string;
  /** People and companies he worked with there; shown before you go in. Leave empty to show nothing. */
  with: string[];
  /** The colours that run through this tunnel's lines. */
  palette: [string, string, string, string];
  /** In the order you walk past them. The first also plays in the camera's lens. */
  items: CorridorItem[];
};

// For now every tunnel shows the same ten films, each starting with a different one.
// To give a tunnel its own, list them: items: [films.hyrox, films.varun]
const from = (first: keyof typeof films) => {
  const all = Object.values(films);
  const at = all.indexOf(films[first]);
  return [...all.slice(at), ...all.slice(0, at)];
};

export const tunnels: Tunnel[] = [
  {
    id: "edits",
    name: "Edits",
    with: ["MPBL", "HYROX"],
    palette: ["#bdd6e6", "#edad5c", "#cc73b3", "#2957f2"],
    items: from("varun"),
  },
  {
    id: "cafes",
    name: "Cafes",
    with: [],
    palette: ["#f0dcc0", "#e8a04c", "#d2603a", "#b8475e"],
    items: from("hype"),
  },
  {
    id: "commercials",
    name: "Commercials",
    with: ["adidas", "Nykaa", "Instamart", "NBA x BUDX"],
    palette: ["#c4ecee", "#4cc3cf", "#2f7fe6", "#5a55e0"],
    items: from("adidas"),
  },
  {
    id: "influencers",
    name: "Influencers",
    with: ["Karan Johar", "Varun", "Amin"],
    palette: ["#f2d3e2", "#e57fb4", "#a865e0", "#ef8f6a"],
    items: from("karan"),
  },
];
