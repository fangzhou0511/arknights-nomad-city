import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";

/** The pieces of the journal a match can sit in. */
const BLOCKS = ".journal-entry, .journal-heading, .journal-summary-link";

/**
 * Every place the text occurs in the journal as it is drawn, case ignored,
 * including across a name, a coloured action and the words around them.
 */
function findRanges(root: HTMLElement, query: string): Range[] {
  const needle = query.toLowerCase();
  const ranges: Range[] = [];
  for (const block of root.querySelectorAll<HTMLElement>(BLOCKS)) {
    const nodes: { node: Text; start: number }[] = [];
    let text = "";
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ node: n as Text, start: text.length });
      text += n.nodeValue ?? "";
    }
    const haystack = text.toLowerCase();
    const at = (offset: number, end: boolean) => {
      // The text node holding this offset; an end offset may close one.
      let i = nodes.length - 1;
      while (
        i > 0 &&
        (end ? nodes[i].start >= offset : nodes[i].start > offset)
      )
        i--;
      return { node: nodes[i].node, offset: offset - nodes[i].start };
    };
    for (
      let i = haystack.indexOf(needle);
      i >= 0 && needle;
      i = haystack.indexOf(needle, i + needle.length)
    ) {
      const from = at(i, false);
      const to = at(i + needle.length, true);
      const range = document.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      ranges.push(range);
    }
  }
  return ranges;
}

type Highlights = {
  set(name: string, value: unknown): void;
  delete(name: string): void;
};
const highlights = () =>
  (globalThis.CSS as unknown as { highlights?: Highlights } | undefined)
    ?.highlights;
const Highlight = (
  globalThis as unknown as {
    Highlight?: new (...ranges: Range[]) => { priority: number };
  }
).Highlight;

/**
 * Find in the journal, like a browser's find: type to mark every match,
 * then step through them with the arrows, Enter or Shift+Enter.
 */
export function JournalFind({
  container,
  query,
  onQuery,
  version,
}: {
  /** The scrolling journal the search runs over. */
  container: RefObject<HTMLElement | null>;
  query: string;
  onQuery: (query: string) => void;
  /** Changes whenever the journal's text may have changed. */
  version: string;
}) {
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(0);
  const ranges = useRef<Range[]>([]);
  const jumped = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // Bumped on every search, so the marks repaint even when the number of
  // matches stays the same.
  const [found, setFound] = useState(0);
  // The box is drawn above the journal, so on the first pass the journal
  // is not there yet: reopening the window with words still in the box
  // would find nothing. Search again once everything is in place.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const term = query.trim();

  // Find again whenever the words or the journal change.
  useLayoutEffect(() => {
    const root = container.current;
    ranges.current = root && term ? findRanges(root, term) : [];
    setCount(ranges.current.length);
    setFound((n) => n + 1);
    setCurrent((c) => Math.min(c, Math.max(0, ranges.current.length - 1)));
  }, [container, term, version, ready]);
  // A new search starts from the first match and jumps to it.
  useEffect(() => {
    setCurrent(0);
    jumped.current = false;
  }, [term]);

  // Paint every match and the current one, and bring it into view.
  useLayoutEffect(() => {
    const registry = highlights();
    const root = container.current;
    root
      ?.querySelectorAll(".is-find-current")
      .forEach((n) => n.classList.remove("is-find-current"));
    const all = ranges.current;
    const here = all[current];
    if (registry && Highlight) {
      registry.set("journal-find", new Highlight(...all));
      const mark = new Highlight(...(here ? [here] : []));
      mark.priority = 1;
      registry.set("journal-find-current", mark);
    }
    const block = (
      here?.startContainer.parentElement ?? null
    )?.closest<HTMLElement>(BLOCKS);
    block?.classList.add("is-find-current");
    if (block && root && !jumped.current) {
      jumped.current = true;
      const top =
        block.getBoundingClientRect().top -
        root.getBoundingClientRect().top +
        root.scrollTop;
      root.scrollTo({ top: Math.max(0, top - root.clientHeight / 2) });
    }
  }, [container, found, current, version]);
  // Clear the marks when the search box goes away.
  useEffect(
    () => () => {
      highlights()?.delete("journal-find");
      highlights()?.delete("journal-find-current");
    },
    [],
  );

  const step = (by: number) => {
    if (!count) return;
    jumped.current = false;
    setCurrent((c) => (c + by + count) % count);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape" && query) {
      e.preventDefault();
      e.stopPropagation();
      onQuery("");
    }
  };
  return (
    <div
      className="journal-find"
      role="search"
      data-empty={term && !count ? "true" : undefined}
    >
      <svg className="journal-find-icon" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.4 10.4 14 14" />
      </svg>
      <input
        ref={input}
        type="search"
        value={query}
        placeholder="搜索日志：玩家、设施、行动…"
        aria-label="搜索拓荒日志"
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={onKey}
      />
      {term && (
        <output aria-live="polite">
          {count ? `${current + 1}/${count}` : "无结果"}
        </output>
      )}
      {query && (
        <button
          type="button"
          className="journal-find-clear"
          aria-label="清空搜索"
          title="清空（Esc）"
          onClick={() => {
            onQuery("");
            input.current?.focus();
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" />
          </svg>
        </button>
      )}
      <span className="journal-find-divider" aria-hidden="true" />
      <button
        type="button"
        aria-label="上一个结果"
        title="上一个（Shift+Enter）"
        disabled={!count}
        onClick={() => step(-1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 10l4-4 4 4" />
        </svg>
      </button>
      <button
        type="button"
        aria-label="下一个结果"
        title="下一个（Enter）"
        disabled={!count}
        onClick={() => step(1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
    </div>
  );
}
