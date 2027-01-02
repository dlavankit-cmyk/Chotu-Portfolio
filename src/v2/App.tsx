import { reel } from "./reel";
import { ReelScene } from "./reel/ReelScene";

/** Version 2. For now it opens on the reel: #reel/<film> picks the film. */
export default function App() {
  const from = reel.findIndex((film) => `#reel/${film.slug}` === window.location.hash);
  return <ReelScene from={Math.max(0, from)} />;
}
