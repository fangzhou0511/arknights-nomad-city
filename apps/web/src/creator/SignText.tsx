/**
 * A rule text with the signs of the card between its words. The text itself
 * stays in words, 「放置 2 个影响力」, as effects are read from it; only what
 * is seen here changes into signs, as soon as a phrase is complete.
 */
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import { chipsOf, type Chip } from "./face/rich.ts";
import { prepareKit } from "./face/kit.ts";
import { signImage } from "./face/sign-image.ts";

export type SignTextHandle = {
  /** The chosen stretch, or nothing for a writer who has not begun. */
  place: () => [from: number, to: number] | null;
  select: (from: number, to: number) => void;
};
/** Gives the caret room beside a sign; it is no part of the text. */
const ROOM = "\u200b";
const bare = (v: string) => v.replaceAll(ROOM, "").replaceAll("\u00a0", " ");

const STARS = "**";
/** Where bold words begin and end, their stars included. */
const boldIn = (text: string) =>
  [...text.matchAll(/\*\*[^*\n]+\*\*/g)].map(
    (m) => [m.index, m.index + m[0].length] as const,
  );
/** The stars are not seen, so the caret and the delete keys pass them. */
function hop(text: string, at: number, back: boolean) {
  for (const [from, to] of boldIn(text)) {
    if (back && (at === to || at === from + 2)) return at - 2;
    if (!back && (at === from || at === to - 2)) return at + 2;
  }
  return at;
}

function show(root: HTMLElement, text: string) {
  const all: Node[] = [];
  let out = all;
  const stars = () => {
    const el = document.createElement("span");
    el.contentEditable = "false";
    el.dataset.words = STARS;
    return el;
  };
  let at = 0;
  const bold = boldIn(text);
  /** Words up to a sign or the end, some of them bold. */
  const words = (v: string) => {
    if (v === ROOM) return void out.push(document.createTextNode(v));
    const end = at + v.length;
    while (at < end) {
      const open = bold.find(([from]) => from === at);
      const close = bold.find(([, to]) => to - 2 === at);
      if (open || close) {
        if (open) {
          const b = document.createElement("b");
          all.push(stars(), b);
          out = [];
          inner.set(b, out);
        } else {
          out = all;
          all.push(stars());
        }
        at += 2;
        continue;
      }
      const next = Math.min(
        end,
        ...bold.flatMap(([from, to]) => [from, to - 2]).filter((n) => n > at),
      );
      out.push(document.createTextNode(text.slice(at, next)));
      at = next;
    }
  };
  const inner = new Map<HTMLElement, Node[]>();
  for (const { from, to, signs, count } of chipsOf(text)) {
    words(text.slice(at, from) || ROOM);
    const chip = document.createElement("span");
    chip.className = "mk-chip";
    chip.contentEditable = "false";
    chip.dataset.words = text.slice(from, to);
    chip.title = chip.dataset.words;
    if (count) chip.append(count);
    signs.forEach((name, i) => {
      const sign = new Image();
      sign.src = signImage(name);
      sign.alt = i ? "" : chip.dataset.words!;
      sign.draggable = false;
      chip.append(sign);
    });
    out.push(chip);
    at = to;
  }
  const rest = text.slice(at);
  if (rest) words(rest);
  else if (out.length) words(ROOM);
  // A last empty line only shows with something behind it.
  if (!text || text.endsWith("\n")) all.push(document.createElement("br"));
  for (const [b, nodes] of inner) b.replaceChildren(...nodes);
  root.replaceChildren(...all);
}
/** What the browser has made of it while words were being composed. */
function take(root: Node): string {
  let out = "";
  root.childNodes.forEach((node) => {
    if (node instanceof Text) out += bare(node.data);
    else if (node instanceof HTMLElement) {
      if (node.dataset.words) out += node.dataset.words;
      else if (node.tagName !== "BR") {
        if (node.tagName === "DIV" && out) out += "\n";
        out += take(node);
      }
    }
  });
  return out;
}
/** From a place on the page to one in the text, and back. */
function offsetOf(root: HTMLElement, node: Node, offset: number): number {
  const chip = (
    node instanceof Element ? node : node.parentElement
  )?.closest<HTMLElement>("[data-words]");
  if (chip && root.contains(chip)) {
    const [from, to] = spanOf(root, chip);
    return offset ? to : from;
  }
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return take(range.cloneContents()).length;
}
function spanOf(root: HTMLElement, chip: HTMLElement): [number, number] {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEndBefore(chip);
  const from = take(range.cloneContents()).length;
  return [from, from + chip.dataset.words!.length];
}
function pointOf(root: HTMLElement, at: number): [Node, number] {
  let left = at;
  let end: [Node, number] = [root, 0];
  const nodes = [...root.childNodes].flatMap((v) =>
    v instanceof HTMLElement && v.tagName === "B" ? [...v.childNodes] : [v],
  );
  for (const node of nodes) {
    if (node instanceof Text) {
      const text = node.data;
      // Behind the sign and before what follows it are the same place.
      if (text === ROOM) {
        if (!left) return [node, 1];
        end = [node, 1];
        continue;
      }
      if (left <= text.length) return [node, left];
      left -= text.length;
      end = [node, text.length];
    } else if (node instanceof HTMLElement && node.dataset.words) {
      const n = node.dataset.words.length;
      if (left < n && left)
        return [
          node.parentNode!,
          [...node.parentNode!.childNodes].indexOf(node) + 1,
        ];
      left -= n;
    }
  }
  return end;
}

/** The sign that ends at a place. */
export const chipsWith = (text: string, to: number): Chip | undefined =>
  chipsOf(text).find((v) => v.to === to);
const NUMBER = /\d+|[一两二三四五]/;
const NUMERALS: Record<string, number> = {
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
};
/** The number a phrase has, and the phrase with another one. */
export const numberIn = (words: string): number | undefined => {
  const m = NUMBER.exec(words)?.[0];
  return m === undefined ? undefined : (NUMERALS[m] ?? Number(m));
};
export const withNumber = (words: string, n: number) =>
  words.replace(NUMBER, String(n)).replace(/(\d) *次影响力/, "$1 个影响力");

export function SignText({
  label,
  value,
  max,
  onChange,
  handle,
}: {
  label: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
  handle?: Ref<SignTextHandle>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const text = useRef(value);
  const range = useRef<[number, number] | null>(null);
  const composing = useRef(false);
  const [picked, setPicked] = useState<Chip | null>(null);
  const latest = useRef({ onChange, max });
  latest.current = { onChange, max };

  const focused = () => document.activeElement === root.current;
  /**
   * Where the writer is at this moment. The browser tells of a moved caret
   * only later, too late for a key pressed right after it.
   */
  function sync(): [number, number] | null {
    const el = root.current!;
    const now = getSelection();
    if (
      focused() &&
      !composing.current &&
      now?.anchorNode &&
      el.contains(now.anchorNode) &&
      el.contains(now.focusNode)
    ) {
      const a = offsetOf(el, now.anchorNode, now.anchorOffset);
      const b = offsetOf(el, now.focusNode!, now.focusOffset);
      range.current = [Math.min(a, b), Math.max(a, b)];
    }
    return range.current;
  }
  function select(from: number, to = from) {
    const el = root.current!;
    range.current = [from, to];
    const near = chipsOf(text.current).find(
      (v) => v.to === to && [v.from, v.to].includes(from),
    );
    const chip = near?.from === from ? near : undefined;
    if (!focused()) el.focus({ preventScroll: true });
    const node =
      chip &&
      [...el.querySelectorAll<HTMLElement>("[data-words]")].find(
        (v) => spanOf(el, v)[0] === from,
      );
    if (node) {
      const home = node.parentNode!;
      const all = [...home.childNodes].indexOf(node);
      getSelection()?.setBaseAndExtent(home, all, home, all + 1);
    } else {
      const [a, b] = [pointOf(el, from), pointOf(el, to)];
      getSelection()?.setBaseAndExtent(...a, ...b);
    }
    setPicked(near ?? null);
  }
  function write(next: string, from: number, to = from) {
    text.current = next;
    show(root.current!, next);
    select(from, to);
    latest.current.onChange(next);
  }
  useImperativeHandle(handle, () => ({
    place: () => (focused() ? sync() : null),
    select,
  }));
  useLayoutEffect(() => {
    if (composing.current) return;
    if (text.current === value && root.current!.childNodes.length) return;
    text.current = value;
    show(root.current!, value);
    const [from, to] = range.current ?? [value.length, value.length];
    if (focused())
      select(Math.min(from, value.length), Math.min(to, value.length));
  }, [value]);
  useEffect(() => {
    const el = root.current!;
    let here = true;
    // The first pictures of signs may have been taken before there were any.
    void prepareKit().then(() => {
      if (!here || composing.current) return;
      show(el, text.current);
      if (focused() && range.current) select(...range.current);
    });
    let seen = "";
    const moved = () => {
      if (!focused() || composing.current) return;
      const next = sync();
      if (!next || String(next) === seen) return;
      seen = String(next);
      setPicked(
        // The one just written, too: its number is often the next to change.
        chipsOf(text.current).find(
          (v) => v.to === next[1] && [v.from, v.to].includes(next[0]),
        ) ?? null,
      );
    };
    const put = (words: string, [from, to]: [number, number]) => {
      const old = text.current;
      const room = latest.current.max - (old.length - (to - from));
      const some = words.slice(0, Math.max(0, room));
      write(old.slice(0, from) + some + old.slice(to), from + some.length);
    };
    const here_ = () =>
      sync() ??
      ([text.current.length, text.current.length] as [number, number]);
    const before = (e: InputEvent) => {
      if (composing.current || e.inputType.includes("Composition")) return;
      if (/^history/.test(e.inputType)) return void e.preventDefault();
      if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) {
        e.preventDefault();
        put("\n", here_());
      } else if (e.inputType.startsWith("insert")) {
        if (e.data === null && !e.dataTransfer) return;
        e.preventDefault();
        put(bare(e.data ?? e.dataTransfer!.getData("text/plain")), here_());
      } else if (e.inputType.startsWith("delete")) {
        e.preventDefault();
        const [first, to_] = here_();
        if (first !== to_) return put("", [first, to_]);
        const back = !/Forward/.test(e.inputType);
        const from = hop(text.current, first, back);
        const to = from;
        const chip = chipsOf(text.current).find((v) =>
          back ? v.to === from : v.from === from,
        );
        if (chip) {
          const words = text.current.slice(chip.from, chip.to);
          const n = numberIn(words);
          // Three signs become two.
          return n && n > 1 && chip.signs.length > 1
            ? put(withNumber(words, n - 1), [chip.from, chip.to])
            : put("", [chip.from, chip.to]);
        }
        const [wide] = e.getTargetRanges();
        const [a, b] =
          wide && /Word|Line/.test(e.inputType)
            ? [
                offsetOf(el, wide.startContainer, wide.startOffset),
                offsetOf(el, wide.endContainer, wide.endOffset),
              ]
            : [from - Number(back), to + Number(!back)];
        // The last bold letter takes its stars along.
        const alone = boldIn(text.current).some(
          ([x, y]) => x + 2 === a && y - 2 === b,
        );
        const more = alone ? 2 : 0;
        put("", [
          Math.max(0, a - more),
          Math.min(text.current.length, b + more),
        ]);
      } else e.preventDefault();
    };
    const start = () => void (composing.current = true);
    const settle = () => {
      const now = getSelection();
      const next = take(el).slice(0, latest.current.max);
      const at = now?.focusNode
        ? offsetOf(el, now.focusNode, now.focusOffset)
        : next.length;
      write(next, Math.min(at, next.length));
    };
    const end = () => {
      composing.current = false;
      settle();
    };
    // Some keyboards change the text without asking first.
    const input = () => {
      if (!composing.current && take(el) !== text.current) settle();
    };
    const copy = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const [from, to] = here_();
      if (from === to) return;
      e.clipboardData?.setData("text/plain", text.current.slice(from, to));
      if (e.type === "cut") put("", [from, to]);
    };
    const paste = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const words = e.clipboardData?.getData("text/plain") ?? "";
      if (words) put(bare(words).replace(/\r\n?/g, "\n"), here_());
    };
    document.addEventListener("selectionchange", moved);
    el.addEventListener("beforeinput", before);
    el.addEventListener("input", input);
    el.addEventListener("compositionstart", start);
    el.addEventListener("compositionend", end);
    el.addEventListener("copy", copy);
    el.addEventListener("cut", copy);
    el.addEventListener("paste", paste);
    return () => {
      here = false;
      document.removeEventListener("selectionchange", moved);
      el.removeEventListener("beforeinput", before);
      el.removeEventListener("input", input);
      el.removeEventListener("compositionstart", start);
      el.removeEventListener("compositionend", end);
      el.removeEventListener("copy", copy);
      el.removeEventListener("cut", copy);
      el.removeEventListener("paste", paste);
    };
  }, []);

  const words = picked && value.slice(picked.from, picked.to);
  const n = words ? numberIn(words) : undefined;
  const turn = (by: number) => {
    const next = withNumber(words!, n! + by);
    write(
      value.slice(0, picked!.from) + next + value.slice(picked!.to),
      picked!.from,
      picked!.from + next.length,
    );
  };
  return (
    <div className="mk-signtext">
      <div
        ref={root}
        className="mk-signpage"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-text={value}
        spellCheck={false}
        onDrop={(e) => e.preventDefault()}
        onClick={(e) => {
          const chip = (e.target as HTMLElement).closest?.<HTMLElement>(
            "[data-words]",
          );
          if (chip) select(...spanOf(root.current!, chip));
        }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!step || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
          const [from, to] = sync() ?? [0, 0];
          const start = step < 0 ? from : to;
          const at = from === to ? hop(value, start, step < 0) : start;
          const chip = chipsOf(value).find((v) =>
            step < 0 ? v.to === at : v.from === at,
          );
          if (from === to && !chip && at === start) return;
          e.preventDefault();
          select(
            from !== to
              ? at
              : !chip
                ? Math.max(0, Math.min(value.length, at + step))
                : step < 0
                  ? chip.from
                  : chip.to,
          );
        }}
      />
      {n !== undefined && (
        <span
          className="mk-points"
          onMouseDown={(e) => e.preventDefault()}
          role="group"
          aria-label={`「${words}」的数量`}
        >
          {words}
          <button
            type="button"
            aria-label="数量减 1"
            disabled={n <= 1}
            onClick={(e) => turn(e.shiftKey ? Math.max(1 - n, -5) : -1)}
          >
            −
          </button>
          <b>{n}</b>
          <button
            type="button"
            aria-label="数量加 1"
            disabled={n >= 99}
            onClick={(e) => turn(e.shiftKey ? 5 : 1)}
          >
            +
          </button>
        </span>
      )}
    </div>
  );
}
