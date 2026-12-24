import { useLayoutEffect, useRef, useState } from "react";

/** How far the mouse must travel before a press becomes a drag. */
const SLOP = 6;

/**
 * Building with the mouse: a card is dragged from the supply to a cell, and
 * once it lies in one, from there to another. Nothing is sent; dropping only
 * chooses. Touch keeps its scrolling and picks by tapping.
 */
export function useBuildDrag(
  enabled: boolean,
  drop: (id: string, cell: string, moved: boolean) => void,
) {
  const root = useRef<HTMLDivElement>(null);
  const commit = useRef(drop);
  commit.current = drop;
  const [preview, setPreview] = useState<{
    id: string;
    cell: string;
    /** The cell it is being moved out of; empty for a card of the supply. */
    from: string;
  } | null>(null);
  useLayoutEffect(() => {
    const box = root.current;
    if (!enabled || !box) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    let start: { x: number; y: number; card: HTMLElement } | null = null;
    let ghost: HTMLImageElement | null = null;
    let id = "";
    let from = "";
    let hover = "";
    let suppressClick = false;
    const cellUnder = (event: PointerEvent) => {
      const cell = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-drop]:enabled");
      return cell && box.contains(cell) ? cell.dataset.drop! : "";
    };
    const end = (cell = "") => {
      if (ghost) {
        ghost.remove();
        ghost = null;
        suppressClick = true;
        setPreview(null);
        if (cell && cell !== from) commit.current(id, cell, !!from);
      }
      start = null;
      hover = "";
    };
    const follow = (event: PointerEvent) => {
      // A window put in place with a transform counts from its own corner.
      ghost!.style.transform = "none";
      const origin = ghost!.getBoundingClientRect();
      ghost!.style.transform = `translate(${event.clientX - origin.x}px, ${event.clientY - origin.y}px) translate(-50%, -50%) rotate(-4deg)`;
    };
    window.addEventListener(
      "pointerdown",
      (event) => {
        suppressClick = false;
        if (event.pointerType !== "mouse" || event.button) return;
        const card = (event.target as Element).closest<HTMLElement>(
          "[data-build-id]:enabled, [data-moving]:enabled",
        );
        if (!card || !box.contains(card)) return;
        start = { x: event.clientX, y: event.clientY, card };
        from = card.dataset.moving ? card.dataset.drop! : "";
        id = card.dataset.moving ?? card.dataset.buildId!;
      },
      options,
    );
    window.addEventListener(
      "pointermove",
      (event) => {
        if (!start) return;
        // Let go outside the window: nothing says so until the mouse is back.
        if (!event.buttons) return end();
        if (!ghost) {
          const far = Math.hypot(
            event.clientX - start.x,
            event.clientY - start.y,
          );
          const face =
            start.card.querySelector("img") ??
            box.querySelector(`[data-build-id="${CSS.escape(id)}"] img`);
          if (far < SLOP || !face) return;
          ghost = face.cloneNode() as HTMLImageElement;
          ghost.className = "build-ghost";
          (box.closest("dialog") ?? document.body).append(ghost);
          setPreview({ id, cell: "", from });
        }
        event.preventDefault();
        follow(event);
        const cell = cellUnder(event);
        if (cell === hover) return;
        hover = cell;
        setPreview({ id, cell, from });
      },
      options,
    );
    window.addEventListener(
      "pointerup",
      (event) => end(ghost ? cellUnder(event) : ""),
      options,
    );
    window.addEventListener("pointercancel", () => end(), options);
    // Capturing, so it also hears every element that loses the focus.
    window.addEventListener(
      "blur",
      (event) => event.target === window && end(),
      options,
    );
    // The browser's own picture dragging would take the mouse away.
    box.addEventListener("dragstart", (e) => e.preventDefault(), options);
    window.addEventListener(
      "click",
      (event) => {
        if (!suppressClick) return;
        suppressClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      options,
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !ghost) return;
        // Escape gives up the drag, not the window.
        event.preventDefault();
        event.stopImmediatePropagation();
        end();
      },
      options,
    );
    return () => {
      controller.abort();
      ghost?.remove();
      setPreview(null);
    };
  }, [enabled]);
  return { root, preview };
}
