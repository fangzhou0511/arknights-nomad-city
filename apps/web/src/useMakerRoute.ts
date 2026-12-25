import { useEffect, useState } from "react";

const HASH = "#maker";
/** The card workshop's desk, opened over the entry page. */
export function useMakerRoute(onLeave: () => void) {
  const [active, setActive] = useState(() => location.hash === HASH);
  const [table, setTable] = useState(false);
  useEffect(() => {
    const follow = () => {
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
