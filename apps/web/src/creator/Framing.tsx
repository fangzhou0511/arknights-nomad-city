/** Choosing the part of a picture that shows, as for a profile picture. */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

/** Where the whole picture lies, measured from the corner of the frame. */
export type Rect = { x: number; y: number; w: number; h: number };
type Source = HTMLImageElement | HTMLCanvasElement | ImageBitmap;
export type Framed = {
  image: Source;
  /** The piece of the image that is offered, in its own pixels. */
  part: readonly [x: number, y: number, w: number, h: number];
  /** Width and height of the frame, in the units of `Rect`. */
  frame: readonly [w: number, h: number];
  /** Smallest and largest width of the picture. */
  least: number;
  most: number;
  /** The picture need not touch the frame's edges, as a cut-out figure. */
  free?: boolean;
};

const between = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n));
/** Keeps the picture in the frame, or the frame full if it is larger. */
export function kept(r: Rect, { frame, part, least, most, free }: Framed) {
  const w = between(r.w, least, most);
  const h = (w * part[3]) / part[2];
  const along = (at: number, size: number, room: number) =>
    free
      ? between(at, -size * 0.85, room - size * 0.15)
      : between(at, Math.min(0, room - size), Math.max(0, room - size));
  return { x: along(r.x, w, frame[0]), y: along(r.y, h, frame[1]), w, h };
}
/** Larger or smaller around a point of the frame that stays where it is. */
export function zoomed(
  r: Rect,
  to: number,
  on: Framed,
  x?: number,
  y?: number,
) {
  const [px, py] = [x ?? on.frame[0] / 2, y ?? on.frame[1] / 2];
  const k = between(to, on.least, on.most) / r.w;
  return kept(
    { x: px - (px - r.x) * k, y: py - (py - r.y) * k, w: r.w * k, h: r.h * k },
    on,
  );
}

export function Framing({
  on,
  rect,
  flip,
  onRect,
}: {
  on: Framed;
  rect: Rect;
  flip?: boolean;
  onRect: (r: Rect) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState<[number, number]>([0, 0]);
  const { image, part, frame } = on;
  // What the listeners see is always the newest, also between two draws.
  const now = useRef({ on, rect, onRect });
  now.current = { on, rect, onRect };
  const move = (r: Rect) => {
    now.current.rect = r;
    now.current.onRect(r);
  };
  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => setRoom([el.clientWidth, el.clientHeight]);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const el = shown.current!;
    const k = Math.min(1, 1400 / Math.max(part[2], part[3]));
    el.width = Math.max(1, Math.round(part[2] * k));
    el.height = Math.max(1, Math.round(part[3] * k));
    const g = el.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(image, ...part, 0, 0, el.width, el.height);
  }, [image, ...part]);
  // Pixels of the screen for one unit, and the frame's corner on the stage.
  const k = Math.min((room[0] * 0.78) / frame[0], (room[1] * 0.84) / frame[1]);
  const left = (room[0] - frame[0] * k) / 2;
  const top = (room[1] - frame[1] * k) / 2;
  const spot = (e: { clientX: number; clientY: number }) => {
    const box = stage.current!.getBoundingClientRect();
    return [
      (e.clientX - box.left - left) / k,
      (e.clientY - box.top - top) / k,
    ] as const;
  };
  const spotNow = useRef(spot);
  spotNow.current = spot;
  useEffect(() => {
    const el = stage.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { on, rect } = now.current;
      const by = Math.exp(-between(e.deltaY, -240, 240) / 600);
      move(zoomed(rect, rect.w * by, on, ...spotNow.current(e)));
    };
    // React listens passively, and the page would scroll along.
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  /** Fingers on the picture: one moves it, two also change its size. */
  const hands = useRef(new Map<number, readonly [number, number]>());
  const middle = () => {
    const all = [...hands.current.values()];
    const [x, y] = [0, 1].map(
      (i) => all.reduce((n, v) => n + v[i], 0) / all.length,
    );
    const wide =
      all.length > 1
        ? Math.hypot(all[0][0] - all[1][0], all[0][1] - all[1][1])
        : 0;
    return { x, y, wide };
  };
  function drag(e: ReactPointerEvent) {
    if (!hands.current.has(e.pointerId)) return;
    const from = middle();
    hands.current.set(e.pointerId, spot(e));
    const to = middle();
    const { on, rect } = now.current;
    const moved = {
      ...rect,
      x: rect.x + to.x - from.x,
      y: rect.y + to.y - from.y,
    };
    move(
      from.wide && to.wide
        ? zoomed(moved, (rect.w * to.wide) / from.wide, on, to.x, to.y)
        : kept(moved, on),
    );
  }
  const release = (e: ReactPointerEvent) => hands.current.delete(e.pointerId);
  function press(e: KeyboardEvent) {
    const step = (e.shiftKey ? 0.1 : 0.02) * frame[0];
    const way = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    if (way)
      move(kept({ ...rect, x: rect.x + way[0], y: rect.y + way[1] }, on));
    else if (e.key === "+" || e.key === "=")
      move(zoomed(rect, rect.w * 1.1, on));
    else if (e.key === "-") move(zoomed(rect, rect.w / 1.1, on));
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  return (
    <div
      ref={stage}
      className="mk-framing"
      role="group"
      tabIndex={0}
      aria-label="拖动图片选区域"
      onKeyDown={press}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        hands.current.set(e.pointerId, spot(e));
      }}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <canvas
        ref={shown}
        style={{
          left: left + rect.x * k,
          top: top + rect.y * k,
          width: rect.w * k,
          height: rect.h * k,
          transform: flip ? "scaleX(-1)" : undefined,
        }}
      />
      <i
        aria-hidden="true"
        style={{ left, top, width: frame[0] * k, height: frame[1] * k }}
      />
    </div>
  );
}

/** Its size as a slider, even steps feeling even. */
export function FramingSize({
  on,
  rect,
  onRect,
}: {
  on: Framed;
  rect: Rect;
  onRect: (r: Rect) => void;
}) {
  const wide = Math.log(on.most / on.least);
  return (
    <label className="mk-framing-size">
      大小
      <input
        type="range"
        aria-label="图片大小"
        min={0}
        max={100}
        step={1}
        value={Math.round((Math.log(rect.w / on.least) / wide) * 100)}
        onChange={(e) =>
          onRect(
            zoomed(
              rect,
              on.least * Math.exp((Number(e.target.value) / 100) * wide),
              on,
            ),
          )
        }
      />
    </label>
  );
}
