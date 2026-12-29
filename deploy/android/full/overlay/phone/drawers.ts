import { useEffect } from "react";
import { flushSync } from "react-dom";
import { backdropOf, FLICK, FLICK_LEAST, speedOf } from "./gesture.ts";

type Side = "players" | "journal";
type Motion = {
  side: Side;
  panel: HTMLElement;
  span: number;
  progress: number;
  /** The dark over the table; an older WebView has only the panel's shadow. */
  shade: ReturnType<typeof backdropOf> | null;
  reduced: boolean;
  calm: boolean;
};
type Drag = {
  side: Side;
  id: number;
  x: number;
  y: number;
  lastX: number;
  /** Where the finger has just been: [x, time], oldest first. */
  trail: Array<[number, number]>;
  initial: number;
  opening: boolean;
  active: boolean;
};

export function useDrawerSwipe(
  phone: boolean,
  setJournal: (open: boolean) => void,
) {
  useEffect(() => {
    if (!phone) return;
    const root = document.documentElement;
    const panelFor = (side: Side) =>
      document.querySelector<HTMLElement>(
        side === "players" ? "#phone-dashboard" : ".journal-window",
      );
    const isOpen = (side: Side) =>
      side === "players"
        ? !!panelFor(side)?.matches(":popover-open")
        : !!panelFor(side);
    const direction = (side: Side) => (side === "players" ? -1 : 1);
    const clamp = (p: number) => Math.max(0, Math.min(1, p));
    let drag: Drag | null = null,
      motion: Motion | null = null,
      frame = 0,
      suppress = 0;
    const paint = (m: Motion, p: number) => {
      m.progress = clamp(p);
      if (m.reduced || m.calm) return;
      m.panel.style.transform =
        "translate3d(" +
        (m.progress - 1) * direction(m.side) * m.span +
        "px,0,0)";
      if (m.shade) m.shade.fade(1 - m.progress);
      else if (m.side === "players")
        m.panel.style.setProperty("--drawer-shade", String(m.progress));
    };
    function prepare(side: Side, initial: number) {
      if (motion?.side === side && motion.panel.isConnected && isOpen(side))
        return motion;
      if (motion) clear(motion);
      if (!isOpen(side)) {
        if (side === "journal") flushSync(() => setJournal(true));
        else panelFor(side)?.showPopover();
      }
      const panel = panelFor(side);
      if (!panel) return null;
      panel.style.animation = "none";
      const box = panel.getBoundingClientRect();
      const span = side === "journal" ? box.right : innerWidth - box.left;
      const reduced =
        root.classList.contains("still") ||
        matchMedia("(prefers-reduced-motion: reduce)").matches;
      const calm = root.classList.contains("calm");
      motion = {
        side,
        panel,
        progress: initial,
        shade:
          side === "players" && !root.classList.contains("no-popover")
            ? backdropOf(panel)
            : null,
        span: Math.max(panel.offsetWidth, span),
        reduced,
        calm,
      };
      paint(motion, initial);
      return motion;
    }
    function clear(m: Motion) {
      cancelAnimationFrame(frame);
      frame = 0;
      m.panel.style.removeProperty("transform");
      m.panel.style.removeProperty("opacity");
      m.panel.style.removeProperty("--drawer-shade");
      m.shade?.clear();
      motion = null;
    }
    function finish(m: Motion, open: boolean) {
      // Gone before its offset is dropped, or it would show in place once more.
      if (!open) {
        if (m.side === "players") {
          if (isOpen(m.side)) m.panel.hidePopover();
        } else flushSync(() => setJournal(false));
      }
      clear(m);
      // Don't replay the CSS arrival when releasing a partially dragged sheet.
      if (!open) m.panel.style.removeProperty("animation");
    }
    function settle(m: Motion, open: boolean) {
      cancelAnimationFrame(frame);
      const from = m.progress,
        to = Number(open);
      if (m.reduced || from === to) {
        finish(m, open);
        return;
      }
      const start = performance.now();
      const step = (now: number) => {
        if (!isOpen(m.side) || !m.panel.isConnected) {
          clear(m);
          return;
        }
        const t = clamp((now - start) / (m.calm ? 95 : 155));
        if (m.calm) {
          m.panel.style.opacity = String(open ? 1 : 1 - t);
          m.shade?.fade(open ? 0 : t);
        }
        paint(m, from + (to - from) * (1 - (1 - t) ** 3));
        if (t < 1) frame = requestAnimationFrame(step);
        else finish(m, open);
      };
      frame = requestAnimationFrame(step);
    }
    function cancel() {
      const d = drag;
      drag = null;
      if (d?.active && motion) finish(motion, !d.opening);
    }
    // Other elements' blur passes here too: opening the journal takes the focus.
    function blur(e: FocusEvent) {
      if (e.target === window) cancel();
    }
    function down(e: PointerEvent) {
      suppress = 0;
      // A sheet dragged open may since have been closed by a tap beside it.
      if (!motion && !isOpen("players"))
        panelFor("players")?.style.removeProperty("animation");
      if (drag) {
        cancel();
        return;
      }
      if (
        e.pointerType === "mouse" ||
        (e.isPrimary === false && e.isTrusted) ||
        document.querySelector("dialog[open]")
      )
        return;
      const node = e.target as Element;
      if (
        !node.closest ||
        node.closest(
          "input,textarea,select,[contenteditable=true],.floating-heading,.floating-grip,.pinch-zoom-body,.phone-dashboard-heading",
        )
      )
        return;
      if (e.clientX < 16 || e.clientX > innerWidth - 16) return;
      const inside = node.closest("#phone-dashboard,.journal-window");
      let side: Side;
      if (inside) {
        side = inside.id === "phone-dashboard" ? "players" : "journal";
        for (let n = node; n && n !== inside; n = n.parentElement!) {
          if (
            n.scrollWidth > n.clientWidth + 2 &&
            /auto|scroll/.test(getComputedStyle(n).overflowX)
          )
            return;
        }
      } else if (node.closest(".phone-opponents")) side = "players";
      else if (
        node.closest(
          ".map-dock > button:not(.phone-last):not(.phone-main-action)",
        )
      )
        side = "journal";
      else return;
      if (isOpen(side === "players" ? "journal" : "players")) return;
      if (!inside && isOpen(side) && !motion) return;
      const initial =
        motion?.side === side ? motion.progress : Number(!!inside);
      drag = {
        side,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        lastX: e.clientX,
        trail: [[e.clientX, e.timeStamp]],
        opening: !inside,
        initial,
        active: false,
      };
    }
    function move(e: PointerEvent) {
      const d = drag;
      if (!d || d.id !== e.pointerId) return;
      d.lastX = e.clientX;
      d.trail.push([e.clientX, e.timeStamp]);
      const sign = direction(d.side),
        dx = (e.clientX - d.x) * sign,
        dy = Math.abs(e.clientY - d.y);
      if (!d.active) {
        if (Math.max(Math.abs(dx), dy) < 10) return;
        if (
          Math.abs(dx) < dy * 1.35 ||
          (!motion && (d.opening ? dx < 0 : dx > 0))
        ) {
          drag = null;
          return;
        }
        cancelAnimationFrame(frame);
        if (motion?.side === d.side) d.initial = motion.progress;
        if (!prepare(d.side, d.initial)) {
          drag = null;
          return;
        }
        d.active = true;
      }
      if (!motion) return;
      paint(motion, d.initial + dx / motion.span);
    }
    function up(e: PointerEvent) {
      const d = drag;
      if (!d || e.pointerId !== d.id) return;
      // WebView can coalesce a fling into just one move before release.
      if (Math.abs(e.clientX - d.lastX) > 1) move(e);
      drag = null;
      if (!d.active || !motion) return;
      suppress = performance.now() + 400;
      const dx = (e.clientX - d.x) * direction(d.side);
      const velocity =
        speedOf(d.trail, e.clientX, e.timeStamp) * direction(d.side);
      const fling = Math.abs(velocity) > FLICK && Math.abs(dx) > FLICK_LEAST;
      const open = fling
        ? velocity > 0
        : motion.progress >= (d.opening ? 1 / 3 : 2 / 3);
      settle(motion, open);
    }
    function click(e: MouseEvent) {
      const target = e.target as Element;
      const close = target.closest?.(
        ".phone-dashboard-heading button,.journal-window .floating-heading .icon-button",
      );
      // Only a finger's own click can trail a swipe; the back key sends its own.
      const trailing = e.isTrusted && performance.now() < suppress;
      if (!close && !trailing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (close && !trailing) {
        drag = null;
        const m = prepare(
          close.closest(".journal-window") ? "journal" : "players",
          1,
        );
        if (m) settle(m, false);
      }
      suppress = 0;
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
  }, [phone, setJournal]);
}
