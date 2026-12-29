import { useLayoutEffect, useRef, type RefObject } from "react";

// Only view state belongs here. The block editor owns block folding, and
// explicit jumps (from a check or search) always outrank remembered offsets.
type View = {
  scroll: Record<string, [number, number]>;
  details: Record<string, boolean>;
};
const panes = [
  ".mk-forms",
  ".mk-preview",
  ".mk-stack",
  ".mk-one",
  "aside.mk-pane",
  "details.mk-pane > div",
  ".mk-map-side",
  ".mk-map-main",
  ".mk-tabs",
  ".mk-hand",
];
const folds =
  "details.mk-section,details.mk-pane,details.mk-map-more,details[data-quest-index],.project-systems [data-project] > details";

function restore(root: HTMLElement, view?: View) {
  if (!view) return;
  for (const [name, detail] of sections(root)) {
    const value = view.details?.[name];
    if (typeof value === "boolean") detail.open = value;
  }
  for (const name of panes) {
    const target = root.querySelector<HTMLElement>(name);
    const coords =
      view.scroll?.[name] ??
      (name === ".mk-forms" || name === ".mk-one" ? [0, 0] : undefined);
    if (target && Array.isArray(coords) && coords.every(Number.isFinite)) {
      target.scrollLeft = coords[0];
      target.scrollTop = coords[1];
    }
  }
}

function sections(root: HTMLElement) {
  const next = new Map<string, number>();
  return Array.from(root.querySelectorAll<HTMLDetailsElement>(folds), (d) => {
    const title =
      d.dataset.project ??
      d.dataset.questIndex ??
      d.closest<HTMLElement>("[data-project]")?.dataset.project ??
      d.querySelector("summary b")?.textContent ??
      d.className;
    const i = next.get(title) ?? 0;
    next.set(title, i + 1);
    return [title + "#" + i, d] as const;
  });
}

function read(key: string): Map<string, View> {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    return new Map(Object.entries<View>(data).slice(0, 24));
  } catch {
    return new Map();
  }
}

export function usePagePositions(
  storage: string,
  root: RefObject<HTMLElement | null>,
  page: string,
  locating: boolean,
  valid: string[],
  fail: (failed: boolean) => void,
) {
  const key = storage + ":positions";
  const memory = useRef<Map<string, View> | null>(null);
  useLayoutEffect(() => {
    const views = (memory.current ??= read(key));
    const count = views.size;
    for (const id of views.keys()) if (!valid.includes(id)) views.delete(id);
    if (views.size !== count) {
      try {
        localStorage.setItem(key, JSON.stringify(Object.fromEntries(views)));
      } catch {
        fail(true);
      }
    }
  }, [key, valid]);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node || !page) return;
    const views = memory.current!;
    const view: View = views.get(page) ?? { scroll: {}, details: {} };
    // A malformed entry from an older browser profile should be harmless.
    const scroll = { ...view.scroll };
    const details = { ...view.details };
    if (!locating) restore(node, { scroll, details });
    let timer: number | undefined;
    function flush() {
      if (timer === undefined) return;
      window.clearTimeout(timer);
      timer = undefined;
      try {
        localStorage.setItem(key, JSON.stringify(Object.fromEntries(views)));
      } catch {
        fail(true);
      }
    }
    function mark(event: Event) {
      const el = event.target;
      if (!(el instanceof HTMLElement) || el.closest("dialog")) return;
      if (event.type === "scroll") {
        const name = panes.find((p) => el.matches(p));
        if (!name) return;
        scroll[name] = [el.scrollLeft, el.scrollTop];
      } else {
        if (!el.matches(folds)) return;
        for (const [name, d] of sections(node!)) details[name] = d.open;
      }
      views.set(page, { scroll, details });
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    }
    node.addEventListener("scroll", mark, true);
    node.addEventListener("toggle", mark, true);
    window.addEventListener("pagehide", flush);
    return () => {
      node.removeEventListener("scroll", mark, true);
      node.removeEventListener("toggle", mark, true);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [page, key, root]);
}
