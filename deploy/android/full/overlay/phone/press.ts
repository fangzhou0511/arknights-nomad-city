import { useEffect } from "react";

/** What answers a finger at once: cards, and the buttons of a phone's choices. */
const PRESSABLE = [
  ".hand-card",
  "button:not([aria-disabled=true])",
  ".phone-skill-panel button",
  ".phone-card-buttons button",
  ".phone-card-others button",
  ".phone-thumb button",
  ".map-prompt button",
  ".placement-panel button",
].join(",");
/** When the mark was put on, and whether a frame has shown it since. */
let shown = true;

/**
 * Runs something that takes a while to draw. A quick tap is over before its
 * mark was ever on the screen: then the mark gets its frame first.
 */
export function afterPress(run: () => void) {
  if (shown) return run();
  requestAnimationFrame(() => setTimeout(run));
}

/** How long a tap in a list stays marked after the finger has left. */
const AFTERGLOW = 120;

/**
 * Whether it stands in something that scrolls up and down. Every scroll there
 * starts with a finger on some button, which must not light up for it.
 */
const inList = (el: HTMLElement) => {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (
      at.scrollHeight > at.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(at).overflowY)
    )
      return true;
  return false;
};

/** Further than this the finger is swiping, not choosing. */
const SWIPE = 10;

/**
 * Marks the thing under the finger with `data-pressed` from the moment it is
 * touched. Only the look of it: what a tap does is still decided by its click,
 * and a swipe, a second finger or a cancelled touch clears the mark. In a list
 * that scrolls it is put on only once the finger lifts without having moved.
 */
export function usePressFeedback(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let held: {
      el: HTMLElement;
      id: number;
      x: number;
      y: number;
      late: boolean;
    } | null = null;
    let glow = 0,
      glowing: HTMLElement | null = null;
    const fade = () => {
      clearTimeout(glow);
      glowing?.removeAttribute("data-pressed");
      glowing = null;
    };
    const clear = () => {
      held?.el.removeAttribute("data-pressed");
      held = null;
    };
    const up = (e: PointerEvent) => {
      const at = held;
      clear();
      if (!at?.late || at.id !== e.pointerId) return;
      glowing = at.el;
      glowing.setAttribute("data-pressed", "");
      glow = window.setTimeout(fade, AFTERGLOW);
    };
    const down = (e: PointerEvent) => {
      clear();
      fade();
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      // Chromium can hand a fingertip to the neighbouring button, so ask what
      // is really under it (see the same note in RoleHand).
      const el = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLButtonElement>(PRESSABLE);
      if (!el || el.disabled || el.matches(":disabled,[aria-disabled=true]"))
        return;
      const late = inList(el);
      held = { el, id: e.pointerId, x: e.clientX, y: e.clientY, late };
      if (late) return;
      el.setAttribute("data-pressed", "");
      shown = false;
      requestAnimationFrame(() => setTimeout(() => (shown = true)));
    };
    const move = (e: PointerEvent) => {
      if (
        held?.id === e.pointerId &&
        (Math.hypot(e.clientX - held.x, e.clientY - held.y) > SWIPE ||
          !held.el.contains(document.elementFromPoint(e.clientX, e.clientY)))
      )
        clear();
    };
    const options = { capture: true, passive: true } as const;
    const ends = ["pointercancel", "blur"] as const;
    window.addEventListener("pointerdown", down, options);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", up, options);
    for (const type of ends) window.addEventListener(type, clear, options);
    document.addEventListener("visibilitychange", clear);
    return () => {
      clear();
      fade();
      window.removeEventListener("pointerdown", down, options);
      window.removeEventListener("pointermove", move, options);
      window.removeEventListener("pointerup", up, options);
      for (const type of ends) window.removeEventListener(type, clear, options);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [on]);
}
