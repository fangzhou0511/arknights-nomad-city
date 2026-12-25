/**
 * How the words on a card face are laid out, kept as a plain text with a few
 * marks in it, so that a player's own AI can write it as well as the editor:
 *
 *   **粗体** <i>斜体</i> <u>下划线</u> <size 130>大字</size>
 *   <color #9d2c27>红字</color> <mark #f6dd8e>底色</mark> <font song>宋体</font>
 *
 * and at the start of a line `<center>`, `<right>`, `<left>`, `<box>`; at the
 * very start `<gap 130>` for the room between all lines.
 */
export const FONTS = { song: "宋体", kai: "楷体" } as const;
export const BOXES = {
  bracket: "方括号",
  line: "线框",
  fill: "底色块",
  bar: "左边竖线",
} as const;
export const ALIGNS = { left: "靠左", center: "居中", right: "靠右" } as const;
export type Font = keyof typeof FONTS;
export type BoxKind = keyof typeof BOXES;
export type Align = keyof typeof ALIGNS;
/** Per cent of the usual. */
export const SIZES = [50, 250] as const;
export const GAPS = [60, 200] as const;
/** What shows on the card, and the marks along with it. */
export const FACE_WORDS = 400;

export type Look = {
  font?: Font;
  size?: number;
  color?: string;
  mark?: string;
  italic?: true;
  underline?: true;
  bold?: true;
};
/** One letter (a UTF-16 unit), or a sign such as `源岩` or `3分`. */
export type Atom = { text: string; look: Look } | { sign: string; look: Look };
export type FaceLine = { align?: Align; box?: BoxKind; atoms: Atom[] };
export type FaceText = { gap?: number; lines: FaceLine[] };

const has = <T extends object>(all: T, key: string): key is keyof T & string =>
  Object.hasOwn(all, key);
const within = ([low, high]: readonly [number, number], v: string) => {
  const n = Number(v);
  return /^\d{2,3}$/.test(v) && n >= low && n <= high ? n : undefined;
};
const COLOR = /^#[0-9a-f]{6}$/i;
/** What a mark sets, or nothing if it is not one. */
function setting(name: string, value = ""): Look | undefined {
  if (name === "i" && !value) return { italic: true };
  if (name === "u" && !value) return { underline: true };
  if (name === "b" && !value) return { bold: true };
  if (name === "font" && has(FONTS, value)) return { font: value };
  if ((name === "color" || name === "mark") && COLOR.test(value))
    return { [name]: value.toLowerCase() };
  if (name === "size") {
    const size = within(SIZES, value);
    if (size) return { size };
  }
}
const KEY: Record<string, keyof Look> = {
  i: "italic",
  u: "underline",
  b: "bold",
  font: "font",
  color: "color",
  mark: "mark",
  size: "size",
};
const TOKEN =
  /\*\*|\[[^[\]\n]{1,8}\]|<\/([a-z]+)>|<([a-z]+)(?: +([#\w]+))?>|[^]/gy;
const LINE = /<(left|center|right|box)(?: +([a-z]+))?>/y;
const GAP = /^\s*<gap +(\d+)>\n?/;

/** Takes the marks apart; what is none stays in the text as it is written. */
export function readFace(
  source: string,
  isSign: (name: string) => boolean = () => true,
): FaceText {
  const out: FaceText = { lines: [] };
  source = source.replace(/\r\n?/g, "\n");
  const gap = GAP.exec(source);
  const wide = gap && within(GAPS, gap[1]);
  if (wide) {
    source = source.slice(gap[0].length);
    if (wide !== 100) out.gap = wide;
  }
  const open: { name: string; set: Look }[] = [];
  let bold = false;
  const look = (): Look => {
    const now: Look = Object.assign({}, ...open.map((v) => v.set));
    if (bold) now.bold = true;
    if (now.size === 100) delete now.size;
    return now;
  };
  for (const text of source.split("\n")) {
    const line: FaceLine = { atoms: [] };
    out.lines.push(line);
    let at = 0;
    for (;;) {
      LINE.lastIndex = at;
      const m = LINE.exec(text);
      if (!m) break;
      const [all, name, kind] = m;
      if (name !== "box") {
        if (kind) break;
        line.align = name as Align;
      } else {
        if (kind && !has(BOXES, kind)) break;
        line.box = (kind as BoxKind) ?? "bracket";
      }
      at += all.length;
    }
    let now = look();
    TOKEN.lastIndex = at;
    for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
      const [all, close, name, value] = m;
      if (all === "**") bold = !bold;
      else if (close) {
        const i = open.findLastIndex((v) => v.name === close);
        // The end of a line belongs to the line, not to its words.
        if (i < 0 && has({ ...ALIGNS, box: 1 }, close)) continue;
        if (i < 0) {
          for (const c of all) line.atoms.push({ text: c, look: now });
          continue;
        }
        open.splice(i, 1);
      } else if (name) {
        const set = setting(name, value);
        if (!set) {
          for (const c of all) line.atoms.push({ text: c, look: now });
          continue;
        }
        open.push({ name, set });
      } else {
        const sign = all.length > 2 ? all.slice(1, -1).trim() : "";
        if (sign && isSign(sign)) line.atoms.push({ sign, look: now });
        else
          for (let i = 0; i < all.length; i++)
            line.atoms.push({ text: all[i], look: now });
        continue;
      }
      now = look();
    }
  }
  return out;
}

const ORDER = [
  "font",
  "size",
  "color",
  "mark",
  "italic",
  "underline",
  "bold",
] as const;
const nameOf = (key: keyof Look) =>
  Object.keys(KEY).find((name) => KEY[name] === key)!;
export const alike = (a: Look, b: Look) =>
  ORDER.every((key) => a[key] === b[key]);

/** The same text with its marks, closed again at the end of every line. */
export function writeFace({ gap, lines }: FaceText): string {
  const out = lines.map(({ align, box, atoms }) => {
    let text = `${align ? `<${align}>` : ""}${box ? (box === "bracket" ? "<box>" : `<box ${box}>`) : ""}`;
    const open: [keyof Look, Look[keyof Look]][] = [];
    const turn = (to: Look) => {
      const want = ORDER.filter((key) => to[key] !== undefined).map(
        (key) => [key, to[key]] as [keyof Look, Look[keyof Look]],
      );
      let same = 0;
      while (
        same < open.length &&
        open[same][0] === want[same]?.[0] &&
        open[same][1] === want[same][1]
      )
        same++;
      while (open.length > same) {
        const [key] = open.pop()!;
        text += key === "bold" ? "**" : `</${nameOf(key)}>`;
      }
      for (const [key, value] of want.slice(same)) {
        text +=
          key === "bold"
            ? "**"
            : `<${nameOf(key)}${value === true ? "" : ` ${value}`}>`;
        open.push([key, value]);
      }
    };
    for (const atom of atoms) {
      turn(atom.look);
      text += "sign" in atom ? `[${atom.sign}]` : atom.text;
    }
    turn({});
    return text;
  });
  return `${gap && gap !== 100 ? `<gap ${gap}>` : ""}${out.join("\n")}`;
}

/** Only what can be read on the card, signs as `[名字]`. */
export const bareFace = (source: string) =>
  writeFace({
    lines: readFace(source).lines.map(({ atoms }) => ({
      atoms: atoms.map((v) => ({ ...v, look: {} })),
    })),
  });

/** What an AI has got wrong in the marks, said so that it can mend it. */
export function faceFaults(source: string): string[] {
  const out: string[] = [];
  const left = bareFace(source).match(/<\/?[a-z][^<>\n]{0,30}>/gi) ?? [];
  for (const mark of new Set(left)) out.push(`不认识的排版标记 ${mark}`);
  if ((source.match(/\*\*/g)?.length ?? 0) % 2) out.push("** 没有成对");
  for (const name of Object.keys(KEY)) {
    const count = (re: RegExp) => source.match(re)?.length ?? 0;
    if (
      count(new RegExp(`<${name}(?: [^<>\\n]*)?>`, "g")) !==
      count(new RegExp(`</${name}>`, "g"))
    )
      out.push(`<${name}> 和 </${name}> 没有成对`);
  }
  return out;
}
