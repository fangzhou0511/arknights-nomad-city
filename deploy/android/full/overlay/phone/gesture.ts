import { motionOff } from "./live-step.ts";

/** Where a finger has just been along one axis: [place, time], oldest first. */
export type Trail = Array<[number, number]>;

/** Faster than this (px/ms) when it leaves, a finger has flicked. */
export const FLICK = 0.4;
/** A flick this short is a tremble. */
export const FLICK_LEAST = 24;
/** Which way a finger is going is judged after this many pixels. */
export const SLOP = 10;

export type MotionLevel = "full" | "calm" | "off";
export const motionLevel = (): MotionLevel =>
  motionOff() || document.documentElement.classList.contains("still")
    ? "off"
    : document.documentElement.classList.contains("calm")
      ? "calm"
      : "full";

/**
 * The speed over the last tenth of a second as a whole: a finger slows as it
 * lifts, so its final step alone takes most flicks for a slow drag.
 *
 * A busy page is told of several moves as one, which can leave nothing in that
 * tenth but the last place. Where the finger was as it began is then read off
 * the line between the places on either side.
 */
export function speedOf(trail: Trail, at: number, time: number) {
  const since = time - 100,
    next = trail.findIndex(([, t]) => t >= since);
  if (next < 0) return 0;
  const [to, till] = trail[next];
  if (!next) return (at - to) / Math.max(16, time - till);
  const [from, then] = trail[next - 1];
  const began = from + ((to - from) * (since - then)) / (till - then);
  return (at - began) / 100;
}

/** Runs `paint` from one value to another; the returned function stops it. */
export function glide(
  from: number,
  to: number,
  ms: number,
  paint: (value: number) => void,
  done?: () => void,
) {
  let frame = 0;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.max(0, Math.min(1, (now - start) / ms));
    paint(from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) frame = requestAnimationFrame(step);
    else done?.();
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/**
 * Fades the dark behind a window by hand, 0 as it stands to 1 gone. It can
 * not be reached by a style, and takes no variables in an older WebView.
 */
export function backdropOf(dialog: HTMLElement) {
  let run: Animation | null = null;
  return {
    fade(gone: number) {
      run ??= dialog.animate(
        { opacity: [1, 0] },
        { duration: 1000, fill: "both", pseudoElement: "::backdrop" },
      );
      run.pause();
      run.currentTime = Math.max(0, Math.min(1, gone)) * 1000;
    },
    clear() {
      run?.cancel();
      run = null;
    },
  };
}
