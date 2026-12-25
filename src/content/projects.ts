import type { CorridorItem } from "@/components/ui/gallery-corridor";

// One entry per screen. To add a film, drop the file in public/videos/ and set
// video: "videos/your-file.mp4" on its entry.
const colors = ["#ffa94d", "#4f8cff", "#ff5d5d", "#7ad7c1", "#c49bff"];

export const projects: CorridorItem[] = Array.from({ length: 10 }, (_, i) => ({
  title: `Video ${String(i + 1).padStart(2, "0")}`,
  meta: "Placeholder",
  color: colors[i % colors.length],
}));
