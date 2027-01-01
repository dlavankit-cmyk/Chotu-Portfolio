import { useEffect, useRef } from "react";

/** One layer of film grain over everything: light and dark specks, so it shows on black and on footage. */
export function Grain({ away = false }: { away?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const tile = g.createImageData(256, 256);
    for (let i = 0; i < tile.data.length; i += 4) {
      // most specks faint, a few strong
      const v = Math.random() + Math.random() + Math.random() - 1.5;
      tile.data.fill(v > 0 ? 255 : 0, i, i + 3);
      tile.data[i + 3] = Math.min(255, Math.abs(v) * 260);
    }
    g.putImageData(tile, 0, 0);
    ref.current!.style.backgroundImage = `url(${c.toDataURL()})`;
  }, []);
  return <div ref={ref} aria-hidden="true" className={away ? "grain grain-away" : "grain"} />;
}
