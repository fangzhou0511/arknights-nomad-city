import { useEffect, useRef, useState } from "react";

const HASH = "#maker";
let guard: (() => Promise<boolean>) | undefined;
/** Browser Back changes the hash without unloading the document. */
export function guardMakerExit(check: NonNullable<typeof guard>) {
  guard = check;
  return () => {
    if (guard === check) guard = undefined;
  };
}
/** Browser Back follows the same layering as Escape and the phone host. */
function dismissMakerLayer() {
  const desk = document.querySelector<HTMLElement>(".project-desk");
  if (!desk) return false;
  const menu = document.querySelector<HTMLElement>(".mk-menu-back");
  if (menu) {
    menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    return true;
  }
  const dialogs = [
    ...document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
  ];
  const top = document.activeElement?.closest("dialog[open]") ?? dialogs.at(-1);
  if (top instanceof HTMLDialogElement) {
    if (top.dispatchEvent(new Event("cancel", { cancelable: true })))
      top.close();
    return true;
  }
  if (desk.dataset.directory !== "drawer") return false;
  desk.querySelector<HTMLButtonElement>("header .project-toggle")?.click();
  return true;
}
/** The card workshop's desk, opened over the entry page. */
export function useMakerRoute(onLeave: () => void) {
  const [active, setActive] = useState(() => location.hash === HASH);
  const [table, setTable] = useState(false);
  const checking = useRef(false);
  useEffect(() => {
    const follow = async () => {
      // Back can fire both events for the same move. If the player stays,
      // keep the preceding page in history so Back can be tried again.
      if (checking.current) return;
      if (active && location.hash !== HASH && dismissMakerLayer()) {
        history.pushState(history.state, "", HASH);
        return;
      }
      if (location.hash !== HASH && guard) {
        checking.current = true;
        const leave = await guard();
        checking.current = false;
        if (!leave && location.hash !== HASH)
          history.pushState(history.state, "", HASH);
      }
      const on = location.hash === HASH;
      setActive((was) => {
        if (was && !on) queueMicrotask(onLeave);
        return on;
      });
      if (!on) setTable(false);
    };
    window.addEventListener("hashchange", follow);
    window.addEventListener("popstate", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
      window.removeEventListener("popstate", follow);
    };
  });
  return {
    active,
    /** Whether a card is being tried at a real table right now. */
    table: active && table,
    setTable,
    exit: () => {
      history.replaceState({}, "", `${location.pathname}${location.search}`);
      setActive(false);
      setTable(false);
      onLeave();
    },
  };
}
export const openMaker = () => {
  location.hash = HASH;
};
