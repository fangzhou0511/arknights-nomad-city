import { useEffect } from "react";
import { flushSync } from "react-dom";
import {
  FLICK,
  FLICK_LEAST,
  SLOP,
  glide,
  motionLevel,
  speedOf,
  type MotionLevel,
  type Trail,
} from "./gesture.ts";

type Card = { el: HTMLElement; dx: number; dy: number; scale: number };
type Motion = {
  hand: HTMLElement;
  cards: Card[];
  /** What stands around the cards and comes and goes with them. */
  around: HTMLElement[];
  progress: number;
  level: MotionLevel;
};
type Drag = {
  id: number;
  x: number;
  y: number;
  lastY: number;
  trail: Trail;
  opening: boolean;
  initial: number;
  active: boolean;
};

/** How far a finger goes for the whole way, as a share of the screen. */
const TRAVEL = 0.46;
/** Pulled down from here the open hand goes back; its buttons still tap. */
const OPEN_HAND =
  ".hand-cards, .phone-hand-tools, .phone-hand-dim, .fan-confirm";

/**
 * Pulling the folded pile up spreads the hand out of it, and pulling the open
 * hand down gathers it back. Only whether the hand is open changes: the order,
 * the cards chosen and the tap that opens and closes it stay as they are.
 * Sideways belongs to the row of cards, which the browser scrolls itself.
 */
export function useHandPull(on: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    if (!on) return;
    let drag: Drag | null = null,
      motion: Motion | null = null,
      stop = () => {},
      quiet = 0;
    const handOf = () => document.querySelector<HTMLElement>(".fan-hand");
    const isOpen = (hand: HTMLElement) =>
      hand.classList.contains("is-expanded");

    /** Where the folded pile lies, also while the open hand hides it. */
    function pileOf(hand: HTMLElement) {
      const toggle = hand.querySelector<HTMLElement>(".fan-toggle")!;
      const shown = toggle.getClientRects().length > 0;
      if (!shown) {
        toggle.style.setProperty("display", "flex", "important");
        toggle.style.setProperty("visibility", "hidden");
      }
      const box = toggle.getBoundingClientRect();
      if (!shown) {
        toggle.style.removeProperty("display");
        toggle.style.removeProperty("visibility");
      }
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    function paint(m: Motion, p: number) {
      m.progress = Math.max(0, Math.min(1, p));
      if (m.level !== "full") return;
      const left = 1 - m.progress;
      for (const { el, dx, dy, scale } of m.cards) {
        el.style.transform = `translate3d(${dx * left}px, ${dy * left}px, 0) scale(${1 - (1 - scale) * left})`;
        el.style.opacity = String(Math.min(1, m.progress * 5));
      }
      for (const el of m.around) el.style.opacity = String(m.progress);
    }
    function prepare(hand: HTMLElement, initial: number) {
      if (motion?.hand === hand && hand.isConnected && isOpen(hand))
        return motion;
      if (motion) clear(motion);
      const pile = pileOf(hand);
      if (!isOpen(hand)) flushSync(() => setOpen(true));
      if (!isOpen(hand)) return null;
      const cards: Card[] = [];
      // Read every place first, then write, so nothing is laid out twice.
      for (const el of hand.querySelectorAll<HTMLElement>(".hand-slot")) {
        const box = el.getBoundingClientRect();
        if (box.right < 0 || box.left > innerWidth || !box.height) continue;
        cards.push({
          el,
          dx: pile.x - box.x - box.width / 2,
          dy: pile.y - box.y - box.height / 2,
          scale: Math.min(1, 62 / box.height),
        });
      }
      const around = [
        ...hand.querySelectorAll<HTMLElement>(
          ".phone-hand-dim, .phone-hand-tools, .fan-confirm",
        ),
      ];
      for (const { el } of cards) {
        el.style.animation = "none";
        el.style.transition = "none";
      }
      motion = {
        hand,
        cards,
        around,
        progress: initial,
        level: motionLevel(),
      };
      paint(motion, initial);
      return motion;
    }
    function clear(m: Motion) {
      stop();
      for (const { el } of m.cards)
        for (const name of ["transform", "opacity", "transition"])
          el.style.removeProperty(name);
      for (const el of m.around) el.style.removeProperty("opacity");
      m.hand.style.removeProperty("opacity");
      motion = null;
    }
    /** A card that arrives anew plays its arrival on the next opening. */
    function rest(hand: HTMLElement) {
      for (const el of hand.querySelectorAll<HTMLElement>(".hand-slot"))
        el.style.removeProperty("animation");
    }
    function finish(m: Motion, open: boolean) {
      // Folded before its places are dropped, or it would flash open again.
      if (!open && isOpen(m.hand)) flushSync(() => setOpen(false));
      clear(m);
      if (!open) rest(m.hand);
    }
    function settle(m: Motion, open: boolean) {
      stop();
      const to = Number(open);
      if (m.level === "off" || m.progress === to) return finish(m, open);
      const from = m.progress;
      stop = glide(
        from,
        to,
        m.level === "calm" ? 95 : 165,
        (p) => {
          if (!m.hand.isConnected || !isOpen(m.hand)) {
            stop();
            return clear(m);
          }
          if (m.level === "calm" && !open) m.hand.style.opacity = String(p);
          paint(m, p);
        },
        () => motion === m && finish(m, open),
      );
    }
    function cancel() {
      const d = drag;
      drag = null;
      if (d?.active && motion) finish(motion, !d.opening);
    }
    const blur = (e: FocusEvent) => {
      if (e.target === window) cancel();
    };
    function down(e: PointerEvent) {
      quiet = 0;
      if (drag) return cancel();
      const hand = handOf();
      if (
        !hand ||
        e.pointerType === "mouse" ||
        (!e.isPrimary && e.isTrusted) ||
        document.querySelector("dialog[open]") ||
        e.clientX < 16 ||
        e.clientX > innerWidth - 16 ||
        e.clientY > innerHeight - 6
      )
        return;
      const node = e.target as Element;
      if (!node.closest || !hand.contains(node)) return;
      const open = isOpen(hand);
      if (!open) rest(hand);
      if (
        open
          ? !node.closest(OPEN_HAND) ||
            hand.classList.contains("is-focused") ||
            hand.querySelector(".phone-skill-panel")
          : !node.closest(".fan-toggle")
      )
        return;
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        lastY: e.clientY,
        trail: [[e.clientY, e.timeStamp]],
        opening: !open,
        initial: motion?.progress ?? Number(open),
        active: false,
      };
    }
    function move(e: PointerEvent) {
      const d = drag;
      if (!d || d.id !== e.pointerId) return;
      d.lastY = e.clientY;
      d.trail.push([e.clientY, e.timeStamp]);
      const up = d.y - e.clientY,
        side = Math.abs(e.clientX - d.x);
      if (!d.active) {
        if (Math.max(Math.abs(up), side) < SLOP) return;
        const hand = handOf();
        if (
          !hand ||
          Math.abs(up) < side * 1.35 ||
          (!motion && (d.opening ? up < 0 : up > 0))
        ) {
          drag = null;
          return;
        }
        stop();
        if (motion) d.initial = motion.progress;
        if (!prepare(hand, d.initial)) {
          drag = null;
          return;
        }
        d.active = true;
      }
      if (motion) paint(motion, d.initial + up / (innerHeight * TRAVEL));
    }
    function up(e: PointerEvent) {
      const d = drag;
      if (!d || e.pointerId !== d.id) return;
      // WebView can coalesce a flick into just one move before release.
      if (Math.abs(e.clientY - d.lastY) > 1) move(e);
      drag = null;
      if (!d.active || !motion) return;
      quiet = performance.now() + 400;
      const speed = -speedOf(d.trail, e.clientY, e.timeStamp);
      const flick =
        Math.abs(speed) > FLICK && Math.abs(d.y - e.clientY) > FLICK_LEAST;
      settle(
        motion,
        flick ? speed > 0 : motion.progress >= (d.opening ? 1 / 3 : 2 / 3),
      );
    }
    function click(e: MouseEvent) {
      // The finger that pulled the hand has not chosen the card under it.
      if (!e.isTrusted || performance.now() >= quiet) return;
      quiet = 0;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    const events = new AbortController();
    const opts = { capture: true, signal: events.signal };
    window.addEventListener("pointerdown", down, opts);
    window.addEventListener("pointermove", move, opts);
    window.addEventListener("pointerup", up, opts);
    window.addEventListener("pointercancel", cancel, opts);
    window.addEventListener("click", click, opts);
    window.addEventListener("blur", blur, opts);
    document.addEventListener("visibilitychange", cancel, opts);
    return () => {
      events.abort();
      if (motion) clear(motion);
    };
  }, [on, setOpen]);
}
