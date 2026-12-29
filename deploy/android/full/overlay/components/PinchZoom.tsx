import { useEffect, useRef, type ReactNode } from "react";
import { useDisplayMode } from "../display-mode.ts";

/**
 * A picture two fingers can enlarge: pinch to zoom, one finger moves the
 * enlarged picture, a double tap zooms in and back out. Enlarged, it has the
 * whole window below the title to itself, however narrow its own place is.
 */
export function PinchZoom({ children }: { children: ReactNode }) {
  const { phone } = useDisplayMode();
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!phone) return;
    const el = box.current!;
    const inner = body.current!;
    const screen = stage.current!;
    const fingers = new Map<number, { x: number; y: number }>();
    let k = 1,
      x = 0,
      y = 0,
      travelled = 0,
      tapped = 0;
    const paint = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      const zoomed = k > 1.02;
      if (zoomed !== el.hasAttribute("data-zoomed")) spread(zoomed, w, h);
      // Everything is counted from the picture's own place on the page.
      const own = el.getBoundingClientRect(),
        view = screen.getBoundingClientRect();
      const within = (v: number, size: number, from: number, to: number) =>
        size >= to - from
          ? Math.min(from, Math.max(to - size, v))
          : Math.max(from, Math.min(to - size, v));
      x = within(x, w * k, view.left - own.left, view.right - own.left);
      y = within(y, h * k, view.top - own.top, view.bottom - own.top);
      inner.style.transform = `translate(${x + own.left - view.left}px, ${y + own.top - view.top}px) scale(${k})`;
    };
    /** Give the picture the whole window, or put it back in its place. */
    const spread = (out: boolean, w: number, h: number) => {
      el.toggleAttribute("data-zoomed", out);
      screen.removeAttribute("style");
      for (const part of [inner, el]) part.style.width = part.style.height = "";
      const dialog = el.closest("dialog");
      if (!out || !dialog) return;
      const all = dialog.getBoundingClientRect();
      const top =
        dialog.querySelector(".modal-heading")?.getBoundingClientRect()
          .bottom ?? all.top;
      // Its own place keeps its size, or the window would close up around it.
      for (const part of [inner, el]) {
        part.style.width = `${w}px`;
        part.style.height = `${h}px`;
      }
      Object.assign(screen.style, {
        position: "fixed",
        inset: "auto",
        left: "0px",
        top: "0px",
        width: `${all.width}px`,
        height: `${all.bottom - top}px`,
      });
      // A window being moved or scaled counts "fixed" from its own corner.
      const off = screen.getBoundingClientRect();
      screen.style.left = `${all.left - off.left}px`;
      screen.style.top = `${top - off.top}px`;
    };
    /** Zoom so that what was under (ax, ay) comes to lie under (bx, by). */
    const zoom = (to: number, ax: number, ay: number, bx = ax, by = ay) => {
      const next = Math.min(6, Math.max(1, to));
      x = bx - ((ax - x) / k) * next;
      y = by - ((ay - y) / k) * next;
      k = next;
      paint();
    };
    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const span = () => {
      const [a, b] = [...fingers.values()];
      return {
        d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    };
    const down = (e: PointerEvent) => {
      if (fingers.size === 2) return;
      if (!fingers.size) travelled = 0;
      fingers.set(e.pointerId, at(e));
      if (fingers.size === 2) travelled = 99;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the finger already left */
      }
    };
    const move = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const now = at(e);
      if (fingers.size === 2) {
        const a = span();
        fingers.set(e.pointerId, now);
        const b = span();
        zoom((k * b.d) / a.d, a.x, a.y, b.x, b.y);
        return;
      }
      fingers.set(e.pointerId, now);
      travelled += Math.hypot(now.x - was.x, now.y - was.y);
      if (k > 1) {
        x += now.x - was.x;
        y += now.y - was.y;
        paint();
      }
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || fingers.size) return;
      if (e.type === "pointercancel" || travelled > 12) {
        tapped = 0;
        return;
      }
      const p = at(e);
      if (e.timeStamp - tapped < 340) {
        tapped = 0;
        zoom(k > 1.02 ? 1 : 2.6, p.x, p.y);
      } else tapped = e.timeStamp;
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [phone]);
  if (!phone) return <>{children}</>;
  return (
    <div className="pinch-zoom" ref={box}>
      <div className="pinch-zoom-stage" ref={stage}>
        <div className="pinch-zoom-body" ref={body}>
          {children}
        </div>
      </div>
      <small className="pinch-zoom-hint" aria-hidden="true">
        双指放大
      </small>
    </div>
  );
}
