/** The words of a card face, laid out as in any text editor. */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ALIGNS,
  BOXES,
  FACE_WORDS,
  FONTS,
  GAPS,
  readFace,
  SIZES,
  writeFace,
  type Align,
  type BoxKind,
  type FaceText,
  type Font,
  type Look,
} from "../../../../packages/shared/face-text.ts";
import {
  atomsIn,
  breakLine,
  chunks,
  common,
  empty,
  inside,
  lengthOf,
  lookAt,
  ordered,
  replace,
  restyle,
  setLines,
  tidy,
  whole,
  type Range,
  type Spot,
} from "./face-doc.ts";
import { prepareKit } from "./face/kit.ts";
import { FACES, isSign, SIGNS, TAGS } from "./face/rich.ts";
import { signImage } from "./face/sign-image.ts";
import { Sign } from "./Sign.tsx";

const read = (source: string) => readFace(source, isSign);
const COLORS = [
  ["#9d2c27", "红"],
  ["#c0651a", "橙"],
  ["#a8791c", "金"],
  ["#5d7a35", "绿"],
  ["#33608f", "蓝"],
  ["#6d4a8f", "紫"],
  ["#7d7671", "灰"],
  ["#f6efe2", "白"],
] as const;
const MARKS = [
  ["#f4dc8c", "黄"],
  ["#efc3b4", "红"],
  ["#cddbab", "绿"],
  ["#c0d7e6", "蓝"],
  ["#d8d0c2", "灰"],
  ["#2b2620", "黑"],
] as const;

/** The box as it stands, line by line. */
function show(root: HTMLElement, { gap, lines }: FaceText) {
  root.style.lineHeight = String(1.7 * ((gap ?? 100) / 100));
  root.replaceChildren(
    ...lines.map(({ align, box, atoms }, i) => {
      const line = document.createElement("div");
      if (align) line.dataset.align = align;
      if (box) {
        line.dataset.box = box;
        if (lines[i - 1]?.box !== box) line.dataset.first = "";
        if (lines[i + 1]?.box !== box) line.dataset.last = "";
      }
      for (const { look, atoms: some } of chunks(atoms)) {
        const run = document.createElement("span");
        run.dataset.look = JSON.stringify(look);
        run.style.cssText = styleOf(look);
        let text = "";
        const flush = () => {
          if (text) run.append(text);
          text = "";
        };
        for (const atom of some) {
          if ("text" in atom) {
            text += atom.text;
            continue;
          }
          flush();
          const sign = new Image();
          sign.dataset.sign = atom.sign;
          sign.alt = `[${atom.sign}]`;
          sign.draggable = false;
          sign.src = signImage(atom.sign);
          run.append(sign);
        }
        flush();
        line.append(run);
      }
      // An empty line, and one that ends in a sign, need room for the caret.
      if (!atoms.length) line.append(document.createElement("br"));
      return line;
    }),
  );
}
const styleOf = (look: Look) =>
  [
    look.font && `font-family:${FACES[look.font]}`,
    look.size && `font-size:${look.size}%`,
    look.color && `color:${look.color}`,
    look.mark && `background:${look.mark}`,
    look.italic && "font-style:italic",
    look.underline && "text-decoration:underline",
    look.bold && "font-weight:700",
  ]
    .filter(Boolean)
    .join(";");
const lookOf = (node: Node, root: HTMLElement): Look => {
  const at = (
    node instanceof Element ? node : node.parentElement
  )?.closest<HTMLElement>("[data-look]");
  return at && root.contains(at) ? JSON.parse(at.dataset.look!) : {};
};
/** What the browser has made of the box, whatever it did to it. */
function take(root: HTMLElement, gap?: number): FaceText {
  const doc: FaceText = { ...(gap ? { gap } : {}), lines: [] };
  let line: FaceText["lines"][number] | undefined;
  const start = (from?: HTMLElement) => {
    const { align, box } = from?.dataset ?? {};
    line = {
      ...(align ? { align: align as Align } : {}),
      ...(box ? { box: box as BoxKind } : {}),
      atoms: [],
    };
    doc.lines.push(line);
  };
  const walk = (node: Node) => {
    if (node instanceof HTMLImageElement && node.dataset.sign) {
      if (!line) start();
      line!.atoms.push({ sign: node.dataset.sign, look: lookOf(node, root) });
    } else if (node instanceof Text) {
      if (!line) start();
      const look = lookOf(node, root);
      for (const text of node.data.replace(/\u00a0/g, " ").split(""))
        if (text === "\n") start();
        else line!.atoms.push({ text, look });
    } else if (node instanceof HTMLElement) {
      const block = node.tagName === "DIV" || node.tagName === "P";
      if (block) start(node);
      node.childNodes.forEach(walk);
      if (block) line = undefined;
    }
  };
  root.childNodes.forEach(walk);
  if (!doc.lines.length) start();
  return doc;
}
/** From a place on the page to one in the text, and back. */
function spotOf(root: HTMLElement, node: Node, offset: number): Spot {
  const lines = [...root.children];
  if (node === root) {
    if (offset < lines.length) return [offset, 0];
    const last = Math.max(0, lines.length - 1);
    return [last, lines[last] ? sizeOf(lines[last]) : 0];
  }
  const i = lines.findIndex((v) => v.contains(node));
  if (i < 0) return [0, 0];
  const range = document.createRange();
  range.setStart(lines[i], 0);
  range.setEnd(node, offset);
  return [i, sizeOf(range.cloneContents())];
}
const sizeOf = (node: Element | DocumentFragment) =>
  (node.textContent?.length ?? 0) +
  node.querySelectorAll("img[data-sign]").length;
function pointOf(root: HTMLElement, [line, at]: Spot): [Node, number] {
  const el = root.children[line] ?? root;
  let left = at;
  const walker = document.createTreeWalker(
    el,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  let end: [Node, number] = [el, 0];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      if (left <= node.length) return [node, left];
      left -= node.length;
      end = [node, node.length];
    } else if (node instanceof HTMLImageElement) {
      const n = [...node.parentNode!.childNodes].indexOf(node);
      if (!left) return [node.parentNode!, n];
      left--;
      end = [node.parentNode!, n + 1];
    }
  }
  return end;
}

type Step = { text: string; range: Range };
export function RichText({
  label,
  value,
  onChange,
  tint,
  slim,
}: {
  label: string;
  value: string;
  /** Only the text, where there is no room for the buttons. */
  slim?: boolean;
  onChange: (v: string) => void;
  /** The colour of the card, offered among the others. */
  tint?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const doc = useRef<FaceText>(read(value));
  const range = useRef<Range>(whole(doc.current));
  /** Whether a place has been chosen at all; until then all of it is meant. */
  const chosen = useRef(false);
  const sent = useRef(value);
  /** What the next letters look like, when that was chosen beforehand. */
  const next = useRef<Look | undefined>(undefined);
  const typing = useRef<Look>({});
  const composing = useRef(false);
  const past = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  const typed = useRef(0);
  const [, refresh] = useState(0);
  const [menu, setMenu] = useState("");
  const [full, setFull] = useState(false);
  const latest = useRef(onChange);
  latest.current = onChange;

  function select(to: Range) {
    range.current = to;
    chosen.current = true;
    const [a, b] = to.map((spot) => pointOf(root.current!, spot));
    getSelection()?.setBaseAndExtent(...a, ...b);
  }
  /** Takes over a new state; `focus` puts the caret back into the text. */
  function become(now: FaceText, to: Range, how: "step" | "typed" | "undo") {
    if (lengthOf(now) > FACE_WORDS && lengthOf(now) > lengthOf(doc.current)) {
      setFull(true);
      now = doc.current;
      to = range.current;
    } else {
      setFull(false);
      const at = Date.now();
      if (how !== "undo") {
        if (how === "step" || at - typed.current > 900)
          past.current = [
            ...past.current.slice(-99),
            { text: writeFace(doc.current), range: range.current },
          ];
        typed.current = how === "typed" ? at : 0;
        future.current = [];
      }
    }
    doc.current = now;
    show(root.current!, now);
    const at: Range = [inside(now, to[0]), inside(now, to[1])];
    // A window for colours closes when it loses the focus.
    if (document.activeElement?.matches("input[type=color]"))
      range.current = at;
    else select(at);
    const text = writeFace(now);
    if (text !== sent.current) latest.current((sent.current = text));
    refresh((n) => n + 1);
  }
  function back(from: Step[], to: Step[]) {
    const step = from.pop();
    if (!step) return;
    to.push({ text: writeFace(doc.current), range: range.current });
    become(read(step.text), step.range, "undo");
  }
  /** Where a button of the bar does its work. */
  const place = (): Range =>
    chosen.current ? ordered(range.current) : whole(doc.current);

  useLayoutEffect(() => {
    if (value !== sent.current || !root.current!.childNodes.length) {
      doc.current = read((sent.current = value));
      show(root.current!, doc.current);
      range.current = whole(doc.current);
      refresh((n) => n + 1);
    }
  }, [value]);
  useEffect(() => {
    let here = true;
    // The first pictures of signs may have been taken before there were any.
    void prepareKit().then(() => {
      if (!here || composing.current) return;
      const focused = document.activeElement === root.current;
      show(root.current!, doc.current);
      if (focused) select(range.current);
    });
    return () => void (here = false);
  }, []);
  useEffect(() => {
    const el = root.current!;
    // Also asked right before the text changes: the browser itself tells of a
    // moved caret only later.
    const moved = () => {
      const now = getSelection();
      if (!now?.anchorNode || !el.contains(now.anchorNode)) return;
      // The browser moves it as well when the text is drawn anew.
      if (document.activeElement !== el) return;
      if (!el.contains(now.focusNode) || composing.current) return;
      const to: Range = [
        spotOf(el, now.anchorNode, now.anchorOffset),
        spotOf(el, now.focusNode!, now.focusOffset),
      ];
      if (String(to) !== String(range.current)) next.current = undefined;
      range.current = to;
      chosen.current = true;
      refresh((n) => n + 1);
    };
    const begin = () => {
      const at = ordered(range.current)[0];
      typing.current = next.current ?? lookAt(doc.current, at);
    };
    /** Reads back what was typed and gives it the look it was meant to have. */
    const settle = (added: string) => {
      const now = getSelection();
      const to: Spot =
        now?.focusNode && el.contains(now.focusNode)
          ? spotOf(el, now.focusNode, now.focusOffset)
          : range.current[1];
      let got = take(el, doc.current.gap);
      let at = inside(got, to);
      if (added) {
        const from: Spot = [at[0], Math.max(0, at[1] - added.length)];
        const look = tidy(typing.current);
        got = restyle(got, [from, at], () => look);
        // Marks and signs typed by hand turn into what they mean.
        const said = got.lines[at[0]].atoms
          .slice(0, at[1])
          .map((v) => ("text" in v ? v.text : " "))
          .join("");
        if (/[\]>]$|\*\*[^*]+\*\*$/.test(said) && /[\]>*]$/.test(added)) {
          const full = read(writeFace(got));
          if (lengthOf(full) !== lengthOf(got) || !same(full, got)) {
            const tail = got.lines[at[0]].atoms.length - at[1];
            got = full;
            at = inside(got, [at[0], got.lines[at[0]].atoms.length - tail]);
          }
        }
      }
      next.current = undefined;
      become(got, [at, at], "typed");
    };
    const before = (e: InputEvent) => {
      if (composing.current) return;
      moved();
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
        e.preventDefault();
        if (e.inputType === "historyUndo") back(past.current, future.current);
        else back(future.current, past.current);
      } else if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) {
        e.preventDefault();
        const [now, at] = breakLine(doc.current, ordered(range.current));
        become(now, [at, at], "step");
      } else if (/^format|^insertFrom(Drop|Paste)/.test(e.inputType))
        e.preventDefault();
      else begin();
    };
    const input = (e: Event) => {
      const { inputType, data } = e as InputEvent;
      if (!composing.current)
        settle(inputType.startsWith("insert") ? (data ?? "") : "");
    };
    const start = () => {
      moved();
      begin();
      composing.current = true;
    };
    const end = (e: CompositionEvent) => {
      composing.current = false;
      settle(e.data);
    };
    const copy = (e: ClipboardEvent) => {
      e.preventDefault();
      moved();
      const [a, b] = ordered(range.current);
      if (empty([a, b])) return;
      const { lines } = doc.current;
      const some = lines.slice(a[0], b[0] + 1).map((line, i, all) => ({
        ...line,
        atoms: line.atoms.slice(
          i ? 0 : a[1],
          i === all.length - 1 ? b[1] : undefined,
        ),
      }));
      e.clipboardData?.setData("text/plain", writeFace({ lines: some }));
      if (e.type !== "cut") return;
      const [now, at] = replace(doc.current, [a, b], []);
      become(now, [at, at], "step");
    };
    const paste = (e: ClipboardEvent) => {
      e.preventDefault();
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text) return;
      moved();
      const to = ordered(range.current);
      const { gap, lines } = read(text.replace(/\u00a0/g, " "));
      const [now, at] = replace(doc.current, to, lines);
      become({ ...(gap ? { gap } : {}), ...now }, [at, at], "step");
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

  const now = place();
  const some = atomsIn(doc.current, now).map((v) => v.look);
  const looks = some.length
    ? some
    : [next.current ?? lookAt(doc.current, now[0])];
  const lines = doc.current.lines.slice(now[0][0], now[1][0] + 1);
  const align = lines.every((v) => v.align === lines[0].align)
    ? lines[0].align
    : null;
  const box = lines.every((v) => v.box === lines[0].box) ? lines[0].box : null;
  const size = looks.every((v) => (v.size ?? 100) === (looks[0].size ?? 100))
    ? (looks[0].size ?? 100)
    : null;
  const color = common(looks, "color");
  const mark = common(looks, "mark");
  const font = common(looks, "font");
  const picked = atomsIn(doc.current, now);
  const only = picked.length === 1 && "sign" in picked[0] ? picked[0].sign : "";
  const points = /^(\d+)\s*分$/.exec(only)?.[1];

  function style(change: (look: Look) => Look) {
    const to = place();
    if (empty(to)) {
      next.current = tidy(change(looks[0]));
      root.current!.focus();
      refresh((n) => n + 1);
      return;
    }
    become(restyle(doc.current, to, change), to, "step");
  }
  const toggle = (key: "bold" | "italic" | "underline") => {
    const on = looks.every((v) => v[key]);
    style((v) => ({ ...v, [key]: on ? undefined : true }));
  };
  const line = (change: { align?: Align; box?: BoxKind }) =>
    become(setLines(doc.current, place(), change), range.current, "step");
  const resize = (by: number) =>
    style((v) => ({
      ...v,
      size: Math.max(SIZES[0], Math.min(SIZES[1], (v.size ?? 100) + by)),
    }));
  function insert(sign: string) {
    const to = place();
    const look = looks[0];
    const [got, at] = replace(
      doc.current,
      chosen.current ? to : [to[1], to[1]],
      [{ atoms: [{ sign, look }] }],
    );
    become(got, [at, at], "step");
  }
  const spread = doc.current.gap ?? 100;
  const press = (
    name: string,
    on: boolean | undefined,
    run: () => void,
    children: ReactNode,
    more: { hint?: string; style?: CSSProperties } = {},
  ) => (
    <button
      type="button"
      title={more.hint ? `${name}（${more.hint}）` : name}
      aria-label={name}
      aria-pressed={on}
      style={more.style}
      onClick={run}
    >
      {children}
    </button>
  );
  const swatches = (
    key: "color" | "mark",
    title: string,
    list: readonly (readonly [string, string])[],
    value: string | null | undefined,
  ) =>
    menu === key && (
      <div className="mk-swatches" role="group" aria-label={title}>
        <button
          type="button"
          className="mk-unset"
          aria-pressed={value === undefined}
          onClick={() => {
            style((v) => ({ ...v, [key]: undefined }));
            setMenu("");
          }}
        >
          {key === "color" ? "原来的颜色" : "没有底色"}
        </button>
        {list.map(([c, name]) => (
          <button
            type="button"
            key={c}
            title={name}
            aria-label={name}
            aria-pressed={value === c}
            style={{ background: c }}
            onClick={() => {
              style((v) => ({ ...v, [key]: c }));
              setMenu("");
            }}
          />
        ))}
        <label title="自己调颜色">
          <input
            type="color"
            aria-label={`${title}自己调`}
            value={value ?? list[0][0]}
            onChange={(e) =>
              style((v) => ({ ...v, [key]: e.target.value.toLowerCase() }))
            }
          />
          自己调
        </label>
      </div>
    );
  return (
    <div
      className="mk-rich"
      onPointerDown={(e) => {
        const at = e.target as Element;
        if (menu && !at.closest(".mk-swatches, .mk-drop")) setMenu("");
        // Buttons leave the chosen words chosen.
        if (at.closest("button")) e.preventDefault();
      }}
      onMouseDown={(e) =>
        (e.target as Element).closest("button") && e.preventDefault()
      }
      onKeyDown={(e) => {
        if (e.key === "Escape" && menu) {
          e.preventDefault();
          e.stopPropagation();
          setMenu("");
        }
      }}
    >
      <div
        className="mk-textbar"
        role="toolbar"
        aria-label={`${label}的排版`}
        hidden={slim}
      >
        <span>
          <select
            aria-label="字体"
            value={font === null ? "?" : (font ?? "")}
            onChange={(e) =>
              style((v) => ({
                ...v,
                font: (e.target.value || undefined) as Font | undefined,
              }))
            }
          >
            {font === null && <option value="?">几种字体</option>}
            <option value="">黑体</option>
            {Object.entries(FONTS).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </span>
        <span>
          <button
            type="button"
            aria-label="字小一点"
            title="字小一点（按住 Shift 每次 50）"
            onClick={(e) => resize(e.shiftKey ? -50 : -10)}
          >
            −
          </button>
          <SizeField
            value={size}
            onChange={(n) => style((v) => ({ ...v, size: n }))}
          />
          <button
            type="button"
            aria-label="字大一点"
            title="字大一点（按住 Shift 每次 50）"
            onClick={(e) => resize(e.shiftKey ? 50 : 10)}
          >
            +
          </button>
        </span>
        <span>
          {press(
            "粗体",
            looks.every((v) => v.bold),
            () => toggle("bold"),
            <b>B</b>,
            { hint: "Ctrl+B" },
          )}
          {press(
            "斜体",
            looks.every((v) => v.italic),
            () => toggle("italic"),
            <i>I</i>,
            { hint: "Ctrl+I" },
          )}
          {press(
            "下划线",
            looks.every((v) => v.underline),
            () => toggle("underline"),
            <u>U</u>,
            { hint: "Ctrl+U" },
          )}
        </span>
        <span>
          <span className="mk-drop">
            <button
              type="button"
              aria-label="字的颜色"
              title="字的颜色"
              aria-expanded={menu === "color"}
              onClick={() => setMenu(menu === "color" ? "" : "color")}
            >
              <b className="mk-ink" style={{ borderColor: color ?? "#181312" }}>
                A
              </b>
            </button>
            {swatches(
              "color",
              "字的颜色",
              tint ? [...COLORS, [tint, "和牌面同色"]] : COLORS,
              color,
            )}
          </span>
          <span className="mk-drop">
            <button
              type="button"
              aria-label="底色"
              title="底色"
              aria-expanded={menu === "mark"}
              onClick={() => setMenu(menu === "mark" ? "" : "mark")}
            >
              <b
                className="mk-ink"
                style={{ borderColor: mark ?? "transparent" }}
              >
                <Glyph d="M4 13l7-8 4 4-7 7H4zM3 19h5" />
              </b>
            </button>
            {swatches("mark", "底色", MARKS, mark)}
          </span>
        </span>
        <span>
          {(Object.keys(ALIGNS) as Align[]).map((v) => (
            <span key={v}>
              {press(
                ALIGNS[v],
                align === v,
                () => line({ align: align === v ? undefined : v }),
                <Glyph
                  d={
                    v === "left"
                      ? "M3 5h14M3 10h9M3 15h12"
                      : v === "center"
                        ? "M3 5h14M6 10h8M4 15h12"
                        : "M3 5h14M8 10h9M5 15h12"
                  }
                />,
              )}
            </span>
          ))}
        </span>
        <span>
          {(Object.keys(BOXES) as BoxKind[]).map((v) => (
            <span key={v}>
              {press(
                BOXES[v],
                box === v,
                () => line({ box: box === v ? undefined : v }),
                v === "fill" ? (
                  <Glyph d="M3 4h14v12H3z" fill />
                ) : (
                  <Glyph
                    d={
                      v === "bracket"
                        ? "M6 3H3v14h3M14 3h3v14h-3M7 8h6M7 12h6"
                        : v === "line"
                          ? "M3 4h14v12H3z"
                          : "M4 3v14M8 6h9M8 10h9M8 14h6"
                    }
                  />
                ),
                { hint: "整行一起套上" },
              )}
            </span>
          ))}
        </span>
        <span>
          <select
            aria-label="行距"
            title="整段的行距"
            value={spread}
            onChange={(e) =>
              become(
                { ...doc.current, gap: Number(e.target.value) },
                range.current,
                "step",
              )
            }
          >
            {[...new Set([80, 100, 120, 140, 170, spread])]
              .filter((n) => n >= GAPS[0] && n <= GAPS[1])
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  行距 {n / 100}
                </option>
              ))}
          </select>
          {press(
            "去掉样式",
            undefined,
            () => {
              const to = place();
              const all = empty(to) ? whole(doc.current) : to;
              become(
                setLines(
                  restyle(doc.current, all, () => ({})),
                  all,
                  { align: undefined, box: undefined },
                ),
                range.current,
                "step",
              );
            },
            <Glyph d="M5 4h11M10 4L8 16M13 12l5 5M18 12l-5 5" />,
            { hint: "没有选中时去掉整段的" },
          )}
        </span>
        {points && (
          <span className="mk-points">
            分数
            <button
              type="button"
              aria-label="分数减 1"
              onClick={() => turn(Number(points) - 1)}
            >
              −
            </button>
            <b>{points}</b>
            <button
              type="button"
              aria-label="分数加 1"
              onClick={() => turn(Number(points) + 1)}
            >
              +
            </button>
          </span>
        )}
      </div>
      <div
        ref={root}
        className="mk-page"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={slim ? label : `${label}印在牌面上的写法`}
        spellCheck={false}
        data-gramm="false"
        onClick={(e) => {
          const sign = (e.target as HTMLElement).closest?.("img[data-sign]");
          if (!sign) return;
          const n = [...sign.parentNode!.childNodes].indexOf(sign as ChildNode);
          getSelection()?.setBaseAndExtent(
            sign.parentNode!,
            n,
            sign.parentNode!,
            n + 1,
          );
        }}
        onDrop={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
          const key = e.key.toLowerCase();
          const run =
            key === "b"
              ? () => toggle("bold")
              : key === "i"
                ? () => toggle("italic")
                : key === "u"
                  ? () => toggle("underline")
                  : key === "y" || (key === "z" && e.shiftKey)
                    ? () => back(future.current, past.current)
                    : key === "z"
                      ? () => back(past.current, future.current)
                      : undefined;
          if (!run) return;
          e.preventDefault();
          e.stopPropagation();
          run();
        }}
      />
      {full && (
        <small className="mk-warn">最多 {FACE_WORDS} 个字，放不下更多了</small>
      )}
      <div
        className="mk-signs"
        role="group"
        aria-label="插入图标"
        hidden={slim}
      >
        {SIGNS.map((name) => (
          <button
            type="button"
            key={name}
            title={name}
            aria-label={`插入${name}`}
            onClick={() => insert(name)}
          >
            <Sign name={name} />
          </button>
        ))}
        <button
          type="button"
          title="分数，点文字里的分数可以改数字"
          aria-label="插入分数"
          onClick={() => insert("1分")}
        >
          <Sign name="分" n="1" />
        </button>
        {Object.entries(TAGS).map(([name, [color]]) => (
          <button
            type="button"
            key={name}
            className="mk-tag"
            style={{ background: color }}
            onClick={() => insert(name)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
  function turn(n: number) {
    if (n < 0 || n > 99) return;
    const to = place();
    const [got] = replace(doc.current, to, [
      { atoms: [{ sign: `${n}分`, look: looks[0] }] },
    ]);
    become(got, to, "step");
  }
}
const same = (a: FaceText, b: FaceText) =>
  writeFace(a) === writeFace(b) &&
  a.lines.every((line, i) => line.atoms.length === b.lines[i]?.atoms.length);
const Glyph = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg
    viewBox="0 0 20 20"
    width="17"
    height="17"
    fill={fill ? "currentColor" : "none"}
    fillOpacity={0.35}
    stroke="currentColor"
    strokeWidth="1.7"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
/** The size as a number, taken over once it is written out. */
function SizeField({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState<string>();
  const done = (to?: EventTarget | null) => {
    const n = Math.round(Number(text));
    setText(undefined);
    if (!text || !Number.isFinite(n) || n === value) return;
    onChange(Math.max(SIZES[0], Math.min(SIZES[1], n)));
    // Whoever went on to another field stays there.
    if (to instanceof HTMLElement) requestAnimationFrame(() => to.focus());
  };
  return (
    <input
      aria-label="字号"
      title="字号：100 是这张牌平常的大小"
      inputMode="numeric"
      value={text ?? value ?? "—"}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 3))}
      onBlur={(e) => done(e.relatedTarget)}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        done();
      }}
    />
  );
}
