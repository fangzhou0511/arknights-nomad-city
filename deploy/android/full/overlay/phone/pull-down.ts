import { useEffect } from "react";
import {
  FLICK,
  FLICK_LEAST,
  SLOP,
  backdropOf,
  glide,
  motionLevel,
  speedOf,
  type Trail,
} from "./gesture.ts";

/**
 * What may be pulled down to close it: windows that are only read. A payment,
 * an event or any other choice is not among them, nor is a role card while one
 * has to be chosen, since closing that would take the choice back.
 */
const READ_ONLY =
  ".modal.detail-window, .modal.enterprise-window, .fan-hand:not(.is-picking) .phone-card-focus";
/** A part that uses the finger itself, or a picture being looked at closely. */
const OWN_TOUCH =
  "input, textarea, select, [contenteditable=true], .pinch-zoom[data-zoomed]";

type Pull = {
  layer: HTMLElement;
  x: number;
  y: number;
  trail: Trail;
  by: number;
  active: boolean;
  back?: ReturnType<typeof backdropOf>;
};

/**
 * Pulling a window that is only read downwards closes it, its backdrop fading
 * along, the same way going back does: one layer, and the list under it where
 * it was. Text that is not at its top scrolls as ever; only a new pull, begun
 * with the text already at the top, takes the window along.
 */
export function usePullDown(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let pull: Pull | null = null,
      stop = () => {},
      quiet = 0;

    const layerAt = (node: Element) => {
      const layer = node.closest<HTMLElement>(READ_ONLY);
      if (!layer || layer === node || node.closest(OWN_TOUCH)) return null;
      const top = node.closest("dialog[open]");
      // The hand lies under every window.
      if (top ? top !== layer : document.querySelector("dialog[open]"))
        return null;
      if (layer.dataset.windowMotion === "leave") return null;
      for (let n: Element | null = node; n; n = n.parentElement) {
        if (
          n.scrollTop > 0 &&
          /auto|scroll/.test(getComputedStyle(n).overflowY)
        )
          return null;
        if (n === layer) break;
      }
      return layer;
    };
    const paint = (p: Pull, by: number) => {
      p.by = Math.max(0, by);
      if (motionLevel() !== "full") return;
      const gone = p.by / (innerHeight * 0.75);
      p.layer.style.transform = `translate3d(0, ${p.by}px, 0)`;
      if (p.layer instanceof HTMLDialogElement)
        (p.back ??= backdropOf(p.layer)).fade(gone);
      // The hand it was opened from stays, and so does the dark behind both.
      else p.layer.style.opacity = String(Math.max(0, 1 - gone));
    };
    const clear = (p: Pull) => {
      stop();
      p.layer.style.removeProperty("transform");
      p.layer.style.removeProperty("opacity");
      p.back?.clear();
    };
    const close = (p: Pull) => {
      const { layer } = p;
      const leave = () => {
        if (layer instanceof HTMLDialogElement)
          layer.dispatchEvent(new Event("cancel", { cancelable: true }));
        else
          document
            .querySelector<HTMLElement>(".fan-hand .phone-hand-dim")
            ?.click();
      };
      if (motionLevel() !== "full") {
        clear(p);
        leave();
        return;
      }
      const end = p.by + innerHeight * 0.35;
      if (layer instanceof HTMLDialogElement) {
        // The window fades by itself as it closes; here it goes on falling.
        layer.style.removeProperty("animation");
        leave();
        stop = glide(p.by, end, 100, (by) => paint(p, by));
        // Still there: it asked to stay open.
        setTimeout(
          () => layer.isConnected && layer.matches("[open]") && clear(p),
          260,
        );
      } else
        stop = glide(
          p.by,
          end,
          100,
          (by) => paint(p, by),
          () => {
            leave();
            clear(p);
          },
        );
    };
    const cancel = () => {
      const p = pull;
      pull = null;
      if (p?.active) clear(p);
    };
    const blur = (e: FocusEvent) => {
      if (e.target === window) cancel();
    };
    function start(e: TouchEvent) {
      quiet = 0;
      if (e.touches.length > 1) return cancel();
      const node = e.target;
      const layer = node instanceof Element ? layerAt(node) : null;
      if (!layer) return;
      const at = e.touches[0];
      pull = {
        layer,
        x: at.clientX,
        y: at.clientY,
        trail: [[at.clientY, e.timeStamp]],
        by: 0,
        active: false,
      };
    }
    function move(e: TouchEvent) {
      const p = pull;
      if (!p) return;
      const at = e.touches[0];
      const dy = at.clientY - p.y,
        side = Math.abs(at.clientX - p.x);
      p.trail.push([at.clientY, e.timeStamp]);
      if (!p.active) {
        if (Math.max(Math.abs(dy), side) < 3) return;
        if (dy <= side * 1.35 || !e.cancelable) {
          pull = null;
          return;
        }
      }
      // Claimed from the first move, or the browser starts scrolling.
      if (e.cancelable) e.preventDefault();
      if (!p.active && dy < SLOP) return;
      if (!p.active) {
        stop();
        p.active = true;
        // Its arrival may still be playing over the place set by hand.
        p.layer.style.animation = "none";
        for (const run of p.layer.getAnimations()) run.cancel();
      }
      paint(p, dy);
    }
    function end(e: TouchEvent) {
      const p = pull;
      if (!p) return;
      pull = null;
      if (!p.active) return;
      quiet = performance.now() + 400;
      const at = e.changedTouches[0];
      const dy = at.clientY - p.y,
        speed = speedOf(p.trail, at.clientY, e.timeStamp);
      const flick = Math.abs(speed) > FLICK && dy > FLICK_LEAST;
      if (p.layer.isConnected && (flick ? speed > 0 : dy > innerHeight * 0.26))
        return close(p);
      if (motionLevel() !== "full") return clear(p);
      stop = glide(
        p.by,
        0,
        150,
        (by) => paint(p, by),
        () => clear(p),
      );
    }
    function click(e: MouseEvent) {
      if (!e.isTrusted || performance.now() >= quiet) return;
      quiet = 0;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    const events = new AbortController();
    const opts = { capture: true, signal: events.signal };
    window.addEventListener("touchstart", start, { ...opts, passive: true });
    window.addEventListener("touchmove", move, { ...opts, passive: false });
    window.addEventListener("touchend", end, opts);
    window.addEventListener("touchcancel", cancel, opts);
    window.addEventListener("click", click, opts);
    window.addEventListener("blur", blur, opts);
    document.addEventListener("visibilitychange", cancel, opts);
    return () => {
      events.abort();
      cancel();
    };
  }, [on]);
}
