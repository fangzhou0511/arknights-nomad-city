import { useLayoutEffect, useRef, useState } from "react";
import { SLOP } from "./gesture.ts";

/**
 * Building by hand: a card is dragged from the supply to a cell, and once it
 * lies in one, from there to another. Nothing is sent; dropping only chooses.
 */
export function useBuildDrag(
  enabled: boolean,
  revision: number,
  drop: (id: string, cell: string, moved: boolean) => void,
) {
  const root = useRef<HTMLDivElement>(null),
    commit = useRef(drop);
  commit.current = drop;
  const [preview, set] = useState<{
    id: string;
    cell: string;
    /** The cell it is being moved out of; empty for a card of the supply. */
    from: string;
  } | null>(null);
  const restore = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!preview && restore.current !== null) {
      const steps = root.current?.querySelector(".build-steps");
      if (steps) steps.scrollTop = restore.current;
      restore.current = null;
    }
  }, [preview]);
  useLayoutEffect(() => {
    const box = root.current;
    if (!enabled || !box) return;
    const steps = box.querySelector<HTMLElement>(".build-steps")!;
    let start: PointerEvent | null = null,
      card: HTMLElement | null = null,
      ghost: HTMLImageElement | null = null,
      hover = "",
      id = "",
      from = "",
      scroll = 0;
    let suppress = false;
    const ac = new AbortController(),
      opts = { signal: ac.signal, capture: true };
    // Only scroll when the finger deliberately dwells on a clipped edge.
    let edgeTimer = 0, edge = 0;
    const watchEdge = (e?: PointerEvent) => {
      const bounds = steps.getBoundingClientRect();
      const grid = steps.querySelector(".build-city-grid")?.getBoundingClientRect();
      const next = !e || !grid || e.clientX < bounds.left || e.clientX > bounds.right
        ? 0
        : e.clientY < bounds.top + 18 && grid.top < bounds.top
          ? -1
          : e.clientY > bounds.bottom - 18 && grid.bottom > bounds.bottom
            ? 1
            : 0;
      if (next === edge) return;
      clearTimeout(edgeTimer);
      edge = next;
      if (edge && grid && e) {
        edgeTimer = window.setTimeout(() => {
          if (!ghost) return;
          steps.scrollTop += edge < 0 ? grid.top - bounds.top : grid.bottom - bounds.bottom;
          hover = target(e);
          set({ id, cell: hover, from });
        }, 260);
      }
    };
    const target = (e: PointerEvent) => {
      const node = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>("[data-drop]:enabled");
      return node && steps.contains(node) ? node.dataset.drop! : "";
    };
    function end(e?: PointerEvent) {
      watchEdge();
      if (ghost) {
        suppress = true;
        const cell = e ? target(e) : "";
        if (cell && cell !== from) commit.current(id, cell, !!from);
        else restore.current = scroll;
        ghost.remove();
        ghost = null;
        set(null);
      }
      start = null;
      card = null;
      hover = "";
    }
    const cancel = () => end();
    window.addEventListener(
      "click",
      (e) => {
        if (suppress && e.detail) {
          e.preventDefault();
          e.stopImmediatePropagation();
          suppress = false;
        }
      },
      opts,
    );
    window.addEventListener(
      "pointerdown",
      (e) => {
        suppress = false;
        if (start || !e.isPrimary) {
          cancel();
          return;
        }
        if (e.button || Math.min(e.clientX, innerWidth - e.clientX) < 18)
          return;
        const button = (e.target as Element).closest<HTMLElement>(
          "[data-build-id]:enabled, [data-moving]:enabled",
        );
        if (button && box.contains(button)) {
          start = e;
          card = button;
          from = button.dataset.moving ? button.dataset.drop! : "";
          id = button.dataset.moving ?? button.dataset.buildId!;
        }
      },
      opts,
    );
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!start || !card || e.pointerId !== start.pointerId) return;
        if (!ghost) {
          const face = (
            card.querySelector("img") ??
            box.querySelector(`[data-build-id="${CSS.escape(id)}"] img`)
          )?.cloneNode() as HTMLImageElement | undefined;
          if (!face) return cancel();
          const x = e.clientX - start.clientX,
            y = Math.abs(e.clientY - start.clientY);
          if (Math.hypot(x, y) <= SLOP) return;
          // In the supply up and down is scrolling; in the city it is moving.
          if (!from && x <= y) {
            cancel();
            return;
          }
          card.setPointerCapture(e.pointerId);
          scroll = steps.scrollTop;

          ghost = face;
          ghost.className = "build-ghost";
          (box.closest("dialog") ?? document.body).append(ghost);
          set({ id, cell: "", from });
        }
        e.preventDefault();
        ghost.style.transform =
          "translate3d(" +
          // Right under the finger: beside it, it seemed to lie in the cell next
          // to the one it would drop into.
          (e.clientX - 21) +
          "px," +
          (e.clientY - 28) +
          "px,0) rotate(-6deg)";
        watchEdge(e);
        const cell = target(e);
        if (cell !== hover) {
          hover = cell;
          set({ id, cell, from });
        }
      },
      { ...opts, passive: false },
    );
    window.addEventListener(
      "pointerup",
      (e) => {
        if (start?.pointerId === e.pointerId) end(e);
      },
      opts,
    );
    window.addEventListener("pointercancel", cancel, opts);
    window.addEventListener("blur", cancel, opts);
    document.addEventListener("visibilitychange", cancel, opts);
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") cancel();
      },
      opts,
    );
    return () => {
      ac.abort();
      cancel();
    };
  }, [enabled, revision]);
  return { root, preview };
}
