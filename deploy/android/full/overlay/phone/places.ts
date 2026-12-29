import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Where the player was reading, for as long as the page and the game last:
 * nothing here is written to the device. A place is an object of the list (an
 * entry, an operative, a level) and how far it stood from the edge, so it is
 * found again after the list has changed; the plain offset is the fallback.
 */
type Place = {
  top: number;
  left: number;
  /** The object at the edge, and its distance from it. */
  id?: string;
  by?: number;
  /** Every object of the list then, to find the nearest one left. */
  ids?: string[];
};
export type Camera = { zoom: number; fx: number; fy: number };

let game = "";
const places = new Map<string, Place>();
const kept = new Map<string, unknown>();

/** Another room, or the same room dealt anew, starts with no places. */
export function enterGame(id: string) {
  if (id === game) return;
  game = id;
  places.clear();
  kept.clear();
}

const ITEMS = [
  "[data-seq]",
  "[data-role]",
  "[data-place]",
  ".action-row",
  ".build-card",
  ".blueprint-card",
  ".enterprise-step",
  "article",
  "li",
  "tr",
].join(",");
/** Only the outermost objects, or a name inside one would be taken for it. */
const itemsOf = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(ITEMS)].filter((el) => {
    const outer = el.parentElement?.closest(ITEMS);
    return !(outer && box.contains(outer)) && el.getClientRects().length > 0;
  });
const nameOf = (el: HTMLElement) =>
  el.dataset.seq ??
  el.dataset.role ??
  el.dataset.place ??
  el.querySelector("[aria-label]")?.getAttribute("aria-label") ??
  el.textContent!.trim().slice(0, 40);
/** Names in order, the second of the same name told apart from the first. */
function named(items: HTMLElement[]) {
  const seen = new Map<string, number>();
  return items.map((el) => {
    const name = nameOf(el),
      n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    return n ? `${name}#${n}` : name;
  });
}
const sideways = (box: HTMLElement) =>
  box.scrollWidth > box.clientWidth + 2 &&
  /auto|scroll/.test(getComputedStyle(box).overflowX);

/** Notes the object standing at the edge of the list. */
function anchor(key: string, box: HTMLElement) {
  const place = places.get(key);
  if (!place || !box.isConnected || !box.clientHeight) return;
  // Scrolled on since: that place is still to come.
  if (box.scrollTop !== place.top || box.scrollLeft !== place.left) return;
  const items = itemsOf(box),
    ids = named(items),
    edge = box.getBoundingClientRect(),
    across = sideways(box);
  let best = -1,
    gap = Infinity;
  items.forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const by = across ? r.left - edge.left : r.top - edge.top;
    if (Math.abs(by) < Math.abs(gap)) [best, gap] = [i, by];
  });
  if (best >= 0) Object.assign(place, { id: ids[best], by: gap, ids });
}
const pending = new Map<string, HTMLElement>();
let timer = 0;
function flush() {
  clearTimeout(timer);
  timer = 0;
  for (const [key, box] of pending) anchor(key, box);
  pending.clear();
}
export function notePlace(key: string, box: HTMLElement) {
  if (!game) return;
  places.set(key, { top: box.scrollTop, left: box.scrollLeft });
  pending.set(key, box);
  clearTimeout(timer);
  timer = window.setTimeout(flush, 90);
}
export const hasPlace = (key: string) => places.has(key);
export const forgetPlace = (key: string) => {
  places.delete(key);
  pending.delete(key);
};

/** One pass: the object back to where it stood, or the nearest one left. */
function putBack(place: Place, box: HTMLElement) {
  const across = sideways(box);
  if (place.id && place.ids) {
    const items = itemsOf(box),
      ids = named(items);
    let at = ids.indexOf(place.id);
    if (at < 0) {
      const was = place.ids.indexOf(place.id);
      for (let d = 1; at < 0 && d < place.ids.length; d++)
        at = Math.max(
          ids.indexOf(place.ids[was + d] ?? "\n"),
          ids.indexOf(place.ids[was - d] ?? "\n"),
        );
    }
    if (at >= 0) {
      const edge = box.getBoundingClientRect(),
        r = items[at].getBoundingClientRect();
      if (across) box.scrollLeft += r.left - edge.left - place.by!;
      else box.scrollTop += r.top - edge.top - place.by!;
      return;
    }
  }
  box.scrollTop = place.top;
  box.scrollLeft = place.left;
}
/**
 * Back to the place noted under `key`, kept there while the pictures above it
 * are still loading, until the player touches the list.
 */
export function restorePlace(key: string, box: HTMLElement) {
  flush();
  const noted = places.get(key);
  if (!noted) return false;
  // The scrolling done here must not be taken for the player's own.
  const place = { ...noted };
  const put = () => {
    // Closed meanwhile: it has no size left to go by.
    if (!box.isConnected || !box.clientHeight) return stop();
    putBack(place, box);
    places.set(key, place);
    place.top = box.scrollTop;
    place.left = box.scrollLeft;
    pending.delete(key);
  };
  const ends = new AbortController();
  const watch = new ResizeObserver(() => !ends.signal.aborted && put());
  function stop() {
    ends.abort();
    watch.disconnect();
  }
  put();
  for (const el of [box, ...box.children]) watch.observe(el);
  for (const type of ["touchstart", "pointerdown", "wheel", "keydown"])
    window.addEventListener(type, stop, {
      capture: true,
      passive: true,
      signal: ends.signal,
    });
  setTimeout(stop, 1500);
  return true;
}

/** Like useState, but the last choice is there again when the window is. */
export function useKept<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() =>
    kept.has(key) ? (kept.get(key) as T) : initial,
  );
  const set = (next: T) => {
    if (game) kept.set(key, next);
    setValue(next);
  };
  return [value, set] as const;
}
export const keepCamera = (at: Camera) => game && kept.set("camera", at);
export const keptCamera = () => kept.get("camera") as Camera | undefined;

/** Windows one goes back to; a notice or a single card opens at its top. */
const WINDOWS =
  ".modal[open]:not(.detail-window, .receipt-window, .event-window), .fan-hand.is-expanded";

/**
 * Keeps the places of every list in the windows of a game. `step` is the
 * choice being made: the lists of one choice say nothing about the next.
 */
export function usePlaces({
  on,
  room,
  revision,
  step,
  open,
}: {
  on: boolean;
  room: string;
  revision: number;
  step: string;
  /** Changes with the windows that are open. */
  open: string;
}) {
  const last = useRef({ room: "", revision: 0, deal: 0 });
  // Before any list of the new game is drawn.
  if (on) {
    const { current: was } = last;
    if (was.room !== room || revision < was.revision) was.deal++;
    Object.assign(was, { room, revision });
    enterGame(`${room}|${was.deal}`);
  }
  const now = useRef(step);
  now.current = step;
  const nameLayer = (layer: HTMLElement) => {
    const hand = layer.matches(".fan-hand");
    const bound = hand
      ? layer.matches(".is-picking")
      : layer.matches(".interaction-window");
    const name = hand
      ? "hand"
      : (layer.querySelector("h2")?.textContent ?? layer.className);
    return `${bound ? now.current : ""}|${name}|`;
  };
  const key = (box: HTMLElement) => {
    const layer = box.closest<HTMLElement>(WINDOWS),
      kind = box.classList[0];
    if (!layer || !kind) return null;
    const nth = [...layer.getElementsByClassName(kind)].indexOf(box);
    return `${nameLayer(layer)}${kind}|${nth}`;
  };
  const keyOf = useRef(key);
  keyOf.current = key;
  useEffect(() => {
    if (!on) return;
    const scrolled = (e: Event) => {
      const box = e.target;
      if (!(box instanceof HTMLElement)) return;
      const at = keyOf.current(box);
      if (!at) return;
      const known = places.get(at);
      // The echo of putting it back.
      if (known?.top === box.scrollTop && known.left === box.scrollLeft) return;
      notePlace(at, box);
    };
    document.addEventListener("scroll", scrolled, {
      capture: true,
      passive: true,
    });
    // A press may close the window before the scrolling has come to rest.
    document.addEventListener("pointerdown", flush, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener("scroll", scrolled, true);
      document.removeEventListener("pointerdown", flush, true);
    };
  }, [on]);
  useLayoutEffect(() => {
    if (!on) return;
    for (const layer of document.querySelectorAll<HTMLElement>(WINDOWS)) {
      const name = nameLayer(layer);
      for (const [at, place] of places) {
        if (!at.startsWith(name) || !(place.top || place.left)) continue;
        const [kind, nth] = at.slice(name.length).split("|");
        const box = layer.getElementsByClassName(kind)[Number(nth)];
        // Only a list just drawn stands at its beginning with a place to go.
        if (box instanceof HTMLElement && !box.scrollTop && !box.scrollLeft)
          restorePlace(at, box);
      }
    }
  }, [on, open, step, revision]);
}
