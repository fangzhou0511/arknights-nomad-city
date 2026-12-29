import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  FLICK,
  FLICK_LEAST,
  SLOP,
  glide,
  motionLevel,
  speedOf,
  type Trail,
} from "./gesture.ts";

/** A part that scrolls sideways itself, or is only there to be tapped. */
const OWN = ".phone-card-buttons, .phone-card-others, [data-swipe-still]";

/**
 * Ends the ways in a style gives a page. One still held at its last frame
 * keeps the page from following the finger, and one starting on top of the
 * slide reads as a flash.
 */
const settleIn = (el: HTMLElement) => {
  for (const one of el.getAnimations({ subtree: true }))
    if (
      "animationName" in one &&
      Number.isFinite(Number(one.effect?.getComputedTiming().endTime))
    )
      one.cancel();
};

/** The nearest part above that scrolls up and down. */
const scrollerOf = (el: HTMLElement) => {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (
      at.scrollHeight > at.clientHeight &&
      /auto|scroll/.test(getComputedStyle(at).overflowY)
    )
      return at;
  return null;
};

/**
 * A swipe to the left or right goes on to the next one or back to the one
 * before. What is shown follows the finger, and gives only a little where
 * there is no other; up and down stays what it was. Once let go, the one
 * shown carries on out the way it was going and the next comes in from the
 * other side, at the same height in the window: nothing jumps back first.
 * `enter: false` leaves the coming in to the caller, which has its own;
 * `keepScroll: false` lets the next one start from its top.
 */
export function useSideSwipe(
  on: boolean,
  box: RefObject<HTMLElement | null>,
  can: (by: 1 | -1) => boolean,
  go: (by: 1 | -1) => void,
  {
    enter = true,
    keepScroll = true,
  }: { enter?: boolean; keepScroll?: boolean } = {},
) {
  const now = useRef({ can, go });
  now.current = { can, go };
  useEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    let swipe: {
      x: number;
      y: number;
      way: "" | "side" | "none";
      trail: Trail;
    } | null = null;
    let at = 0,
      stop = () => {},
      // The change still to make while the one shown slides out.
      finish: (() => void) | null = null;
    const width = () => Math.max(240, el.clientWidth);
    const parts = () =>
      [...el.children].filter(
        (one): one is HTMLElement =>
          one instanceof HTMLElement && !one.matches(OWN),
      );
    const paint = (to: number) => {
      at = to;
      for (const one of parts()) {
        one.style.transform = to ? `translate3d(${to}px, 0, 0)` : "";
        // Never fades out whole: a long drag kept going blank for a frame.
        one.style.opacity = to
          ? String(Math.max(0.3, 1 - Math.abs(to) / width()))
          : "";
      }
    };
    const settle = () => {
      stop();
      if (!at) return;
      if (motionLevel() === "full") stop = glide(at, 0, 150, paint);
      else paint(0);
    };
    const rest = () => {
      swipe = null;
      stop();
      finish?.();
      if (at) paint(0);
    };
    const turn = (by: 1 | -1) => {
      stop();
      const full = motionLevel() === "full",
        away = -by * width() * 0.35;
      finish = () => {
        finish = null;
        stop();
        const scroller = scrollerOf(el),
          top = scroller?.scrollTop ?? 0;
        // Drawn at once, so the next one never shows for a frame unmoved.
        flushSync(() => now.current.go(by));
        if (scroller && keepScroll)
          scroller.scrollTop = Math.min(
            top,
            scroller.scrollHeight - scroller.clientHeight,
          );
        if (enter) settleIn(el);
        if (full && enter) {
          paint(-away);
          // Timed from the first frame it is seen in: drawing a heavy page
          // would use up most of the way in.
          const first = requestAnimationFrame(() => {
            stop = glide(-away, 0, 190, paint);
          });
          stop = () => cancelAnimationFrame(first);
        } else paint(0);
      };
      if (full && Math.abs(at) < Math.abs(away))
        stop = glide(at, away, 90, paint, () => finish?.());
      else finish();
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return rest();
      if ((e.target as Element).closest(OWN)) return;
      finish?.();
      stop();
      const { clientX: x, clientY: y } = e.touches[0];
      swipe = {
        x: x - at,
        y,
        way: at ? "side" : "",
        trail: [[x, e.timeStamp]],
      };
    };
    const move = (e: TouchEvent) => {
      const s = swipe;
      if (!s || s.way === "none") return;
      const { clientX: x, clientY: y } = e.touches[0];
      const dx = x - s.x,
        dy = y - s.y;
      s.trail.push([x, e.timeStamp]);
      if (!s.way) {
        // Claimed from the first sideways move, or the browser scrolls.
        if (Math.abs(dx) > Math.abs(dy) && e.cancelable) e.preventDefault();
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        s.way = Math.abs(dx) > Math.abs(dy) * 1.2 ? "side" : "none";
        if (s.way === "none") return;
        settleIn(el);
      }
      if (e.cancelable) e.preventDefault();
      if (motionLevel() !== "full") return;
      paint(
        now.current.can(dx < 0 ? 1 : -1)
          ? dx
          : Math.sign(dx) * 36 * (1 - Math.exp(-Math.abs(dx) / 120)),
      );
    };
    const end = (e: TouchEvent) => {
      const s = swipe;
      swipe = null;
      if (!s || s.way !== "side") return;
      const x = e.changedTouches[0].clientX,
        dx = x - s.x,
        speed = speedOf(s.trail, x, e.timeStamp);
      const flick = Math.abs(speed) > FLICK && Math.abs(dx) > FLICK_LEAST;
      const by = dx < 0 ? 1 : -1;
      if ((flick ? speed * dx > 0 : Math.abs(dx) > 56) && now.current.can(by))
        turn(by);
      else settle();
    };
    const blur = (e: Event) => {
      if (e.type !== "blur" || e.target === window) rest();
    };
    const events = new AbortController(),
      signal = events.signal;
    el.addEventListener("touchstart", start, { signal, passive: true });
    el.addEventListener("touchmove", move, { signal, passive: false });
    el.addEventListener("touchend", end, { signal });
    el.addEventListener("touchcancel", rest, { signal });
    window.addEventListener("blur", blur, { signal });
    document.addEventListener("visibilitychange", blur, { signal });
    return () => {
      // Gone or turned off: a change still waiting is dropped, not made.
      finish = null;
      rest();
      events.abort();
    };
  }, [on, box]);
}
