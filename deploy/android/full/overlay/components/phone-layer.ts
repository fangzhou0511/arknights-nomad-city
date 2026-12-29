import { useEffect, useLayoutEffect, type RefObject } from "react";

/**
 * Whether a press landed in a window lying over `box`: an enlarged card, a
 * card's full text. Such a press belongs to that window, so `box`, which
 * closes when pressed beside, stays open under it. Closing a window always
 * leads back to the one it was opened from.
 */
export function pressedOver(target: EventTarget | null, box: Element | null) {
  const above = target instanceof Element && target.closest("dialog[open]");
  return !!above && !above.contains(box);
}

/**
 * The phone's sheets (`data-sheet`) are manual popovers: the browser closes an
 * automatic one as soon as any window opens over it, and closing that window
 * would then lead to the bare table. Tapping beside a sheet is judged here.
 */
const openSheets = () =>
  [...document.querySelectorAll<HTMLElement>("[data-sheet]")].filter((el) =>
    el.matches(":popover-open"),
  );
export const closeSheets = () =>
  openSheets().forEach((sheet) => sheet.hidePopover());

export function useSheets(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let beside: HTMLElement[] = [];
    const missed = (e: Event) => {
      const at = e.target as Element;
      const opens = at.closest?.("[popovertarget]");
      return openSheets().filter(
        (sheet) =>
          !sheet.contains(at) &&
          !pressedOver(at, sheet) &&
          opens?.getAttribute("popovertarget") !== sheet.id,
      );
    };
    const down = (e: PointerEvent) => {
      if (e.isPrimary) beside = missed(e);
    };
    // Like the browser's own: a press and its release, both beside the sheet.
    const up = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      for (const sheet of missed(e))
        if (beside.includes(sheet)) sheet.hidePopover();
      beside = [];
    };
    const cancel = () => (beside = []);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]"))
        closeSheets();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", key);
    };
  }, [on]);
}

/**
 * On a phone the seats are a sheet in the browser's top layer, and whatever
 * is drawn under it is dimmed by its backdrop. A card opened from that sheet
 * goes into the top layer as well; kept inside the sheet, so touching the
 * card does not count as a touch outside, which would close the sheet.
 */
const onPhone = () =>
  document.documentElement.classList.contains("phone-device");

export const layerRoot = () =>
  (onPhone() &&
    "popover" in HTMLElement.prototype &&
    document.querySelector("#phone-dashboard:popover-open")) ||
  document.body;

/** Where room for the card ends: the sheet itself, not the tag tapped in it. */
export const layerEdge = (anchor: DOMRect) => {
  const root = layerRoot();
  return root === document.body
    ? anchor.left
    : root.getBoundingClientRect().left + 4;
};

export const layerProps = () =>
  onPhone() ? ({ popover: "manual" } as const) : {};

export function useTopLayer(box: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el?.hasAttribute("popover")) return;
    el.showPopover?.();
    return () => {
      if (el.isConnected) el.hidePopover?.();
    };
  }, []);
}
