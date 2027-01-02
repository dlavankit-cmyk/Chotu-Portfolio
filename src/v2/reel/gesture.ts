/**
 * Scrolling, swiping, dragging and the arrow keys, each worth one film however hard the push.
 * The wheel part is the one the corridor uses (src/components/ui/gallery-corridor.tsx).
 * `step` says whether it took the step; a step it refuses can be asked for again within the same gesture.
 */
export function listen(el: HTMLElement, step: (dir: 1 | -1) => boolean) {
  // the gesture under way: when it last moved, how far it has gone, whether it has had its
  // step, when and which way that was, and its weakest and latest push since
  const scroll = { at: -1e9, sum: 0, spent: false, stepped: 0, dir: 0, low: Infinity, last: 0 };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 16 : 1);
    const push = Math.abs(delta);
    if (!push) return;
    // A trackpad coasts on, ever weaker, after the fingers have left it. Once a gesture has had its
    // step, only a pause, a harder push or the even clicks of a mouse wheel count as scrolling again.
    const now = e.timeStamp;
    const harder = push > scroll.low * 1.5 + 6 || (push >= 80 && push === scroll.last);
    if (now - scroll.at > 160 || (scroll.spent && harder && now - scroll.stepped > 250)) {
      scroll.spent = false;
      scroll.sum = 0;
    }
    scroll.at = now;
    scroll.last = push;
    scroll.low = Math.min(scroll.low, push);
    if (scroll.spent && Math.sign(delta) === scroll.dir) return;
    if (scroll.sum * delta < 0) scroll.sum = 0;
    scroll.sum += delta;
    const dir = Math.sign(scroll.sum) as 1 | -1;
    if (Math.abs(scroll.sum) >= 30 && step(dir)) {
      scroll.dir = dir;
      scroll.spent = true;
      scroll.stepped = now;
      scroll.low = Infinity;
      scroll.sum = 0;
    }
  };

  // films travel right to left, so pulling left brings the next one; pushing up does too, as on any page
  const drag = { id: -1, x: 0, y: 0, moved: false, spent: false };
  const onDown = (e: PointerEvent) => {
    if (e.isPrimary) Object.assign(drag, { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, spent: false });
  };
  const onMove = (e: PointerEvent) => {
    if (drag.id !== e.pointerId || !e.buttons) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    const far = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (!drag.moved && Math.abs(far) > 5) {
      drag.moved = true;
      el.setPointerCapture(e.pointerId);
    }
    if (drag.moved && !drag.spent && Math.abs(far) >= 24) drag.spent = step(far < 0 ? 1 : -1);
  };
  const onUp = (e: PointerEvent) => {
    if (drag.id === e.pointerId) drag.id = -1;
  };
  // letting go after a drag is not a click
  const onClick = (e: MouseEvent) => {
    if (!drag.moved) return;
    e.stopPropagation();
    e.preventDefault();
    drag.moved = false;
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLVideoElement || e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = ["ArrowRight", "ArrowDown", "PageDown"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key) ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    step(dir);
  };

  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
  el.addEventListener("click", onClick, true);
  window.addEventListener("keydown", onKey);
  return () => {
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onUp);
    el.removeEventListener("click", onClick, true);
    window.removeEventListener("keydown", onKey);
  };
}
