import { useEffect, useLayoutEffect, useRef } from "react";
import { motionLevel } from "./gesture.ts";

/**
 * How one layer follows another on a phone. A window is simply there, paper
 * and all, from its first frame; from step to step only what is read moves. The step before is gone at once, so there are never two layers to
 * tap, and nothing here ever confirms a choice.
 */
const BODY =
  ".phone-page-viewport, .composer-body, .batch-options, .investment-options";
const EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";

/** Where the finger last came down, to grow a window from there. */
let touched = { x: 0, y: 0, at: -Infinity };
/** Until when a new step ignores the second tap of a double tap. */
let fresh = { el: null as Element | null, until: 0 };
const run = (el: Element, from: Keyframe, ms: number) =>
  el.animate([from, { opacity: 1, transform: "none" }], {
    duration: ms,
    easing: EASE,
  });
/** Simplified motion keeps the fading and leaves the moving out. */
function arrive(el: Element, from: Keyframe, ms: number) {
  const level = motionLevel();
  if (level === "off") return null;
  return level === "calm"
    ? run(el, { opacity: from.opacity ?? 0.4 }, 110)
    : run(el, from, ms);
}

/**
 * A close look at one card grows from the finger. Other windows do not move:
 * what moves gets a layer of its own, and when that is folded back a phone
 * may show the window without its paper for a frame.
 */
export function enterWindow(dialog: HTMLElement) {
  if (!dialog.matches(".detail-window")) return;
  const near = performance.now() - touched.at < 900;
  const box = dialog.getBoundingClientRect();
  if (near && box.width)
    dialog.style.transformOrigin = `${touched.x - box.left}px ${touched.y - box.top}px`;
  const shown = arrive(
    dialog,
    { opacity: 0.2, transform: near ? "scale(0.82)" : "none" },
    near ? 170 : 110,
  );
  const done = () => (dialog.style.transformOrigin = "");
  if (shown) shown.onfinish = shown.oncancel = done;
  else done();
}

/** A card grows from where it lay; the place it goes to is already laid out. */
export function growFrom(
  el: HTMLElement,
  from: DOMRect | null,
  to: DOMRect,
  ms = 170,
) {
  const seen =
    from &&
    from.width > 8 &&
    from.right > 0 &&
    from.left < innerWidth &&
    from.bottom > 0 &&
    from.top < innerHeight;
  if (!seen || !to.width || motionLevel() !== "full")
    return arrive(el, { opacity: 0.3 }, 110);
  const at = el.getBoundingClientRect();
  const origin = `${to.left + to.width / 2 - at.left}px ${to.top + to.height / 2 - at.top}px`;
  const dx = from.left + from.width / 2 - to.left - to.width / 2,
    dy = from.top + from.height / 2 - to.top - to.height / 2;
  return el.animate(
    [
      {
        transformOrigin: origin,
        transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})`,
      },
      { transformOrigin: origin, transform: "none" },
    ],
    { duration: ms, easing: EASE },
  );
}

/** The next thing comes in from the right, the one before from the left. */
export function push(el: Element, back: boolean, ms = back ? 150 : 180) {
  return arrive(
    el,
    { opacity: 0.35, transform: `translateX(${back ? -28 : 28}px)` },
    ms,
  );
}

/** Whether this tap is the second of a double tap that opened the step. */
export const justArrived = (at: EventTarget | null) =>
  performance.now() < fresh.until &&
  at instanceof Node &&
  !!fresh.el?.contains(at);

/** Moves from step to step inside the window the player decides in. */
export function useSteps({
  on,
  open,
  step,
  back,
}: {
  on: boolean;
  /** The window the steps are in; empty while it is closed. */
  open: string;
  step: string;
  /** Whether this step was reached by going back. */
  back: () => boolean;
}) {
  const before = useRef({ open: "", step: "" });
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { open, step };
    if (!on || !open || !was.open || was.step === step) return;
    const body = document.querySelector(
      `.interaction-window[open] :is(${BODY}), .event-window[open] :is(${BODY})`,
    );
    const moved = body && push(body, back());
    if (moved)
      fresh = { el: body, until: performance.now() + (back() ? 150 : 180) };
  }, [on, open, step]);
  useEffect(() => {
    if (!on) return;
    const down = (e: PointerEvent) => {
      if (e.isPrimary)
        touched = { x: e.clientX, y: e.clientY, at: performance.now() };
    };
    const click = (e: MouseEvent) => {
      if (!e.isTrusted || !justArrived(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("click", click, true);
    };
  }, [on]);
}
