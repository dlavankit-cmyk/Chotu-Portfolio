import { useEffect, useRef, useState } from "react";
import { ButtonLabel } from "@/components/intro/ButtonLabel";
import type { Film } from "../reel";

type Props = {
  film: Film;
  box: { width: number; height: number };
  /** The panel lies flat in front, exactly where this player is. */
  arrived: boolean;
  /** The real film can be seen now. */
  onShown: () => void;
  onClose: () => void;
};

/** The whole film with its sound, laid over the panel that came forward for it. */
export function Player({ film, box, arrived, onShown, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const v = video.current!;
    // started and stopped within the click, so that Safari lets it play with sound once it is in place
    v.play().catch(() => {});
    v.pause();
    v.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.fullscreenElement) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shown = arrived && ready;
  const started = useRef(false);
  useEffect(() => {
    const v = video.current!;
    if (!shown) {
      if (started.current) v.pause();
      return;
    }
    started.current = true;
    v.play().catch(() => {});
    const timer = window.setTimeout(onShown, 250);
    return () => clearTimeout(timer);
  }, [shown]);

  return (
    <div
      className="v2-player"
      role="dialog"
      aria-modal="true"
      aria-label={film.title}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      // the wheel, the arrows and a drag belong to the film's own controls now
      onPointerDown={(e) => e.stopPropagation()}
    >
      <video ref={video} src={film.hd} controls playsInline preload="auto" style={{ ...box, opacity: shown ? 1 : 0 }} onLoadedData={() => setReady(true)} />
      <button type="button" className="door-button" aria-label="Close" onClick={onClose}>
        <ButtonLabel text="Close" />
      </button>
    </div>
  );
}
