import { useSyncExternalStore } from "react";
import { reel } from "./reel";
import { ReelScene } from "./reel/ReelScene";
import { StreetScene } from "./street/StreetScene";

const watch = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/** Version 2 opens on the street. #reel/<film> opens the reel at that film. */
export default function App() {
  const hash = useSyncExternalStore(watch, () => window.location.hash);
  if (!hash.startsWith("#reel")) return <StreetScene />;
  return <ReelScene from={Math.max(0, reel.findIndex((film) => `#reel/${film.slug}` === hash))} />;
}
