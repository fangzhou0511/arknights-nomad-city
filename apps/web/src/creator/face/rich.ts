/** Rule texts as the cards print them: signs between the words. */
import {
  bareFace,
  readFace,
  type Align,
  type BoxKind,
  type Font,
  type Look,
} from "../../../../../packages/shared/face-text.ts";
import { drawIcon, ICONS, NUMERALS } from "./icons.ts";
import { SANS, worn, type Box, type G } from "./kit.ts";

export const TAGS: Record<string, [color: string, icon?: string]> = {
  立即: ["#9d2c27", "一次性"],
  剩余游戏: ["#e6a335", "持续"],
  快速行动: ["#6f9fbd"],
  特殊行动: ["#2f82b0"],
  战术行动: ["#9a4a55"],
  主要行动: ["#5b5b5b"],
  不占行动: ["#5b8a7c"],
  分数结算时: ["#7e9a4a"],
  唯一: ["#121212"],
};
export const SIGNS = Object.keys(ICONS).filter((v) => v !== "分");
const HOW_MANY: Record<string, number> = {
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
};
const count = (v: string) => HOW_MANY[v] ?? Number(v);
const signs = (n: string, sign: string) =>
  count(n) <= 3 && count(n) > 0
    ? `[${sign}]`.repeat(count(n))
    : `${count(n)} [${sign}]`;
const NUM = "(\\d+|[一两二三四五])";
const MINE = "(?:自己的|你的)?";
/**
 * What a card prints in bold. The official ones do so with 航道 but never with
 * 资源点 on its own; here both are, being what a player looks for on the map.
 */
const BOLD =
  /\*\*[^*\n]+\*\*|(每回合一次|每收尾阶段(?:一次|任意次)?|收尾阶段(?:任意次)?|主要行动|(?<!\[)特殊行动(?!\])|入场效果|十字相邻|(?<!\[)快速行动(?!\])|免费|出售|航道|资源点)/g;

/** A plain sentence with the signs a printed card would show, as `[名字]`. */
export function withSigns(text: string): string {
  return (
    text
      .replace(/\s*(?:→|->|=>|➡)\s*/g, "[箭头]")
      .replace(
        /((?:支付|失去)[^，。；：\n[]{1,18})(?:，|：|，然后)(?=再?(?:获得|放置|移除|移动|建设|选择|提升|触发|替换|执行|进行|免费))再?/g,
        "$1[箭头]",
      )
      .replace(
        new RegExp(
          `(?<![每被当不]|累计|累计有人)(放置|移除|替换)\\s*${NUM}\\s*[个次]影响力`,
          "g",
        ),
        (_, act, n) => signs(n, act),
      )
      .replace(
        new RegExp(
          `(?<![每被当不]|累计|累计有人)放置\\s*${NUM}\\s*[个次]${MINE}影响力`,
          "g",
        ),
        (_, n) => signs(n, "放置"),
      )
      .replace(
        new RegExp(
          `(?<![每被当不]|累计|累计有人)移动\\s*${NUM}\\s*[个次]${MINE}影响力`,
          "g",
        ),
        (_, n) => signs(n, "移动"),
      )
      .replace(
        new RegExp(
          `(所有玩家(?:一起)?(?=提升同))?(提升|触发)(并触发)?\\s*(?:(同)\\s*一|${NUM})\\s*[家个](?:合作)?企业(?:的?(?:合作等级|企业特效|特效))?(?:\\s*${NUM}\\s*级)?`,
          "g",
        ),
        (all, everyone, act, both, same, n, level, at: number, whole: string) =>
          // "两位玩家提升同一家企业": they choose together, so the words stay.
          same && !everyone && /[家手人]\s*$/.test(whole.slice(0, at))
            ? all
            : `选择 ${same ? 1 : count(n)} 家企业，${everyone ? "**所有玩家**" : ""}${signs(level ?? "1", act)}${both ? "[触发]" : ""}`,
      )
      .replace(
        /(?:(?:进行|执行)\s*(?:1|一)\s*次)?(免费)?(?:城市移动|(?<=免费)移动城市)(?:\s*(?:1|一)\s*次)?/g,
        "$1[城市移动]",
      )
      .replace(/(?:进行|执行)\s*(?:1|一)\s*次(免费)?(?:建设|建造)/g, "$1[建设]")
      .replace(/(免费)?建设\s*(?:1|一)\s*[座个张]设施/g, "$1[建设]")
      .replace(new RegExp(OPERATIVE, "g"), "[干员特派]")
      .replace(/(\d+|X)\s*分(?![钟别数支为给])/g, "[$1分]")
      .replace(
        /(\d+|X)?\s*个?\s*(?<!\[)(至纯源石|源岩|源石|异铁|金券)(?!\])/g,
        (_, n, what) => (n ? `${n}[${what}]` : `[${what}]`),
      )
      .replace(BOLD, (all, word) => (word ? `**${word}**` : all))
      // A sentence that ends in a sign needs no full stop.
      .replace(/\]。(?=\n|$)/g, "]")
      // One bold run inside another would close it.
      .replace(/\*\*\*\*/g, "")
  );
}

/** A stretch of a rule text that is shown as signs. */
export type Chip = {
  from: number;
  to: number;
  signs: string[];
  /** Said in a figure, where that many signs would be too many. */
  count?: string;
};
/** Not where it is only spoken of, as in 「每次干员特派后」. */
const OPERATIVE =
  "(?<![每被当不可]|每次|\\[)(?:(?:进行|执行)\\s*(?:1|一)\\s*次)?干员特派(?=[，。；、,;\\s]|或|并|$)";
const LABELS = Object.keys(TAGS).filter((v) => v !== "唯一");
const CHIPS = new RegExp(
  [
    `(?<![每被当不]|累计|累计有人)(?:(?:放置|移动)\\s*${NUM}\\s*[个次]${MINE}|(?:移除|替换)\\s*${NUM}\\s*[个次])影响力`,
    `(?:提升|触发)(?:并触发)?\\s*${NUM}\\s*[家个](?:合作)?企业(?:的?(?:合作等级|企业特效|特效))?(?:\\s*${NUM}\\s*级)?`,
    "(?:(?:进行|执行)\\s*(?:1|一)\\s*次)?(?:城市移动|(?<=免费)移动城市)(?:\\s*(?:1|一)\\s*次)?",
    "(?:进行|执行)\\s*(?:1|一)\\s*次(?:建设|建造)",
    "建设\\s*(?:1|一)\\s*[座个张]设施",
    "(?:\\d+|X)\\s*分(?![钟别数支为给])",
    "至纯源石|源岩|源石|异铁|金券",
    OPERATIVE,
    `(?<=^|[\\n。])(?:${LABELS.join("|")})[：:]`,
  ].join("|"),
  "g",
);
/** Where a text has words the card prints as signs. */
export function chipsOf(text: string): Chip[] {
  return [...text.matchAll(CHIPS)].flatMap((m): Chip[] => {
    const from = m.index;
    const to = from + m[0].length;
    const tag = m[0].replace(/[：:]$/, "");
    if (tag !== m[0]) return [{ from, to, signs: [tag] }];
    // 免费 stands before it and stays a word.
    const shown = withSigns(m[0].replace(/^移动城市/, "城市移动"));
    const signs = [...shown.matchAll(/\[([^\]]+)\]/g)].map((v) => v[1]);
    const count = /^(\d+) \[/.exec(shown)?.[1];
    return signs.length
      ? [{ from, to, signs, ...(count ? { count } : {}) }]
      : [];
  });
}

const DIGITS = 'Arial,"Roboto",sans-serif';
/** `size` is that of the letters around it, which differs only by marks. */
type Styled = { size: number; look: Look; w: number };
type Setting = { align?: Align; box?: BoxKind };
type Piece =
  | (Styled & { kind: "text"; text: string; font: string })
  | (Styled & { kind: "icon"; name: string; n: string })
  | (Styled & { kind: "tag"; name: string })
  | ({ kind: "break" } & Setting);
export { SANS };
/** A preset face can opt into a different body font without changing icons or explicit rich spans. */
export const bodyFonts = new WeakMap<G, string>();
export const FACES: Record<Font, string> = {
  song: 'SimSun,"Songti SC","Noto Serif CJK SC","Noto Serif SC",serif',
  kai: 'KaiTi,"Kaiti SC",STKaiti,serif',
};
/** Words with the author's own marks; in others a `<` is only a `<`. */
export type Words = string | { own: string };
export const isSign = (name: string) =>
  /^([+-]?\d+|X)\s*分$/.test(name) ||
  (Object.hasOwn(ICONS, name) && name !== "分") ||
  Object.hasOwn(TAGS, name);
export type TextStyle = {
  family?: string;
  outline?: { color: string; width: number };
  size: number;
  least?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  /** `block` keeps the lines flush and centres them as one. */
  align?: "left" | "center" | "right" | "block";
  /** Where the middle of a block belongs, if there is room for it there. */
  about?: number;
  /** Where the lines sit in their box, 0 at the top and 1 at the bottom. */
  drop?: number;
  gap?: number;
  /** How much larger than usual the signs are. */
  signs?: number;
  /** Texts without signs, for stories. */
  plain?: boolean;
  shadow?: string;
  /** What is drawn between the lines, each behind the skill it belongs to. */
  bands?: readonly Band[];
};
/** Something drawn right behind a labelled skill, before the next one. */
export type Band = {
  /** Which skill, counted as `labelsOf` lists them. */
  after: number;
  /** How high it is, in letters. */
  high: number;
  draw: (g: G, top: number, size: number) => void;
};
const fontOf = (size: number, bold: boolean, italic?: boolean, face = SANS) =>
  `${italic ? "italic " : ""}${bold ? 700 : 400} ${size}px ${face}`;
const RULE = "分隔线";
const isRule = (p: Piece) => p.kind === "icon" && p.name === RULE;
const NO_START = /^[，。、；：！？）」』”’…,.;:!?)%]/;
const isLabel = (name: string) => name in TAGS && name !== "唯一";
/** The coloured labels a text begins its skills with, from top to bottom. */
export function labelsOf(source: Words): string[] {
  const own = typeof source !== "string";
  const first = own
    ? readFace(source.own, isSign).lines.map(({ atoms }) => atoms[0])
    : source
        .trim()
        .split("\n")
        .map((v) => ({ sign: /^(?:\*\*)?\[([^[\]]+)\]/.exec(v)?.[1] }));
  return first.flatMap((v) =>
    v && "sign" in v && v.sign && isLabel(v.sign) ? [v.sign] : [],
  );
}
/** Runs of letters and signs that look the same, line after line. */
type Run = Setting & { text?: string; sign?: string; look?: Look };
function runs(source: string): Run[] {
  return readFace(source, isSign).lines.flatMap(({ align, box, atoms }, i) => {
    const out: Run[] = [];
    if (i || align || box) out.push({ align, box });
    let last: Run | undefined;
    for (const atom of atoms) {
      if ("sign" in atom) {
        out.push(atom);
        last = undefined;
      } else if (last?.look === atom.look) last.text += atom.text;
      else out.push((last = { ...atom }));
    }
    return out;
  });
}
function plainRuns(source: string): Run[] {
  const out: Run[] = [];
  let bold = false;
  for (const part of source.split(/(\*\*|\[[^[\]\n]{1,8}\]|\n)/)) {
    const name = /^\[(.+)\]$/.exec(part)?.[1];
    if (part === "**") bold = !bold;
    else if (part === "\n") out.push({});
    else if (part)
      out.push({
        ...(name && isSign(name) ? { sign: name } : { text: part }),
        look: bold ? { bold } : {},
      });
  }
  return out;
}
function pieces(g: G, source: Words, base: number, s: TextStyle): Piece[] {
  const out: Piece[] = [];
  const own = typeof source !== "string";
  for (const run of own ? runs(source.own) : plainRuns(source.trim())) {
    const { look, sign: name } = run;
    if (!look) {
      out.push({ kind: "break", align: run.align, box: run.box });
      continue;
    }
    const size = look.size ? (base * look.size) / 100 : base;
    // Bold marks in a text that is bold anyway set a word apart from it.
    const bold = !!s.bold !== !!look.bold;
    const italic = s.italic !== !!look.italic && (s.italic || look.italic);
    const styled = { size, look };
    if (name) {
      const points = /^([+-]?\d+|X)\s*分$/.exec(name)?.[1];
      if (points)
        out.push({
          ...styled,
          kind: "icon",
          name: "分",
          n: points,
          w: size * 1.42 * (s.signs ?? 1) * ICONS.分.w,
        });
      else if (ICONS[name])
        out.push({
          ...styled,
          kind: "icon",
          name,
          n: "",
          w: size * iconScale(name) * (s.signs ?? 1) * ICONS[name].w,
        });
      else {
        const [big, pad] = tagSize(name);
        g.font = fontOf(size * big, true);
        out.push({
          ...styled,
          kind: "tag",
          name,
          w:
            g.measureText(name).width +
            size * pad +
            (TAGS[name][1] ? size * 1.72 : size * 0.42),
        });
      }
      continue;
    }
    const face = look.font ? FACES[look.font] : (s.family ?? bodyFonts.get(g));
    for (const [part] of run.text!.matchAll(
      /\d+|[A-Za-z][A-Za-z.'-]*| +|./gsu,
    )) {
      const number = /^\d/.test(part) && !s.plain && !face;
      const font = number
        ? `${look.italic ? "italic " : ""}700 ${size * 1.04}px ${DIGITS}`
        : fontOf(size, bold, !!italic, face);
      g.font = font;
      out.push({
        ...styled,
        kind: "text",
        text: part,
        font,
        w: /^ +$/.test(part)
          ? size * 0.22 * (own ? part.length : 1)
          : g.measureText(part).width + (number ? size * 0.14 : 0),
      });
    }
  }
  return out;
}
/** 唯一 is a stamp, the others are labels in the line. */
const tagSize = (name: string) =>
  name === "唯一" ? [1.04, 1.5] : [0.94, 0.44];
/** Printed larger than the others, for the words in it. */
const OPERATIVE_SIGN = "干员特派";
const iconScale = (name: string) =>
  ["源岩", "源石", "异铁", "至纯源石", "金券"].includes(name)
    ? 1.32
    : name === "箭头"
      ? 0.98
      : name === "分隔线"
        ? 0.5
        : name === "公路"
          ? 0.9
          : name === OPERATIVE_SIGN
            ? 2.5
            : 1.38;
type Line = Setting & {
  items: Exclude<Piece, { kind: "break" }>[];
  w: number;
  indent: number;
  /** Goes on from the line before for want of room. */
  soft?: boolean;
  band?: Band;
};
/** Room beside, above and below the words in a frame, in letters. */
const PAD = 1.15;
const PAD_Y = 0.55;
function wrap(list: Piece[], full: number, size: number, own: boolean): Line[] {
  const lines: Line[] = [{ items: [], w: 0, indent: 0 }];
  const last = () => lines[lines.length - 1];
  const next = (indent = 0, set: Setting = last(), soft = false) =>
    lines.push({
      items: [],
      w: indent,
      indent,
      soft,
      align: set.align,
      box: set.box,
    });
  let hang = 0;
  list.forEach((p, i) => {
    if (p.kind === "break") {
      // The first line may be set in its own way too.
      if (!i && (p.align || p.box)) {
        Object.assign(last(), { align: p.align, box: p.box });
        return;
      }
      // A line under a labelled one belongs to it, up to the next label.
      const first = list[i + 1];
      if (
        (first?.kind !== "text" && first?.kind !== "icon") ||
        (first.kind === "icon" && first.name === RULE)
      )
        hang = 0;
      next(hang, p);
      return;
    }
    let line = last();
    const width = full - (line.box ? 2 * PAD * size : 0);
    const w = p.w + (p.kind === "icon" ? p.size * 0.12 : 0);
    const hung = p.kind === "text" && NO_START.test(p.text);
    if (line.w + w > width && line.items.length && !hung) {
      if (p.kind === "text" && /^ +$/.test(p.text)) return;
      // A number stays with the sign it counts.
      const before = line.items.at(-1);
      const pull =
        p.kind === "icon" &&
        before?.kind === "text" &&
        /^\d+$/.test(before.text) &&
        line.items.length > 1;
      if (pull) {
        line.items.pop();
        line.w -= before.w;
      }
      next(hang, line, true);
      line = last();
      if (pull) {
        line.items.push(before);
        line.w += before.w;
      }
    } else if (
      p.kind === "text" &&
      /^ +$/.test(p.text) &&
      !line.items.length &&
      (!own || line.soft)
    )
      return;
    line.items.push(p);
    line.w += w;
    // What follows a coloured label lines up behind it.
    if (p.kind === "tag" && p.name !== "唯一" && line.items.length === 1)
      hang = p.w;
  });
  while (!own && lines.length > 1 && !last().items.length) lines.pop();
  return lines;
}
/** Puts what belongs to a skill behind its last line. */
function banded(lines: Line[], bands: readonly Band[] = []): Line[] {
  if (!bands.length) return lines;
  const starts = lines.flatMap(({ items: [first], soft }, i) =>
    first?.kind === "tag" && isLabel(first.name) && !soft ? [i] : [],
  );
  const out = [...lines];
  // From the last one up, so that the places above stay right.
  for (const band of [...bands].sort((a, b) => b.after - a.after)) {
    let end = starts[band.after + 1] ?? lines.length;
    // The line that rules off the next skill stays with that one.
    while (end > 1 && lines[end - 1].items.every(isRule)) end--;
    const { align, box } = lines[end - 1];
    out.splice(end, 0, { items: [], w: 0, indent: 0, align, box, band });
  }
  return out;
}
const bandsHigh = (lines: Line[], size: number) =>
  lines.reduce((n, { band }) => n + (band ? band.high * size : 0), 0);
/** Words that hardly fit on the card, or not at all. */
export type Tight = { words: string; cut: boolean };
let tight: Tight[] = [];
/** Starts a new list, filled while the next card is drawn. */
export const watchWords = () => (tight = []);
export function crowded(words: Words, cut: boolean) {
  const seen = typeof words === "string" ? words : bareFace(words.own);
  const bare = seen.replace(/\*\*|[[\]]/g, "").trim();
  tight.push({ words: bare.replace(/\s+/g, " ").slice(0, 10), cut });
}
/** How large the letters of a line are. */
const letters = (line: Line, size: number) =>
  line.items.length ? Math.max(...line.items.map((p) => p.size)) / size : 1;
/** How many usual lines a line takes up. */
const tall = (line: Line, size: number) =>
  line.band
    ? 0
    : line.items.length === 1 && isRule(line.items[0])
      ? 0.55
      : Math.max(
          letters(line, size),
          ...line.items.map((p) =>
            p.kind === "icon" && p.name === OPERATIVE_SIGN
              ? (p.w * 0.54) / size
              : 0,
          ),
        );
/** Lines in one frame, one after the other. */
type Group = { box?: BoxKind; lines: Line[] };
function groups(lines: Line[]): Group[] {
  const out: Group[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last && last.box === line.box) last.lines.push(line);
    else out.push({ box: line.box, lines: [line] });
  }
  return out;
}
function frame(
  g: G,
  kind: BoxKind,
  [x, y, w, h]: Box,
  size: number,
  color: string,
) {
  g.save();
  g.shadowColor = "transparent";
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = size * 0.08;
  if (kind === "fill") {
    g.globalAlpha = 0.1;
    g.fillRect(x, y, w, h);
  } else if (kind === "bar") {
    g.globalAlpha = 0.6;
    g.fillRect(x, y, size * 0.16, h);
  } else if (kind === "line") {
    g.globalAlpha = 0.55;
    g.strokeRect(x, y, w, h);
  } else {
    g.globalAlpha = 0.5;
    const arm = size * 0.42;
    for (const [side, d] of [
      [x, arm],
      [x + w, -arm],
    ]) {
      g.beginPath();
      g.moveTo(side + d, y);
      g.lineTo(side, y);
      g.lineTo(side, y + h);
      g.lineTo(side + d, y + h);
      g.stroke();
    }
  }
  g.restore();
}
/** How high a text stands when it is written as large as it would like. */
export function heightOf(g: G, source: Words, w: number, s: TextStyle) {
  const own = typeof source !== "string";
  if (!(own ? bareFace(source.own) : source).trim()) return 0;
  const spread = own ? (readFace(source.own).gap ?? 100) / 100 : 1;
  const lines = banded(
    wrap(pieces(g, source, s.size, s), w, s.size, own),
    s.bands,
  );
  return (
    bandsHigh(lines, s.size) +
    lines.reduce((n, line) => n + tall(line, s.size), 0) *
      s.size *
      (s.gap ?? 1.72) *
      spread +
    groups(lines).filter((v) => v.box).length * 2 * PAD_Y * s.size
  );
}
/** Writes a text as large as its box allows and answers the size used. */
export function write(
  g: G,
  source: Words,
  [x, y, w, h]: Box,
  s: TextStyle,
): number {
  const own = typeof source !== "string";
  if (!(own ? bareFace(source.own) : source).trim()) return s.size;
  const spread = own ? (readFace(source.own).gap ?? 100) / 100 : 1;
  const gap = s.gap && s.gap * spread;
  const least = s.least ?? 18;
  let size = s.size;
  let lines: Line[];
  let step: number;
  let count: number;
  /** What the frames and bands need besides the lines. */
  let extra: number;
  for (; ; size -= size > 40 ? 2 : 1) {
    lines = banded(wrap(pieces(g, source, size, s), w, size, own), s.bands);
    count = lines.reduce((n, line) => n + tall(line, size), 0);
    extra =
      groups(lines).filter((v) => v.box).length * 2 * PAD_Y * size +
      bandsHigh(lines, size);
    const roomy = size * (gap ?? 1.72 * spread);
    step = roomy;
    if (count * roomy + extra <= h) break;
    // Closer lines before smaller letters.
    step = Math.max(size * Math.min(1.42, gap ?? 1.42), (h - extra) / count);
    if (count * step + extra <= h + 1 || size <= least) break;
  }
  const cut = count * step + extra > h + 2;
  if (cut || size < s.size * 0.62) crowded(source, cut);
  g.save();
  g.textBaseline = "alphabetic";
  if (s.shadow) {
    g.shadowColor = s.shadow;
    g.shadowBlur = size * 0.25 * g.getTransform().a;
  }
  const ink = s.color ?? "#181312";
  let top = y + Math.max(0, h - count * step - extra) * (s.drop ?? 0.5);
  const about = s.about ?? x + w / 2;
  /** Where something this wide begins, set around the middle. */
  const amid = (wide: number) =>
    Math.max(x, Math.min(x + w - wide, about - wide / 2));
  const loose = lines.filter((line) => !line.box && !line.align);
  const wide = Math.max(0, ...loose.map((line) => line.w));
  const edge = s.align === "block" ? amid(wide) : x;
  for (const { box, lines: some } of groups(lines)) {
    const pad = box ? PAD * size : 0;
    const high =
      some.reduce((n, line) => n + tall(line, size) * step, 0) +
      bandsHigh(some, size);
    // A frame is as wide as the text where that is flush, or fits its lines.
    let [from, room] = [x, w];
    if (box) {
      const need = Math.max(...some.map((line) => line.w)) + 2 * pad;
      if (some.every((line) => (line.align ?? s.align ?? "left") !== "left")) {
        room = Math.min(w, need);
        from =
          (some[0].align ?? s.align) === "right" ? x + w - room : amid(room);
      }
      frame(g, box, [from, top, room, high + 2 * PAD_Y * size], size, ink);
      top += PAD_Y * size;
    }
    for (const line of some) {
      if (line.band) {
        g.save();
        g.shadowColor = "transparent";
        line.band.draw(g, top, size);
        g.restore();
        top += line.band.high * size;
        continue;
      }
      const own = line.align ?? (box && s.align === "block" ? "left" : s.align);
      const high = tall(line, size);
      const middle = top + step * high * 0.5;
      top += step * high;
      if (middle > y + h + step / 2) continue;
      const at =
        own === "center"
          ? !box && line.align
            ? amid(line.w)
            : from + (room - line.w) / 2
          : own === "right"
            ? from + room - pad - line.w
            : (own === "block" ? edge : from + pad) + line.indent;
      put(g, line, at, middle, letters(line, size) * size, ink, s);
    }
    if (box) top += PAD_Y * size;
  }
  g.restore();
  return size;
}
/** One line, whose letters stand on the same ground whatever their size. */
function put(
  g: G,
  line: Line,
  from: number,
  middle: number,
  largest: number,
  ink: string,
  s: TextStyle,
) {
  const ground = middle + largest * 0.36;
  /** A stroke or patch along all neighbours that ask for the same. */
  const along = (
    want: (look: Look) => string | undefined,
    draw: (x: number, w: number, size: number) => void,
  ) => {
    let at = from;
    let open: { x: number; w: number; size: number; color: string } | undefined;
    const close = () => {
      if (!open) return;
      g.fillStyle = open.color;
      draw(open.x, open.w, open.size);
      open = undefined;
    };
    for (const p of line.items) {
      const w = p.w + (p.kind === "icon" ? p.size * 0.12 : 0);
      const color = want(p.look);
      if (color !== open?.color) close();
      if (color) {
        open ??= { x: at, w: 0, size: 0, color };
        open.w += w;
        open.size = Math.max(open.size, p.size);
      }
      at += w;
    }
    close();
  };
  g.save();
  g.shadowColor = "transparent";
  along(
    (look) => look.mark,
    (x, w, size) =>
      g.fillRect(
        x - size * 0.08,
        ground - size * 1.04,
        w + size * 0.16,
        size * 1.36,
      ),
  );
  g.restore();
  let at = from;
  for (const p of line.items) {
    const { size } = p;
    const centre = ground - size * 0.36;
    if (p.kind === "text") {
      g.font = p.font;
      g.fillStyle = p.look.color ?? ink;
      const x =
        at +
        (/^\d/.test(p.text) && !s.plain && !p.look.font && !s.family
          ? size * 0.07
          : 0);
      if (s.outline) {
        g.lineJoin = "round";
        g.strokeStyle = s.outline.color;
        g.lineWidth = s.outline.width;
        g.strokeText(p.text, x, centre + size * 0.36);
      }
      g.fillText(p.text, x, centre + size * 0.36);
      at += p.w;
    } else if (p.kind === "icon") {
      const tall =
        size * (s.signs ?? 1) * (p.name === "分" ? 1.42 : iconScale(p.name));
      drawIcon(g, p.name, at + size * 0.06, centre - tall / 2, tall, p.n);
      at += p.w + size * 0.12;
    } else {
      const [color, icon] = TAGS[p.name];
      const [big, pad] = tagSize(p.name);
      const font = fontOf(size * big, true);
      g.font = font;
      const wide = g.measureText(p.name).width + size * pad;
      const box: Box = [at, centre - size * 0.72, wide, size * 1.44];
      const print = (to: G) => {
        to.fillStyle = color;
        to.fillRect(...box);
        to.font = font;
        to.fillStyle = "#fff9ee";
        to.fillText(p.name, at + (size * pad) / 2, centre + size * 0.36);
      };
      worn(g, box, print, p.name === "唯一" ? 1 : 0.7);
      if (icon)
        drawIcon(
          g,
          icon,
          at + wide + size * 0.18,
          centre - size * 0.6,
          size * 1.2,
        );
      at += p.w;
    }
  }
  along(
    (look) => (look.underline ? (look.color ?? ink) : undefined),
    (x, w, size) =>
      g.fillRect(x, ground + size * 0.13, w, Math.max(1.5, size * 0.06)),
  );
}
