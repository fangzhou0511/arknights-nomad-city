import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { gameAudio } from "../audio.ts";

type Frame = { x: number; y: number; w: number; h: number };

const MIN_W = 280,
  MIN_H = 220,
  EDGE = 8;

function readFrame(key: string): Frame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return saved && ["x", "y", "w", "h"].every((k) => Number.isFinite(saved[k]))
      ? saved
      : null;
  } catch {
    return null;
  }
}

/** Keeps the window on screen and its heading within reach. */
function fit(frame: Frame): Frame {
  const vw = window.innerWidth,
    vh = window.innerHeight;
  const w = Math.min(Math.max(frame.w, MIN_W), vw - EDGE * 2);
  const h = Math.min(Math.max(frame.h, MIN_H), vh - EDGE * 2);
  return {
    w,
    h,
    x: Math.min(Math.max(frame.x, EDGE), vw - w - EDGE),
    y: Math.min(Math.max(frame.y, EDGE), vh - h - EDGE),
  };
}

/** At this spot, cut short rather than pushed up when it is too tall. */
const put = (frame: Frame, spot: { x: number; y: number }) =>
  fit({
    ...frame,
    ...spot,
    h: Math.min(frame.h, window.innerHeight - spot.y - EDGE),
  });

/**
 * A window that leaves the table usable behind it: drag its heading to move
 * it, its corner to size it. Its size is remembered on this device; where it
 * stood is too, unless `place` puts it at the same spot on every opening.
 */
export function FloatingWindow({
  title,
  storageKey,
  className = "",
  place,
  placeKey,
  onClose,
  children,
}: {
  title: string;
  storageKey: string;
  className?: string;
  /** Where the window opens, in screen pixels, whatever was remembered. */
  place?: () => { x: number; y: number };
  /** A change puts an open window back at `place`. */
  placeKey?: unknown;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const [frame, setFrame] = useState<Frame>(() => {
    const saved = readFrame(storageKey) ?? {
      w: 420,
      h: Math.round(window.innerHeight * 0.7),
      x: window.innerWidth - 440,
      y: Math.round(window.innerHeight * 0.15),
    };
    return place ? put(saved, place()) : fit(saved);
  });
  const placed = useRef(placeKey);
  useLayoutEffect(() => {
    if (placed.current === placeKey) return;
    placed.current = placeKey;
    if (place) setFrame((f) => put(f, place()));
  }, [placeKey]);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const latest = useRef(frame);
  latest.current = frame;

  useLayoutEffect(() => {
    void gameAudio.play("open");
    ref.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(frame));
  }, [frame, storageKey]);
  // The corner handle is the browser's own; follow what it sets.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      const w = node.offsetWidth,
        h = node.offsetHeight;
      const now = latest.current;
      // A hidden window measures 0 × 0; that is not a size to remember.
      if (!w || !h) return;
      if (Math.abs(w - now.w) > 1 || Math.abs(h - now.h) > 1)
        setFrame({ ...now, w, h });
    });
    observer.observe(node);
    const refit = () => setFrame((f) => fit(f));
    window.addEventListener("resize", refit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", refit);
    };
  }, []);

  function start(event: PointerEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    drag.current = {
      dx: event.clientX - frame.x,
      dy: event.clientY - frame.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function move(event: PointerEvent<HTMLElement>) {
    if (!drag.current) return;
    setFrame(
      fit({
        ...latest.current,
        x: event.clientX - drag.current.dx,
        y: event.clientY - drag.current.dy,
      }),
    );
  }
  function end() {
    drag.current = null;
  }

  return (
    <section
      ref={ref}
      className={`floating-window ${className}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={headingId}
      tabIndex={-1}
      style={{
        left: frame.x,
        top: frame.y,
        width: frame.w,
        height: frame.h,
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header
        className="floating-heading"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        title="拖动移动窗口；拖动右下角调整大小"
      >
        <span className="floating-grip" aria-hidden="true">
          ⠿
        </span>
        <h2 id={headingId}>{title}</h2>
        <button className="icon-button" onClick={onClose} aria-label="关闭窗口">
          ×
        </button>
      </header>
      <div className="floating-body">{children}</div>
    </section>
  );
}
