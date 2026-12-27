/** Every kind of card, drawn from its settings the way the printed ones look. */
import type {
  FacePlace,
  FaceStyle,
} from "../../../../../packages/rules/src/mods/compile.ts";
import { bareFace } from "../../../../../packages/shared/face-text.ts";
import { badge, drawIcon, entrySign, ICONS, NUMERALS, star } from "./icons.ts";
import {
  canvas,
  cover,
  emblemOf,
  dyed,
  inked,
  FIGURES,
  isCutout,
  mix,
  pick,
  picture,
  stand,
  texture,
  VIEWS,
  worn,
  type Box,
  type G,
  type Spot,
} from "./kit.ts";
import {
  bodyFonts,
  FACES,
  crowded,
  heightOf,
  labelsOf,
  SANS,
  TAGS,
  watchWords,
  withSigns,
  write,
  type Band,
  type TextStyle,
  type Tight,
  type Words,
} from "./rich.ts";
import {
  laidOut,
  placed,
  tagged,
  type SkillKind,
  type Track,
} from "./skill-text.ts";

import { paintLayout } from "./layout.ts";
type Common = {
  logo?: string;
  backdrop?: string;
  frames?: (string | undefined)[];
  name: string;
  /** Decides which plain figure stands in for a missing illustration. */
  seed: string;
  style: FaceStyle;
  /** Address of the illustration. */
  art?: string;
  /** Address of the author's own picture behind it. */
  scene?: string;
  /** Resources a scenario of the same pack brings, with their own signs. */
  goods?: Good[];
};
type Good = { name: string; color?: string; src?: string };
export type Painting = Common &
  (
    | {
        kind: "role";
        skills?: [string, string];
        strategy: string;
        tactic: string;
        /** Written for the face by hand, signs and all. */
        rawStrategy?: boolean;
        rawTactic?: boolean;
        ending: "use" | "stay" | "once";
      }
    | {
        kind: "facility";
        color: string;
        cost: Record<string, number | undefined>;
        cash: number;
        points: number;
        unique?: boolean;
        text: string;
        raw?: boolean;
        entry: boolean;
      }
    | {
        kind: "pattern";
        level: number;
        score: number;
        shape: [number, number, string][];
        text: string;
        raw?: boolean;
        special: boolean;
      }
    | {
        kind: "company";
        levels: { text: string; special: boolean; raw?: boolean }[];
      }
    | { kind: "expert"; text: string; raw?: boolean }
    | {
        kind: "dilemma";
        letter: string;
        text: string;
        raw?: boolean;
        avatar?: string;
        /** The skills of the side, for their labels. */
        skills?: SkillKind[];
        /** The markers of skills used once a round, or once. */
        tracks?: Track[];
        place?: FacePlace;
      }
    | { kind: "award"; text: string; raw?: boolean }
    | {
        kind: "event";
        tier: string;
        resource: string;
        amount: number;
        options: string[];
        raw?: boolean[];
      }
  );
export type FaceKind = Painting["kind"];
/** Size the card is laid out in, and how much of it the picture keeps. */
export const LAYOUT: Record<FaceKind, [w: number, h: number, scale: number]> = {
  role: [1200, 1700, 0.7],
  facility: [1200, 1700, 0.6],
  pattern: [1860, 1200, 0.6],
  company: [650, 1850, 0.8],
  expert: [1200, 1700, 0.7],
  dilemma: [1200, 1700, 0.7],
  award: [1200, 1700, 0.6],
  event: [1200, 848, 0.75],
};
/** Ready colours, the first being what a card gets by itself. */
export const TINTS: Record<FaceKind, [color: string, name: string][]> = {
  role: [
    ["#4c3029", "棕（初始角色）"],
    ["#0a5c90", "蓝（罗德岛）"],
    ["#43474b", "灰"],
    ["#1f6147", "绿"],
    ["#8f2622", "红"],
    ["#a8791c", "黄"],
    ["#51307a", "紫"],
    ["#1b1b1e", "黑"],
  ],
  facility: [
    ["#4b7694", "蓝"],
    ["#a4822f", "黄"],
    ["#a64d57", "红"],
    ["#4a2f2d", "彩色"],
    ["#3f4144", "灰（专属）"],
    ["#58713a", "绿"],
    ["#6a4a83", "紫"],
  ],
  pattern: [
    ["#5f8038", "绿（1 级）"],
    ["#6d4a8f", "紫（2 级）"],
    ["#33618f", "蓝"],
    ["#a13f3a", "红"],
    ["#a77a22", "黄"],
    ["#45494d", "灰"],
  ],
  company: [
    ["#0d6fb4", "蓝"],
    ["#8f7440", "棕"],
    ["#8fae34", "黄绿"],
    ["#22683a", "绿"],
    ["#5d615f", "灰"],
    ["#c0a00f", "黄"],
    ["#9c413f", "红"],
    ["#8a4797", "紫"],
    ["#c4713a", "橙"],
    ["#1f6480", "青"],
  ],
  expert: [
    ["#8f2622", "红"],
    ["#0a5c90", "蓝"],
    ["#4f7a2b", "绿"],
    ["#33409a", "靛"],
    ["#8f918f", "灰白"],
    ["#1f6147", "墨绿"],
    ["#51307a", "紫"],
    ["#a8791c", "黄"],
    ["#1b1b1e", "黑"],
  ],
  dilemma: [],
  award: [
    ["#195a78", "青"],
    ["#4f7a2b", "绿"],
    ["#8f2622", "红"],
    ["#a8791c", "黄"],
    ["#51307a", "紫"],
    ["#43474b", "灰"],
  ],
  event: [
    ["#5d7a35", "绿（普通）"],
    ["#c0902b", "黄（丰富）"],
    ["#a23630", "红（危险）"],
    ["#33618f", "蓝"],
    ["#6d4a8f", "紫"],
  ],
};
TINTS.dilemma = TINTS.expert;
const OWN: Record<string, number> = { blue: 0, yellow: 1, red: 2, wild: 3 };
const TIER: Record<string, number> = { green: 0, yellow: 1, red: 2 };
/** The colour a card has when its author chose none. */
export function ownTint(p: Painting): string {
  const list = TINTS[p.kind];
  const n =
    p.kind === "facility"
      ? OWN[p.color]
      : p.kind === "pattern"
        ? p.level - 1
        : p.kind === "event"
          ? TIER[p.tier]
          : p.kind === "company"
            ? list.findIndex(([v]) => v === pick(list, p.seed)[0])
            : 0;
  return list[n ?? 0]?.[0] ?? list[0][0];
}
/** What a card shows while nobody has chosen an illustration. */
export const ownFigure = (kind: FaceKind, seed: string) =>
  kind === "facility"
    ? `view-${pick(VIEWS, seed)[0]}`
    : `figure-${pick(FIGURES, seed)[0]}`;

const CREAM = "#f3ece3";
const INK = "#181312";
const RAINBOW = ["#d9503f", "#e8b93c", "#77b84a", "#39a4c4", "#6d63b8"];
/** Hand-written words stay as they are; the others get their signs. */
const text = (p: Painting, words: string, raw?: boolean): Words => {
  if (raw) return { own: words };
  if (p.style.plain) return words;
  let out = withSigns(words);
  for (const { name } of p.goods ?? [])
    out = out.replace(
      new RegExp(
        `(\\d+)\\s*个?\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
        "g",
      ),
      `$1[${name}]`,
    );
  return out;
};
/** The small print, which its author may have laid out as well. */
const small = (p: Painting, key: "sub" | "story"): Words => {
  const own = p.style.print?.[key];
  return own === undefined ? (p.style[key] ?? "") : { own };
};
const empty = (words: Words) =>
  !(typeof words === "string" ? words : words.own);
/** How much there is to read, marks and all left out. */
const lengthOf = (words: string, raw?: boolean) =>
  (raw ? bareFace(words) : words).length;
/** Where the lines stand: the printed way, or the way its author wants it. */
function lines(p: Painting, middle: number, printed: "left" | "block") {
  const align =
    p.style.align === "center" ? "block" : (p.style.align ?? printed);
  return { align, about: middle } satisfies Partial<TextStyle>;
}
/** A resource of a scenario's own: its picture, or its first letter. */
const goodSign =
  ({ name, color, src }: Good) =>
  (g: G) => {
    const own = picture(src);
    g.beginPath();
    g.arc(50, 50, 44, 0, 7);
    g.fillStyle = color ?? "#6d5a8c";
    g.fill();
    if (own) {
      g.save();
      g.clip();
      cover(g, own, [6, 6, 88, 88]);
      g.restore();
    } else {
      g.fillStyle = "#fffaf0";
      g.font = `900 52px ${SANS}`;
      g.textAlign = "center";
      g.fillText(name.slice(0, 1), 50, 69);
      g.textAlign = "left";
    }
    g.strokeStyle = "#2a2420";
    g.lineWidth = 6;
    g.beginPath();
    g.arc(50, 50, 44, 0, 7);
    g.stroke();
  };

function title(
  g: G,
  name: string,
  x: number,
  middle: number,
  size: number,
  most: number,
  align: CanvasTextAlign = "left",
  color = CREAM,
) {
  const font = (n: number) => `900 ${n}px ${SANS}`;
  g.font = font(size);
  const wide = g.measureText(name).width;
  const n = Math.min(size, (size * most) / Math.max(1, wide));
  if (n < size * 0.5) crowded(name, false);
  const w = Math.min(wide, most);
  const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  worn(
    g,
    [left - 12, middle - n * 0.75, w + 30, n * 1.5],
    (s) => {
      s.font = font(n);
      s.fillStyle = s.strokeStyle = color;
      s.lineJoin = "round";
      // The heaviest letters most systems have are still too light.
      s.lineWidth = n * 0.022;
      s.fillText(name, left, middle + n * 0.36);
      s.strokeText(name, left, middle + n * 0.36);
    },
    0.5,
    true,
  );
  return { w, n };
}
function desk(g: G, h: number, tint = "") {
  g.fillStyle = "#35312f";
  g.fillRect(0, 0, 1200, h);
  const image = texture("desk");
  if (image) {
    g.save();
    g.filter = "sepia(0.35) hue-rotate(-18deg) brightness(1.3) contrast(1.08)";
    cover(g, image, [0, 0, 1200, h], "", 0.3);
    g.restore();
  }
  if (tint) {
    g.fillStyle = `${tint}22`;
    g.fillRect(0, 0, 1200, h);
  }
}
/** What lies behind a figure or head: grey papers unless chosen otherwise. */
function backdrop(g: G, p: Painting, h: number) {
  const name = p.style.scene;
  if (name === "desk") return desk(g, h, "");
  const own =
    picture(p.scene) ?? texture(name?.startsWith("view-") ? name : "");
  g.fillStyle = p.style.design?.background ?? "#3b3b3b";
  g.fillRect(0, 0, 1200, h);
  if (!own && p.style.design?.background && !name) return;
  if (!own) {
    const papers = texture("dossier");
    // Hung from the band at the top, where the printed ones have them.
    if (papers) g.drawImage(papers, 0, 110, 1200, 1200);
    return;
  }
  cover(g, own, [0, 100, 1200, h - 100]);
  const shade = g.createLinearGradient(0, 100, 0, h);
  shade.addColorStop(0, "#17171955");
  shade.addColorStop(1, "#171719a8");
  g.fillStyle = shade;
  g.fillRect(0, 100, 1200, h - 100);
}
function letters(g: G, words: string, y: number, w = 1200, size = 230) {
  if (!words) return;
  g.save();
  g.globalAlpha = 0.13;
  g.fillStyle = "#e9dfd4";
  g.font = `900 ${size}px ${NUMERALS}`;
  const wide = g.measureText(words).width;
  g.font = `900 ${Math.min(size, (size * (w - 60)) / wide)}px ${NUMERALS}`;
  g.fillText(words, 30, y);
  g.restore();
}
function corner(g: G, x: number, y: number, turn: 1 | -1, size = 100) {
  worn(
    g,
    [x - (turn < 0 ? size : 0), y - (turn < 0 ? size : 0), size, size],
    (s) => {
      s.fillStyle = "#e9e0d2";
      const k = size * 0.42;
      if (turn > 0) {
        s.fillRect(x, y, size, k);
        s.fillRect(x, y, k, size);
      } else {
        s.fillRect(x - size, y - k, size, k);
        s.fillRect(x - k, y - size, k, size);
      }
    },
  );
}
/** Where the illustration of the card being drawn went. */
let spot: Spot | undefined;
/** The illustration, or a plain grey figure in its place. */
function figure(g: G, p: Painting, box: Box, light = "#b9b8b5") {
  const own = picture(p.art);
  if (own) {
    if (isCutout(own)) {
      g.save();
      g.shadowColor = "#000a";
      g.shadowBlur = 26 * g.getTransform().a;
      spot = stand(g, own, box, p.style.fit);
      g.restore();
    } else spot = cover(g, own, box, p.art, 0.35, p.style.fit);
    return;
  }
  const name = p.style.figure ?? ownFigure(p.kind, p.seed);
  const image = texture(name) ?? texture(ownFigure(p.kind, p.seed));
  if (!image) return;
  if (name.startsWith("view-")) {
    spot = cover(g, image, box, "", 0.5, p.style.fit);
    return;
  }
  g.save();
  g.shadowColor = "#000b";
  g.shadowBlur = 24 * g.getTransform().a;
  spot = stand(g, inked(image, p.style.ink ?? light), box, p.style.fit);
  g.restore();
}
/** Whether a figure may stand in front of the title strip. */
const standsFree = (p: Painting) => {
  const own = picture(p.art);
  return own
    ? isCutout(own)
    : !(p.style.figure ?? ownFigure(p.kind, p.seed)).startsWith("view-");
};
function sheet(g: G, y: number, h: number, w = 1200) {
  const image = texture("sheet");
  if (image) g.drawImage(image, 0, y, w, h);
  else {
    g.fillStyle = "#fbf3e6";
    g.fillRect(0, y + 44, w, h - 44);
  }
}
const strip = (g: G, color: string, h = 230) =>
  g.drawImage(dyed("strip", color), 0, 0, 1200, h);
function foot(g: G, y: number, h: number, color: string, w = 1200) {
  g.fillStyle = "#0a0807";
  g.fillRect(0, y - 4, w, 3);
  g.drawImage(dyed("foot", color, 2.4), 0, y, w, h);
  g.fillStyle = "#e8dfd2cc";
  g.font = `${h * 0.2}px ${SANS}`;
  g.textAlign = "center";
  g.fillText("同人自制卡 · 非官方", w / 2, y + h * 0.62);
  g.textAlign = "left";
}
/** Small letters set beside the name, such as EX. */
function mark(g: G, words: string | undefined, x: number, y: number, s = 44) {
  if (!words) return;
  g.font = `900 ${s * 0.62}px ${NUMERALS}`;
  const w = Math.max(s * 0.9, g.measureText(words).width + s * 0.4);
  g.fillStyle = "#f3ece3";
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + s * 0.78);
  g.lineTo(x + w / 2, y + s);
  g.lineTo(x, y + s * 0.78);
  g.closePath();
  g.fill();
  g.fillStyle = "#1a1514";
  g.textAlign = "center";
  g.fillText(words, x + w / 2, y + s * 0.66);
  g.textAlign = "left";
}
function label(
  g: G,
  y: number,
  head: string,
  name: string,
  dark: string,
  color: string,
) {
  g.save();
  g.shadowColor = "#0006";
  g.shadowBlur = 5;
  g.fillStyle = dark;
  g.fillRect(0, y, 126, 72);
  g.restore();
  g.font = `900 45px ${SANS}`;
  g.fillStyle = CREAM;
  g.fillText(head, 15, y + 52);
  let end = 126;
  if (name) {
    g.font = `46px ${SANS}`;
    const w = Math.max(252, g.measureText(name).width + 62);
    worn(g, [126, y, w, 72], (s) => {
      s.fillStyle = color;
      s.fillRect(126, y, w, 72);
    });
    g.fillStyle = "#fbf5ea";
    g.fillText(name, 154, y + 53);
    end = 126 + w;
  }
  return end;
}
function pin(g: G, x: number, y: number) {
  const metal = g.createRadialGradient(x - 6, y - 8, 2, x, y, 26);
  metal.addColorStop(0, "#a89f9b");
  metal.addColorStop(0.55, "#6b6361");
  metal.addColorStop(1, "#3b3534");
  g.save();
  g.shadowColor = "#0009";
  g.shadowBlur = 8;
  g.shadowOffsetY = 4;
  g.fillStyle = metal;
  g.beginPath();
  g.arc(x, y, 24, 0, 7);
  g.fill();
  g.restore();
}
function clip(g: G, x: number, y: number) {
  g.save();
  g.translate(x, y);
  g.rotate(0.62);
  g.strokeStyle = "#cfc5b9";
  g.lineWidth = 5;
  g.lineCap = "round";
  g.shadowColor = "#000a";
  g.shadowBlur = 5;
  g.beginPath();
  g.moveTo(-11, -34);
  g.lineTo(-11, 34);
  g.arc(0, 34, 11, Math.PI, 0, true);
  g.lineTo(11, -46);
  g.arc(-3, -46, 14, 0, Math.PI, true);
  g.lineTo(-17, 24);
  g.stroke();
  g.restore();
}
/** A dark see-through note for a story. */
function noteBox(g: G, [x, y, w, h]: Box, words: Words, size = 34) {
  g.fillStyle = "#171413a8";
  g.fillRect(x, y, w, h);
  g.strokeStyle = "#ffffff18";
  g.strokeRect(x, y, w, h);
  write(g, words, [x + 24, y + 14, w - 44, h - 28], {
    size,
    least: 20,
    color: "#efe8dd",
    plain: true,
    italic: true,
    gap: 1.6,
  });
}

function role(g: G, p: Painting & { kind: "role" }, tint: string) {
  const brown = tint === TINTS.role[0][0];
  const free = standsFree(p);
  desk(g, 1000);
  letters(g, (p.style.mark ?? "").toUpperCase(), 885);
  const scan = /\/role-|\/oripathy\/|\/operatives\//.test(p.art ?? "");
  if (!scan) corner(g, 80, 240, 1);
  if (free) strip(g, tint);
  figure(g, p, free ? [70, 40, 1120, 930] : [0, 150, 1200, 820]);
  if (!free) strip(g, tint);
  if (!scan) corner(g, 1102, 895, -1);
  const sub = small(p, "sub");
  const { w } = title(g, p.name, 80, 88, 122, empty(sub) ? 860 : 650);
  mark(g, p.style.badge, 98 + w, 32);
  const from = Math.max(520, Math.min(740, 130 + w));
  write(g, sub, [from, 40, 1112 - from, 100], {
    size: 33,
    color: "#efe8dd",
    align: "right",
    plain: true,
    gap: 1.35,
    shadow: "#000",
  });
  clip(g, 1144, 92);
  sheet(g, 900, 800);
  const dark = brown ? "#3f2423" : "#0f0e0e";
  g.strokeStyle = "#4a3f3b";
  g.lineWidth = 4;
  g.setLineDash([12, 8]);
  g.beginPath();
  g.moveTo(58, 966);
  g.lineTo(58, 1062);
  g.moveTo(58, 1122);
  g.lineTo(58, 1242);
  g.moveTo(58, 1318);
  g.lineTo(58, 1592);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = "#4a3f3b";
  g.font = `52px Arial,sans-serif`;
  g.fillText("or", 27, 1110);
  label(g, 892, "策略", p.skills?.[0] ?? "", dark, "#62615f");
  pin(g, 1096, 1020);
  const color =
    p.ending === "once"
      ? "#9d2c27"
      : p.ending === "stay"
        ? "#e6a335"
        : "#62615f";
  let end = label(
    g,
    1242,
    "计谋",
    p.skills?.[1] ??
      (p.ending === "once" ? "一次性" : p.ending === "stay" ? "持续留场" : ""),
    dark,
    color,
  );
  if (p.ending !== "use") {
    drawIcon(g, p.ending === "once" ? "一次性" : "持续", end + 12, 1249, 58);
    end += 80;
  }
  g.fillStyle = "#4a3f3b";
  g.fillRect(end, 1277, Math.max(0, 1078 - end), 2.5);
  g.fillRect(975, 1275, 103, 6);
  const style: TextStyle = { size: 41, least: 22, gap: 1.8, signs: 1.08 };
  const way = lines(p, 600, "left");
  Object.assign(style, way);
  // Centred lines may use the room beside the dashed line as well.
  const [x, w1, w2] = way.align === "left" ? [200, 868, 948] : [120, 960, 960];
  write(g, text(p, p.strategy, p.rawStrategy), [x, 974, w1, 252], style);
  write(g, text(p, p.tactic, p.rawTactic), [x, 1316, w2, 262], style);
  foot(g, 1600, 100, brown ? "#4a2f27" : "#3a2f3a");
}

/** Dots that grow towards the foot, the way colour is printed there. */
function halftone(g: G, h: number) {
  const [el, s] = canvas(1200, h);
  let row = 0;
  for (let y = 0; y < h + 13; y += 13, row++)
    for (let x = row % 2 ? 7.5 : 0; x < 1207; x += 15) {
      s.beginPath();
      s.arc(x, y, (y / h) * 10.5, 0, 7);
      s.fill();
    }
  g.drawImage(el, 0, 0);
}
/** A strip of the rainbow in dots, thinning out upwards or downwards. */
function rainbowDots(g: G, y: number, h: number, up = true) {
  const [band, b] = canvas(1200, h);
  const across = b.createLinearGradient(0, 0, 1200, 0);
  RAINBOW.forEach((c, i) =>
    across.addColorStop(i / (RAINBOW.length - 1), mix(c, "#ffffff", 0.12)),
  );
  b.fillStyle = across;
  b.fillRect(0, 0, 1200, h);
  b.globalCompositeOperation = "destination-in";
  halftone(b, h);
  g.save();
  g.translate(0, up ? y : y + h);
  g.scale(1, up ? 1 : -1);
  g.drawImage(band, 0, 0);
  g.restore();
}
function tintedSheet(
  g: G,
  y: number,
  h: number,
  colors: string[],
  turned = false,
) {
  const [el, s] = canvas(1200, h);
  const image = texture("scorch");
  if (!image) return sheet(g, y, h);
  // Not stretched, or the bites along the edge would lose their shape.
  const lay = () => {
    s.save();
    if (turned) s.transform(-1, 0, 0, 1, 1200, 0);
    s.drawImage(image, 0, 0);
    s.restore();
  };
  lay();
  s.globalCompositeOperation = "multiply";
  if (colors.length === 1) {
    const [c] = colors;
    const side = s.createRadialGradient(600, h * 0.42, 120, 600, h * 0.42, 780);
    side.addColorStop(0, "#ffffff");
    side.addColorStop(1, mix(c, "#ffffff", 0.45));
    s.fillStyle = side;
    s.fillRect(0, 0, 1200, h);
  } else {
    s.globalCompositeOperation = "source-atop";
    rainbowDots(s, h - 92, 92);
  }
  s.globalCompositeOperation = "destination-in";
  lay();
  g.drawImage(el, 0, y);
}
const RES: [string, string][] = [
  ["rock", "源岩"],
  ["ore", "源石"],
  ["iron", "异铁"],
  ["prime", "至纯源石"],
  ["cash", "金券"],
];
/** A resource in its ring, with how much of it. */
function price(g: G, sign: string, n: number, y: number, k: number) {
  g.save();
  const cash = sign === "金券";
  g.translate(122, y);
  g.scale(k, k);
  g.font = `900 78px ${NUMERALS}`;
  const wide = g.measureText(String(n)).width;
  const plate = g.createLinearGradient(20, 0, 128 + wide, 0);
  plate.addColorStop(0, "#14100fc8");
  plate.addColorStop(1, "#14100f78");
  g.fillStyle = plate;
  g.fillRect(20, -56, 108 + wide, 112);
  // Goods lie in steel, money in brass.
  const ring = g.createLinearGradient(-60, -70, 60, 70);
  ring.addColorStop(0, cash ? "#f2d36a" : "#c9c7c4");
  ring.addColorStop(0.5, cash ? "#a37c1e" : "#6d6a68");
  ring.addColorStop(1, cash ? "#e0b93f" : "#a8a5a2");
  const inside = g.createRadialGradient(0, 0, 10, 0, 0, 74);
  inside.addColorStop(0, cash ? "#3a3224" : "#5a5653");
  inside.addColorStop(1, "#171311");
  g.save();
  g.shadowColor = "#000b";
  g.shadowBlur = 14 * g.getTransform().a;
  g.fillStyle = inside;
  g.beginPath();
  g.arc(0, 0, 73, 0, 7);
  g.fill();
  g.restore();
  g.strokeStyle = ring;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(0, 0, 73, 0, 7);
  g.stroke();
  const size = cash ? 172 : 150;
  drawIcon(g, sign, -size / 2 + (cash ? 4 : 0), -size / 2, size);
  g.fillStyle = "#fbf1ee";
  g.fillText(String(n), 100, 28);
  g.restore();
}
function facility(g: G, p: Painting & { kind: "facility" }, tint: string) {
  // The rainbow is a colour like the others, for any facility.
  const wild = tint === TINTS.facility[OWN.wild][0];
  const free = standsFree(p);
  g.fillStyle = "#2a2624";
  g.fillRect(0, 0, 1200, 1200);
  if (free) desk(g, 1200);
  else figure(g, p, [0, 0, 1200, 1140]);
  const shade = g.createLinearGradient(0, 0, 460, 0);
  shade.addColorStop(0, "#0b080799");
  shade.addColorStop(1, "#0b080700");
  g.fillStyle = shade;
  g.fillRect(0, 0, 460, 1160);
  // Dust in the light, and corners that fall into shadow.
  const dusk = g.createRadialGradient(700, 560, 380, 640, 600, 900);
  dusk.addColorStop(0, "#1a100800");
  dusk.addColorStop(1, "#1a100880");
  g.fillStyle = dusk;
  g.fillRect(0, 0, 1200, 1160);
  if (wild) {
    const across = g.createLinearGradient(0, 0, 1200, 0);
    RAINBOW.forEach((c, i) =>
      across.addColorStop(i / (RAINBOW.length - 1), mix(c, "#ffffff", 0.5)),
    );
    g.fillStyle = across;
    g.fillRect(0, 0, 1200, 60);
    rainbowDots(g, -20, 80);
    rainbowDots(g, 192, 78, false);
  }
  const [top, high] = [46, 146];
  const metal = g.createLinearGradient(0, top, 0, top + high);
  metal.addColorStop(0, mix(tint, "#000000", 0.42));
  metal.addColorStop(0.16, mix(tint, "#000000", 0.08));
  metal.addColorStop(0.5, mix(tint, "#ffffff", 0.05));
  metal.addColorStop(0.84, mix(tint, "#000000", 0.1));
  metal.addColorStop(1, mix(tint, "#000000", 0.45));
  g.save();
  g.shadowColor = "#000c";
  g.shadowBlur = 24 * g.getTransform().a;
  g.shadowOffsetY = 6 * g.getTransform().a;
  g.fillStyle = metal;
  g.fillRect(-20, top, 1240, high);
  g.restore();
  const grain = texture("foot");
  if (grain) {
    g.save();
    g.globalCompositeOperation = "overlay";
    g.globalAlpha = 0.45;
    g.drawImage(grain, 0, 24, 1200, 100, 0, top, 1200, high);
    g.restore();
  }
  // Somebody may stand in front of the title bar.
  if (free) figure(g, p, [330, 60, 860, 1060]);
  const { w } = title(g, p.name, 72, 120, 100, 800);
  mark(g, p.style.badge, 88 + w, 62, 40);
  const rim = g.createLinearGradient(930, 60, 1130, 220);
  if (wild)
    ["#d98f9a", "#8ec5d8", "#d9d6d2", "#c79ad0", "#93c98a"].forEach((c, i) =>
      rim.addColorStop(i / 4, c),
    );
  else {
    rim.addColorStop(0, mix(tint, "#ffffff", 0.36));
    rim.addColorStop(0.5, mix(tint, "#ffffff", 0.12));
    rim.addColorStop(1, mix(tint, "#ffffff", 0.3));
  }
  g.save();
  g.shadowColor = "#000b";
  g.shadowBlur = 18 * g.getTransform().a;
  badge(
    g,
    1036,
    138,
    118,
    String(p.points),
    wild
      ? [rim, "#3a3331", "#1d1817", "#cfd6d8"]
      : [
          rim,
          mix(tint, "#000000", 0.32),
          mix(tint, "#ffffff", 0.06),
          mix(tint, "#ffffff", 0.62),
        ],
  );
  g.restore();
  const costs = RES.flatMap(([key, sign]) =>
    p.cost[key] ? [[sign, p.cost[key]] as const] : [],
  );
  const room = Math.min(190, 560 / Math.max(1, costs.length));
  costs.forEach(([sign, n], i) =>
    price(g, sign, n, 326 + i * room, Math.min(1, room / 160)),
  );
  if (costs.length) {
    g.strokeStyle = "#f1ebe0";
    g.lineWidth = 4;
    g.setLineDash([9, 7]);
    g.beginPath();
    g.moveTo(2, 856);
    g.lineTo(92, 856);
    g.moveTo(176, 856);
    g.lineTo(272, 856);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = "#f1ebe0";
    g.font = "52px Arial,sans-serif";
    g.fillText("or", 108, 872);
    g.beginPath();
    g.moveTo(272, 856);
    g.lineTo(292, 844);
    g.lineTo(292, 868);
    g.fill();
  }
  const turned = pick([false, true] as const, `${p.seed}-edge`);
  tintedSheet(g, 1010, 540, wild ? RAINBOW : [tint], turned);
  // What only an effect puts up has no price printed, as 延伸枢纽.
  if (p.cash || costs.length) price(g, "金券", p.cash, 1000, 1);
  write(g, small(p, "story"), [380, 926, 780, 124], {
    size: 30,
    least: 18,
    color: "#f3ede2",
    align: "right",
    plain: true,
    gap: 1.45,
    drop: 1,
    shadow: "#000",
  });
  if (p.entry) entrySign(g, 62, 1262, 116);
  const said = text(p, p.text, p.raw);
  const stamp = p.unique ? "[唯一]\n" : "";
  const words =
    typeof said === "string"
      ? stamp + said
      : // What holds for the whole text has to stay in front.
        { own: said.own.replace(/^(\s*<gap +\d+>)?/, `$1${stamp}`) };
  const brief = lengthOf(p.text, p.raw) < 24;
  const from = p.entry ? 232 : 90;
  write(g, words, [from, 1154, 1130 - from, 336], {
    size: 44,
    least: 22,
    signs: brief ? 1.6 : 1.2,
    ...(brief ? { gap: 2.2 } : {}),
    ...lines(p, 606, "block"),
  });
  g.fillStyle = "#4b2f28";
  g.fillRect(0, 1546, 1200, 154);
  // Rust, coarse enough to be seen on the table.
  g.drawImage(
    dyed("foot", "#4e342b", 2.3),
    0,
    16,
    1200,
    114,
    0,
    1544,
    1200,
    156,
  );
  const rust = g.createLinearGradient(0, 1546, 0, 1700);
  rust.addColorStop(0, "#0009");
  rust.addColorStop(0.12, "#0000");
  rust.addColorStop(1, "#0004");
  g.fillStyle = "#6b463b80";
  g.fillRect(0, 1546, 1200, 154);
  g.fillStyle = rust;
  g.fillRect(0, 1546, 1200, 154);
  for (const x of [104, 1096]) {
    g.strokeStyle = "#1d1311";
    g.fillStyle = "#7c665f";
    g.lineWidth = 5;
    g.beginPath();
    g.arc(x, 1610, 21, 0, 7);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(x - 10, 1600);
    g.lineTo(x + 10, 1620);
    g.moveTo(x + 10, 1600);
    g.lineTo(x - 10, 1620);
    g.stroke();
  }
  const grip = g.createLinearGradient(0, 1612, 0, 1700);
  grip.addColorStop(0, "#8a7a76");
  grip.addColorStop(0.08, "#6f605c");
  grip.addColorStop(1, "#544642");
  g.fillStyle = grip;
  g.strokeStyle = "#2a1c18";
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(370, 1704);
  g.lineTo(424, 1614);
  g.lineTo(776, 1614);
  g.lineTo(830, 1704);
  g.fill();
  g.stroke();
  g.fillStyle = "#100a09";
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.roundRect(528 + i * 25, 1646, 16, 70, 8);
    g.fill();
  }
  g.fillStyle = "#e8dfd2bb";
  g.font = `21px ${SANS}`;
  g.fillText("同人自制卡 · 非官方", 868, 1662);
}

const CELL: Record<string, string> = {
  red: "#ab4348",
  yellow: "#d2ae55",
  blue: "#4678b4",
};
function cell(g: G, x: number, y: number, s: number, kinds: string[]) {
  worn(
    g,
    [x, y, s, s],
    (c) => {
      if (kinds.includes("wild")) {
        // Paler than the plain colours, or it would shout over them.
        const all = c.createLinearGradient(x, y, x + s, y + s);
        RAINBOW.forEach((v, i) =>
          all.addColorStop(i / (RAINBOW.length - 1), mix(v, "#d8cdc2", 0.4)),
        );
        c.fillStyle = all;
        c.fillRect(x, y, s, s);
        return;
      }
      // Each further colour starts at a slanted cut, as printed.
      kinds.forEach((kind, i) => {
        const cut = i / kinds.length;
        c.fillStyle = CELL[kind] ?? "#999";
        c.beginPath();
        c.moveTo(i ? x + s * (cut + 0.12) : x, y);
        c.lineTo(x + s, y);
        c.lineTo(x + s, y + s);
        c.lineTo(i ? x + s * (cut - 0.12) : x, y + s);
        c.fill();
      });
    },
    0.45,
  );
}
function stamp(g: G, words: string, x: number, y: number) {
  g.font = `900 44px ${SANS}`;
  const w = g.measureText(words).width + 56;
  worn(g, [x, y, w, 66], (s) => {
    s.fillStyle = "#6a5440";
    s.fillRect(x, y, w, 66);
  });
  g.fillStyle = "#fbf4e8";
  g.fillText(words, x + 24, y + 50);
  return x + w;
}
function hazard(g: G, x: number, y: number, w: number, h: number) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = "#1b1512";
  g.fillRect(x, y, w, h);
  g.fillStyle = "#c9a227";
  for (let a = x - h; a < x + w + h; a += 62) {
    g.beginPath();
    g.moveTo(a, y + h);
    g.lineTo(a + h, y);
    g.lineTo(a + h + 31, y);
    g.lineTo(a + 31, y + h);
    g.fill();
  }
  g.restore();
}
function pattern(g: G, p: Painting & { kind: "pattern" }, tint: string) {
  const plate = texture("metal");
  g.fillStyle = "#3a2a26";
  g.fillRect(0, 0, 1860, 1200);
  if (plate) g.drawImage(plate, 0, 0, 1860, 1200);
  // The side with the player's markers.
  g.fillStyle = "#ffffff0d";
  for (let x = 1080; x < 1720; x += 62)
    for (let y = 60; y < 1160; y += 62) {
      g.fillRect(x - 6, y, 13, 2);
      g.fillRect(x, y - 6, 2, 13);
    }
  hazard(g, 1000, 0, 740, 28);
  hazard(g, 1000, 1172, 740, 28);
  const side = g.createLinearGradient(1744, 0, 1860, 0);
  side.addColorStop(0, "#7b5145");
  side.addColorStop(1, "#5a3a31");
  g.fillStyle = side;
  g.fillRect(1746, 0, 114, 1200);
  g.fillStyle = "#120c0a";
  g.fillRect(1740, 0, 7, 1200);
  for (let i = 0; i < 6; i++) g.fillRect(1800, 528 + i * 26, 60, 14);
  for (const y of [150, 1010]) {
    g.fillStyle = "#8d7770";
    g.beginPath();
    g.arc(1802, y, 22, 0, 7);
    g.fill();
    g.strokeStyle = "#211512";
    g.lineWidth = 5;
    g.stroke();
  }
  const say = (words: string, y: number, size = 78) => {
    g.font = `300 ${size}px ${SANS}`;
    g.textAlign = "center";
    g.fillStyle = "#b9aaa0";
    g.fillText(words, 1390, y + size * 0.36);
    g.textAlign = "left";
  };
  const down = (x: number, y: number) => {
    g.fillStyle = "#c79f52";
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 36, y);
    g.lineTo(x + 18, y + 28);
    g.fill();
  };
  const cleanup = (y: number) => {
    g.fillStyle = "#b9aaa0";
    g.font = `32px ${SANS}`;
    g.fillText("收尾阶段", 1510, y);
  };
  const line = (y: number, arrows: "both" | "use" | "back" | "" = "both") => {
    worn(g, [1050, y - 5, 690, 10], (s) => {
      s.fillStyle = "#b9aaa0";
      s.fillRect(1050, y - 3, 690, 6);
    });
    if (arrows === "both" || arrows === "use") down(1140, y + 32);
    if (arrows === "back") {
      down(1560, y + 28);
      cleanup(y - 20);
    }
    if (arrows !== "both") return;
    g.fillStyle = "#c79f52";
    g.beginPath();
    g.moveTo(1560, y - 34);
    g.lineTo(1596, y - 34);
    g.lineTo(1578, y - 62);
    g.fill();
    cleanup(y + 42);
  };
  const [top, bottom] = [150, 1050];
  if (!p.special) {
    line(600, "");
    g.fillStyle = "#3d2d28";
    g.fillRect(1250, 555, 280, 90);
    say("已宣告", 600);
  } else if (p.level === 1) {
    say("未使用", 345);
    line(612);
    say("已使用", 865);
  } else {
    say("2", 200, 84);
    line(290, "use");
    say("已使用", 385, 72);
    line(480, "back");
    say("1", 600, 84);
    line(735, "use");
    say("已使用", 830, 72);
    line(925, "back");
    say("0", 1035, 84);
  }
  const corners: [number, number, number, number][] = [
    [1062, top, 1, 1],
    [1712, top, -1, 1],
    [1062, bottom, 1, -1],
    [1712, bottom, -1, -1],
  ];
  g.fillStyle = "#b9aaa0";
  for (const [x, y, a, b] of corners) {
    g.fillRect(a > 0 ? x : x - 58, b > 0 ? y : y - 22, 58, 22);
    g.fillRect(a > 0 ? x : x - 22, b > 0 ? y : y - 58, 22, 58);
  }
  const leaf = texture("leaf");
  if (leaf) {
    g.drawImage(leaf, 0, 0, 1200, 1200);
    if (p.level === 2 || p.style.tint) {
      const [el, s] = canvas(1200, 1200);
      s.drawImage(leaf, 0, 0, 1200, 1200);
      s.globalCompositeOperation = "source-in";
      const glow = s.createLinearGradient(0, 0, 900, 1200);
      glow.addColorStop(0, `${mix(tint, "#ffffff", 0.35)}66`);
      glow.addColorStop(0.45, `${mix(tint, "#ffffff", 0.6)}18`);
      glow.addColorStop(1, `${mix(tint, "#ffffff", 0.35)}55`);
      s.fillStyle = glow;
      s.fillRect(0, 0, 1010, 1200);
      g.save();
      g.globalCompositeOperation = "multiply";
      g.drawImage(el, 0, 0);
      g.restore();
    }
  }
  // Two brush strokes make the ragged end of the title.
  worn(
    g,
    [0, 72, 1050, 134],
    (s) => {
      s.fillStyle = tint;
      s.fillRect(0, 76, 985, 126);
      s.beginPath();
      s.moveTo(980, 76);
      for (let i = 0; i <= 9; i++)
        s.lineTo(
          i % 2 ? 990 + ((i * 37) % 23) : 1015 + ((i * 53) % 30),
          76 + i * 14,
        );
      s.lineTo(980, 202);
      s.fill();
    },
    0.7,
  );
  const { w } = title(g, p.name, 262, 139, 92, 690);
  mark(g, p.style.badge, 276 + w, 92, 38);
  badge(g, 134, 140, 104, String(p.score), [
    mix(tint, "#ffffff", 0.34),
    mix(tint, "#000000", 0.22),
    tint,
    mix(tint, "#ffffff", 0.6),
  ]);
  write(g, small(p, "story"), [90, 206, 830, 44], {
    size: 26,
    least: 15,
    color: "#4d423b",
    align: "center",
    plain: true,
    gap: 1.2,
  });
  stamp(g, "宣告条件", 0, 262);
  const rows = Math.max(1, ...p.shape.map(([y]) => y + 1));
  const columns = Math.max(1, ...p.shape.map(([, x]) => x + 1));
  const s = Math.min(130, 372 / rows - 12, 620 / columns - 12);
  const left = 500 - (columns * (s + 12) - 12) / 2;
  const first = 336 + (366 - (rows * (s + 12) - 12)) / 2;
  for (const [y, x, c] of p.shape)
    cell(g, left + x * (s + 12), first + y * (s + 12), s, String(c).split("|"));
  if (p.special) {
    drawIcon(g, "标记", 28, 706, 74);
    const end = stamp(g, "解锁特殊行动", 116, 716);
    g.strokeStyle = "#6a5440";
    g.lineWidth = 4;
    g.setLineDash([5, 7]);
    g.beginPath();
    g.moveTo(end + 4, 749);
    g.lineTo(900, 749);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = "#6a5440";
    g.fillRect(842, 744, 60, 10);
  }
  write(g, text(p, p.text, p.raw), [128, 800, 850, 318], {
    size: 42,
    least: 20,
    ...lines(p, 488, lengthOf(p.text, p.raw) < 22 ? "block" : "left"),
  });
  g.fillStyle = "#4d423b";
  g.font = `20px ${SANS}`;
  g.fillText("同人自制卡 · 非官方", 58, 1156);
}

function emblem(g: G, p: Painting, box: Box) {
  const [x, y, w, h] = box;
  const own = picture(p.art);
  if (own) {
    spot = stand(g, emblemOf(own, p.art!) ?? own, box, p.style.fit, false);
    return;
  }
  const plain = p.kind === "company" ? texture(p.style.figure ?? "") : null;
  if (plain) {
    spot = p.style.figure!.startsWith("view-")
      ? cover(g, plain, box, "", 0.5, p.style.fit)
      : stand(
          g,
          inked(plain, p.style.ink ?? "#fffdf8"),
          box,
          p.style.fit,
          false,
        );
    return;
  }
  // A plain seal with the first letters of its name.
  const [cx, cy, r] = [x + w / 2, y + h / 2, Math.min(w, h) / 2 - 6];
  const short = p.kind === "company" && p.style.mark;
  const letter = short ? short.slice(0, 3) : p.name.slice(0, 1);
  const way = pick([0, 1, 2, 3] as const, p.seed);
  g.save();
  g.strokeStyle = g.fillStyle = "#fffdf8";
  g.lineJoin = "round";
  const corners = [0, 6, 4, 3][way];
  const path = (size: number) => {
    g.beginPath();
    if (!corners) return g.arc(cx, cy, size, 0, 7);
    for (let i = 0; i < corners; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / corners;
      const k = corners === 3 ? 1.18 : 1;
      const drop = corners === 3 ? size * 0.2 : 0;
      g.lineTo(cx + Math.cos(a) * size * k, cy + drop + Math.sin(a) * size * k);
    }
    g.closePath();
  };
  g.lineWidth = r * 0.085;
  path(r * 0.94);
  g.stroke();
  g.lineWidth = r * 0.03;
  path(r * 0.78);
  g.stroke();
  g.textAlign = "center";
  const size =
    r * (letter.length > 1 ? 0.62 : 0.86) * (corners === 3 ? 0.8 : 1);
  g.font = `900 ${size}px ${/^[\x20-\x7e]+$/.test(letter) ? NUMERALS : SANS}`;
  g.lineWidth = size * 0.05;
  g.fillText(letter, cx, cy + size * (corners === 3 ? 0.46 : 0.36));
  g.restore();
}
function company(g: G, p: Painting & { kind: "company" }, tint: string) {
  const back = g.createLinearGradient(0, 300, 650, 1700);
  back.addColorStop(0, "#dedddb");
  back.addColorStop(1, "#aaa8a5");
  g.fillStyle = back;
  g.fillRect(0, 0, 650, 1850);
  const band = (y: number, h: number) => {
    g.fillStyle = tint;
    g.fillRect(0, y, 650, h);
    const grain = texture("foot");
    if (!grain) return;
    g.save();
    g.globalCompositeOperation = "overlay";
    g.globalAlpha = 0.25;
    g.drawImage(grain, 0, 20, 1200, 110, 0, y, 650, h);
    g.restore();
  };
  g.save();
  g.shadowColor = "#0007";
  g.shadowBlur = 14;
  band(40, 324);
  g.restore();
  g.save();
  g.beginPath();
  g.rect(0, 40, 650, 324);
  g.clip();
  g.globalAlpha = 0.16;
  g.fillStyle = "#000";
  g.font = `900 122px ${NUMERALS}`;
  const wide = g.measureText("ENTERPRISE").width;
  g.translate(-8, 0);
  g.scale(666 / wide, 1);
  g.fillText("ENTERPRISE", 0, 348);
  g.restore();
  g.save();
  g.beginPath();
  g.rect(0, 40, 650, 324);
  g.clip();
  emblem(g, p, [30, 104, 312, 232]);
  g.restore();
  g.fillStyle = "#050505";
  g.fillRect(434, 64, 216, 30);
  g.fillStyle = "#fffdf8";
  g.font = `900 26px ${SANS}`;
  g.fillText("合作企业", 508, 89);
  const [seal, s] = canvas(80, 64);
  drawIcon(s, "企业", 4, 2, 56);
  s.globalCompositeOperation = "source-in";
  s.fillStyle = "#fffdf8";
  s.fillRect(0, 0, 80, 64);
  g.drawImage(seal, 458, 58, 48, 38);
  mark(g, p.style.badge, 20, 58, 34);
  title(g, p.name, 618, 135, 66, 300, "right", "#fffdf8");
  const story = small(p, "story");
  if (!empty(story)) {
    write(g, story, [386, 196, 206, 124], {
      size: 17,
      least: 11,
      color: "#fffdf8",
      plain: true,
      gap: 1.62,
    });
    g.fillStyle = "#fffdf8";
    g.fillRect(583, 188, 28, 8);
    g.fillRect(603, 188, 8, 28);
    g.fillRect(366, 310, 28, 8);
    g.fillRect(366, 290, 8, 28);
  }
  const tops = [1444, 1190, 934, 677, 408];
  p.levels.forEach((level, i) => {
    const y = tops[i];
    const h = 240;
    g.save();
    g.shadowColor = "#0008";
    g.shadowBlur = 10;
    g.shadowOffsetY = 4;
    g.fillStyle = "#dcd8d7";
    g.fillRect(33, y, 640, h);
    g.restore();
    g.save();
    g.beginPath();
    g.rect(33, y, 617, h);
    g.clip();
    g.fillStyle = "#8b8785";
    for (let a = 0; a < 34; a++)
      for (let b = 0; b < 15; b++) {
        const near = a / 34 - b / 13;
        if (near <= 0) continue;
        g.globalAlpha = Math.min(0.42, near * 0.5);
        g.fillRect(310 + a * 10.5 + (b % 2) * 5, y + 6 + b * 9, 4, 4);
      }
    g.globalAlpha = 0.16;
    g.translate(584, y + 10);
    g.rotate(Math.PI / 2);
    g.font = `900 46px ${NUMERALS}`;
    g.fillText("REWARD", 0, 0);
    g.restore();
    g.fillStyle = "#050505";
    g.save();
    g.shadowColor = "#0009";
    g.shadowBlur = 8;
    g.fillRect(26, y + 54, 115, 115);
    g.restore();
    const chevron = (at: number, thick: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(55, at + 18);
      g.lineTo(83, at);
      g.lineTo(111, at + 18);
      g.lineTo(111, at + 18 + thick);
      g.lineTo(83, at + thick);
      g.lineTo(55, at + 18 + thick);
      g.fill();
    };
    if (i < 4) chevron(y + 14, 15, "#ffffff");
    chevron(y + 157, 15, "#e4b93d");
    chevron(y + 180, 7, "#e4b93d");
    levelNumber(g, i + 1, y + 54);
    if (level.special && level.text) {
      g.fillStyle = tint;
      g.fillRect(212, y + 16, 160, 39);
      lock(g, 222, y + 21);
      g.fillStyle = "#fffdf8";
      g.font = `900 27px ${SANS}`;
      g.fillText("企业特效", 254, y + 46);
    }
    const shown = text(p, level.text, level.raw);
    const long = lengthOf(level.text, level.raw);
    const short = !level.special && long < 12;
    write(
      g,
      shown,
      level.special ? [212, y + 62, 372, 168] : [168, y + 22, 420, 196],
      short
        ? {
            size: 38,
            bold: true,
            signs: 1.15,
            ...lines(p, 353, "block"),
          }
        : {
            size: 28,
            least: 15,
            gap: 1.6,
            signs: long < 24 ? 1.5 : 1.1,
            drop: level.special ? 0.3 : 0.5,
            ...lines(p, level.special ? 398 : 353, "left"),
          },
    );
  });
  band(1702, 108);
  g.fillStyle = "#050505";
  g.fillRect(26, 1698, 115, 112);
  levelNumber(g, 0, 1698);
  g.fillStyle = "#ffffff80";
  for (let i = 0; i < 4; i++) g.fillRect(228 + i * 86, 1726, 62, 60);
  g.fillStyle = "#26211f";
  g.fillRect(0, 0, 650, 40);
  g.fillRect(0, 1810, 650, 40);
  const grain = texture("foot");
  if (grain)
    for (const y of [-6, 1804])
      g.drawImage(grain, 0, 12, 1200, 118, 0, y, 650, 46);
  g.fillStyle = "#e8dfd2aa";
  g.font = `15px ${SANS}`;
  g.textAlign = "center";
  g.fillText("同人自制卡 · 非官方", 325, 1835);
  g.textAlign = "left";
}
function levelNumber(g: G, n: number, y: number) {
  g.fillStyle = "#fffdf8";
  g.font = `900 14px ${NUMERALS}`;
  g.fillText("LEVEL", 30, y + 17);
  g.font = `900 60px ${NUMERALS}`;
  g.textAlign = "center";
  g.fillText(String(n), 83, y + 82);
  g.textAlign = "left";
}
function lock(g: G, x: number, y: number) {
  g.strokeStyle = g.fillStyle = "#fffdf8";
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x + 5, y + 13);
  g.lineTo(x + 5, y + 7);
  g.arc(x + 11, y + 7, 6, Math.PI, 0);
  g.stroke();
  g.fillRect(x, y + 13, 23, 15);
}

function expert(g: G, p: Painting & { kind: "expert" }, tint: string) {
  const free = standsFree(p);
  backdrop(g, p, 1000);
  if (free) strip(g, tint);
  const story = small(p, "story");
  const wide = !empty(story);
  figure(g, p, free ? [wide ? 300 : 90, 60, 900, 900] : [0, 150, 1200, 800]);
  if (!free) strip(g, tint);
  const { w } = title(g, p.name, 52, 80, 98, 860);
  mark(g, p.style.badge, 72 + w, 28);
  if (wide) noteBox(g, [78, 212, 372, 236], story, 27);
  const head = small(p, "sub");
  if (!empty(head)) {
    // The ability in one line, on a band torn on both sides.
    const [el, s] = canvas(1200, 230);
    s.save();
    s.translate(0, 230);
    s.scale(1, -1);
    s.drawImage(dyed("strip", tint), 0, 0);
    s.restore();
    g.drawImage(el, 0, 770);
    worn(g, [48, 724, 262, 58], (t) => {
      t.fillStyle = mix(tint, "#000000", 0.18);
      t.fillRect(48, 724, 262, 58);
    });
    g.fillStyle = CREAM;
    g.font = `900 38px ${SANS}`;
    g.fillText("企业家能力：", 62, 767);
    const words = typeof head === "string" ? text(p, head) : head;
    write(g, words, [50, 824, 1100, 110], {
      size: 50,
      least: 26,
      bold: true,
      color: "#fbf4e8",
      align: "center",
    });
  }
  sheet(g, 902, 800);
  write(g, text(p, p.text, p.raw), [100, 1000, 1000, 570], {
    size: 42,
    least: 22,
    drop: 0.42,
    ...lines(p, 600, "left"),
  });
  foot(g, 1600, 100, "#2a2726");
}
/** The words of a dilemma as they are printed, before their signs. */
export const dilemmaWords = (p: Painting & { kind: "dilemma" }) =>
  p.raw || p.style.plain ? tagged(p.text) : laidOut(p.text, p.skills ?? []);

const NOTE = { size: 40, gap: 1.6, plain: true, italic: true } as const;
/** Where head, story and paper of a dilemma end up. */
function arrange(g: G, p: Painting & { kind: "dilemma" }, text: number) {
  const story = small(p, "story");
  const told = !empty(story);
  const own = p.place ?? {};
  const wide = own.story?.[2] ?? 730;
  const high = told
    ? Math.min(430, heightOf(g, story, wide - 44, NOTE) + 44)
    : 0;
  const size = own.head?.[2] ?? (told ? 218 : 330);
  const head: Box = [
    own.head?.[0] ?? (told ? 134 : 435),
    own.head?.[1] ?? 0,
    size,
    size,
  ];
  const box: Box = [own.story?.[0] ?? 312, own.story?.[1] ?? 140, wide, high];
  const placed = !!own.head || !!own.story;
  const top = Math.min(head[1], ...(told ? [box[1]] : []));
  const end = Math.max(head[1] + size, ...(told ? [box[1] + high] : []));
  /** Under the torn edge of the coloured band, over that of the paper. */
  const [from, rim] = [222, 24];
  // The paper reaches up as far as its words need, but never over the head.
  const paper = Math.min(
    1300,
    Math.max(from + end - top + rim, Math.min(own.paper ?? 1010, text)),
  );
  const middle = (from + paper - end + top) / 2 - top;
  const lowest = paper - rim - end;
  const shift = placed
    ? Math.max(from - 40 - top, Math.min(0, lowest))
    : Math.max(from - top, Math.min(middle, lowest));
  head[1] += shift;
  box[1] += shift;
  return { story, told, head, box, paper };
}
/** Where the rows of several markers begin, and how high one is. */
const ROW = { h: 76, gap: 12 };
const rowsAt = (n: number) => 1560 - n * (ROW.h + ROW.gap) + ROW.gap;
/** Rows for the markers whose skill the text does not name. */
function markerRows(g: G, tracks: readonly Track[]) {
  tracks.forEach((track, i) => {
    const same = tracks.filter((v) => v.skill === track.skill);
    const nth = same.length > 1 ? ` ${same.indexOf(track) + 1}` : "";
    markerRow(g, track, rowsAt(tracks.length) + i * (ROW.h + ROW.gap), nth);
  });
}
/** The marker of one skill, behind its label. */
function markerRow(g: G, { kind, skill }: Track, y: number, nth = "") {
  const mid = y + ROW.h / 2;
  if (skill) {
    g.font = `bold 32px ${SANS}`;
    const wide = g.measureText(skill + nth).width + 20;
    g.fillStyle = TAGS[skill][0];
    g.fillRect(130, mid - 25, wide, 50);
    g.fillStyle = "#fff9ee";
    g.fillText(skill + nth, 140, mid + 11);
  }
  g.lineWidth = 2;
  g.textAlign = "center";
  for (const [x, words] of [
    [346, "未使用"],
    [930, "已使用"],
  ] as const) {
    g.fillStyle = "#ffffff";
    g.fillRect(x, y, 140, ROW.h);
    g.strokeStyle = "#d9d2c8";
    g.strokeRect(x, y, 140, ROW.h);
    g.fillStyle = INK;
    g.font = `30px ${SANS}`;
    g.fillText(words, x + 70, mid + 11);
  }
  const arrow = (at: number, way: 1 | -1) => {
    const tip = way > 0 ? 912 : 504;
    g.fillRect(504, at - 1.5, 408, 3);
    g.beginPath();
    g.moveTo(tip, at);
    g.lineTo(tip - 18 * way, at - 9);
    g.lineTo(tip - 18 * way, at + 9);
    g.fill();
  };
  g.font = `24px ${SANS}`;
  if (kind === "round") {
    arrow(mid - 8, -1);
    arrow(mid + 9, 1);
    g.fillText("收尾阶段", 708, mid - 17);
    g.fillText("使用行动", 708, mid + 36);
  } else {
    arrow(mid + 4, 1);
    g.fillText("使用行动", 708, mid - 10);
  }
  g.textAlign = "left";
}
const SQUARE = 124;
/** 未使用 and 已使用 with the ways between them, as the official cards do. */
function markers(g: G, kind: Track["kind"], y = 1432) {
  const side = SQUARE;
  g.lineWidth = 2;
  g.textAlign = "center";
  for (const [x, words] of [
    [218, "未使用"],
    [858, "已使用"],
  ] as const) {
    g.fillStyle = "#ffffff";
    g.fillRect(x, y, side, side);
    g.strokeStyle = "#d9d2c8";
    g.strokeRect(x, y, side, side);
    g.fillStyle = INK;
    g.font = `32px ${SANS}`;
    g.fillText(words, x + side / 2, y + side / 2 + 12);
  }
  const arrow = (at: number, way: 1 | -1) => {
    const [a, z] = way > 0 ? [384, 816] : [816, 384];
    g.fillStyle = INK;
    g.fillRect(384, at - 1.5, 432, 3);
    g.beginPath();
    g.moveTo(z, at);
    g.lineTo(z - 22 * way, at - 11);
    g.lineTo(z - 22 * way, at + 11);
    g.fill();
    return (a + z) / 2;
  };
  g.font = `30px ${SANS}`;
  if (kind === "round") {
    g.fillText("收尾阶段", arrow(y + 42, -1), y + 28);
    g.fillText("使用行动", arrow(y + 84, 1), y + 122);
  } else g.fillText("使用行动", arrow(y + 62, 1), y + 102);
  g.textAlign = "left";
}
function dilemma(g: G, p: Painting & { kind: "dilemma" }, tint: string) {
  const words = dilemmaWords(p);
  const shown = text(p, words, p.raw);
  const all = p.tracks ?? [];
  const labels = labelsOf(shown);
  const spots = placed(all, labels);
  // One marker whose skill comes last stands large at the foot, as printed.
  const alone = all.length === 1 && spots[0] === labels.length - 1;
  const inline = all.filter((_, i) => !alone && spots[i] >= 0);
  const tracks = all.filter((v) => !inline.includes(v));
  const style = {
    size: 43,
    least: 21,
    gap: 2,
    signs: 1.1,
    drop: 0.45,
    ...lines(p, 600, "block"),
    bands: inline.map((track): Band => ({
      after: spots[all.indexOf(track)],
      high: (SQUARE * 0.82 + 24) / 43,
      draw: (to, top, size) => {
        // Smaller together with the words, around the middle of the card.
        const k = (size / 43) * 0.82;
        to.translate(600 * (1 - k), top + (8 * size) / 43);
        to.scale(k, k);
        // It stands right behind its skill, so it needs no label.
        markers(to, track.kind, 0);
      },
    })),
  } satisfies TextStyle;
  const end =
    tracks.length > 1
      ? rowsAt(tracks.length) - 20
      : tracks.length
        ? 1412
        : 1566;
  const need = heightOf(g, shown, 960, style);
  const {
    story,
    told,
    head: face,
    box,
    paper,
  } = arrange(g, p, end - need - 92);
  backdrop(g, p, paper + 120);
  strip(g, tint, 210);
  title(g, p.name, p.style.badge ? 570 : 600, 78, 84, 980, "center");
  mark(g, p.style.badge, 1090, 42, 54);
  const [x, y, size] = face;
  g.fillStyle = "#f3edd9";
  g.fillRect(...face);
  g.save();
  g.beginPath();
  g.rect(...face);
  g.clip();
  const own = picture(p.avatar);
  if (own) cover(g, own, face, p.avatar, 0);
  else head(g, p, [x, y, size, size]);
  g.restore();
  if (told) noteBox(g, box, story, NOTE.size);
  sheet(g, paper, 1710 - paper);
  // Large and clear, always on the dark just above the paper.
  g.save();
  g.shadowColor = "#000a";
  g.shadowBlur = 14 * g.getTransform().a;
  g.fillStyle = "#d8d5d1";
  g.font = `italic 900 190px ${NUMERALS}`;
  g.textAlign = "right";
  g.fillText(p.letter, 1162, paper + 6);
  g.restore();
  write(g, shown, [130, paper + 80, 960, end - paper - 80], style);
  if (tracks.length > 1) markerRows(g, tracks);
  else if (tracks.length) markers(g, tracks[0].kind);
  foot(g, 1590, 110, "#1f1d1d");
  places = { head: face, ...(told ? { story: box } : {}), paper };
}
function award(g: G, p: Painting & { kind: "award" }, tint: string) {
  desk(g, 1200);
  strip(g, tint, 210);
  title(g, p.name, p.style.badge ? 570 : 600, 78, 84, 980, "center");
  mark(g, p.style.badge, 1090, 42, 54);
  const story = small(p, "story");
  const told = !empty(story);
  letters(g, (p.style.mark ?? "").toUpperCase(), 970, 1200, 200);
  g.fillStyle = "#fffdf8";
  for (const [x, y] of [
    [300, 200],
    [874, 200],
    [300, told ? 670 : 860],
    [874, told ? 670 : 860],
  ])
    g.fillRect(x, y, 26, 26);
  const own = picture(p.art);
  const box: Box = told ? [390, 232, 420, 420] : [330, 230, 540, 640];
  if (own || p.style.figure) figure(g, p, box);
  else emblem(g, p, box);
  if (told) noteBox(g, [240, 700, 720, 210], story, 36);
  const paper = 960;
  sheet(g, paper, 700);
  const words = tagged(p.text);
  write(g, text(p, words, p.raw), [130, paper + 96, 960, 1570 - paper - 96], {
    size: 42,
    least: 21,
    gap: 2.1,
    signs: 1.1,
    ...lines(
      p,
      600,
      lengthOf(p.text, p.raw) < 20 && !/^\[/.test(words) ? "block" : "left",
    ),
  });
  foot(g, 1590, 110, "#1f1d1d");
}
/** Only the head of a figure, dark on cream. */
function head(g: G, p: Painting, [x, y, w, h]: Box) {
  const image =
    texture(p.style.figure ?? "") ?? texture(ownFigure("expert", p.seed));
  if (!image) return;
  const el = inked(image, "#2b2928");
  const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
  // The top fifth tells where the head is.
  let [sum, n] = [0, 0];
  for (let b = 0; b < el.height * 0.34; b += 4)
    for (let a = 0; a < el.width; a += 4)
      if (data[(b * el.width + a) * 4 + 3] > 128) {
        sum += a;
        n++;
      }
  const cx = n ? sum / n : el.width / 2;
  const side = el.height * 0.52;
  g.drawImage(el, cx - side / 2, -side * 0.06, side, side, x, y, w, h);
}

function event(g: G, p: Painting & { kind: "event" }, tint: string) {
  const plate = texture("metal");
  g.fillStyle = "#2b2422";
  g.fillRect(0, 0, 1200, 848);
  if (plate) g.drawImage(plate, 0, 0, 1200, 848);
  // Camouflage stripes at the upper right.
  g.save();
  g.beginPath();
  g.rect(700, 0, 500, 230);
  g.clip();
  g.fillStyle = "#8d7f74";
  for (let i = 0; i < 7; i++) {
    g.beginPath();
    g.moveTo(660 + i * 90, 240);
    g.bezierCurveTo(720 + i * 90, 170, 690 + i * 90, 80, 790 + i * 90, -10);
    g.lineTo(826 + i * 90, -10);
    g.bezierCurveTo(730 + i * 90, 90, 770 + i * 90, 180, 700 + i * 90, 240);
    g.fill();
  }
  g.restore();
  g.fillStyle = "#171210";
  g.fillRect(0, 0, 74, 848);
  g.fillStyle = "#4b3d38";
  for (let i = 0; i < 6; i++) g.fillRect(14, 380 + i * 24, 34, 13);
  g.save();
  g.beginPath();
  g.rect(74, 0, 1126, 848);
  g.clip();
  g.translate(74, 0);
  g.scale(1126 / 1200, 1);
  sheet(g, 110, 860);
  g.restore();
  g.save();
  g.globalCompositeOperation = "multiply";
  const glow = g.createLinearGradient(0, 848, 0, 380);
  glow.addColorStop(0, mix(tint, "#ffffff", 0.55));
  glow.addColorStop(1, "#ffffff");
  g.fillStyle = glow;
  g.fillRect(74, 330, 1126, 518);
  g.restore();
  g.save();
  g.shadowColor = "#0009";
  g.shadowBlur = 12;
  g.fillStyle = tint;
  g.fillRect(74, 52, 1126, 110);
  g.restore();
  if (picture(p.art) || p.style.figure) {
    // Pale, as the words stand on it.
    const own = picture(p.art);
    const plain = !own && p.style.figure!.startsWith("figure-");
    g.save();
    g.beginPath();
    g.rect(74, 162, 1126, 686);
    g.clip();
    g.globalAlpha = plain ? 0.3 : 0.5;
    if (own)
      spot = cover(g, own, [74, 162, 1126, 686], p.art, 0.5, p.style.fit);
    else if (plain) figure(g, p, [620, 190, 560, 658], "#6b5d50");
    else figure(g, p, [74, 162, 1126, 686]);
    g.restore();
    if (!plain) {
      g.fillStyle = "#fbf3e6b0";
      g.fillRect(74, 162, 1126, 686);
    }
  }
  // Ends before the disc on the right.
  title(g, p.name, 260, 107, 78, 596);
  mark(g, p.style.badge, 1130, 24, 40);
  g.save();
  g.translate(990, 120);
  g.fillStyle = "#1b1613";
  g.strokeStyle = "#c9a43a";
  g.lineWidth = 9;
  g.beginPath();
  g.arc(0, 0, 100, 0, 7);
  g.fill();
  g.stroke();
  drawIcon(
    g,
    RES.find(([v]) => v === p.resource)?.[1] ?? "源岩",
    -80,
    -80,
    160,
  );
  if (p.amount > 1) {
    g.font = `900 72px ${NUMERALS}`;
    g.textAlign = "center";
    g.strokeStyle = "#1b1613";
    g.lineWidth = 14;
    g.lineJoin = "round";
    g.strokeText(`X${p.amount}`, 0, 28);
    g.fillStyle = "#fffdf6";
    g.fillText(`X${p.amount}`, 0, 28);
  }
  g.restore();
  const story = small(p, "story");
  if (!empty(story)) {
    write(g, story, [190, 266, 850, 152], {
      size: 30,
      least: 18,
      color: "#3b332d",
      plain: true,
      gap: 1.55,
    });
    g.strokeStyle = "#9a8f80";
    g.lineWidth = 6;
    for (const [x, d] of [
      [152, 1],
      [1080, -1],
    ]) {
      g.beginPath();
      g.moveTo(x + 18 * d, 272);
      g.lineTo(x, 272);
      g.lineTo(x, 408);
      g.lineTo(x + 18 * d, 408);
      g.stroke();
    }
  }
  const from = story ? 446 : 300;
  g.font = `900 46px ${SANS}`;
  g.fillStyle = INK;
  g.fillText("你的选择…", 168, from + 54);
  g.strokeStyle = "#a83a33";
  g.lineWidth = 5;
  for (const [a, b] of [
    [0, 0.12],
    [5, -0.04],
  ]) {
    g.beginPath();
    g.ellipse(262 + a, from + 40, 132, 44, b - 0.14, 0.3, 6.35);
    g.stroke();
  }
  const top = from + 98;
  const each = Math.min(92, (816 - top) / Math.max(1, p.options.length));
  p.options.forEach((v, i) => {
    const y = top + each * (i + 0.5);
    g.strokeStyle = "#a83a33";
    g.lineWidth = 4.5;
    g.beginPath();
    g.moveTo(150, y - 4);
    g.lineTo(218, y + 1);
    g.moveTo(192, y - 16);
    g.lineTo(219, y + 1);
    g.lineTo(190, y + 14);
    g.stroke();
    write(g, text(p, v, p.raw?.[i]), [240, y - each / 2, 910, each], {
      size: 38,
      least: 18,
      bold: lengthOf(v, p.raw?.[i]) < 18,
      gap: 1.4,
    });
  });
  g.fillStyle = "#3b332d";
  g.font = `17px ${SANS}`;
  g.fillText("同人自制卡 · 非官方", 118, 830);
}

/** What drawing a card has shown about it. */
export type Look = { spot?: Spot; tight: Tight[]; places?: Places };
/** Where the movable things on a dilemma stand. */
export type Places = { head: Box; story?: Box; paper: number };
let places: Places | undefined;
const looks = new WeakMap<HTMLCanvasElement, Look>();
export const lookOf = (el: HTMLCanvasElement) => looks.get(el);
/** Draws one card; pictures must have been prepared before. */
export function paint(p: Painting, scale?: number): HTMLCanvasElement {
  const [w, h, own] = LAYOUT[p.kind];
  const k = scale ?? own;
  const [el, g] = canvas(w * k, h * k);
  g.scale(k, k);
  const tint = p.style.tint ?? ownTint(p);
  const lent = (p.goods ?? []).filter((v) => !ICONS[v.name]);
  for (const v of lent) ICONS[v.name] = { w: 1, draw: goodSign(v), lent: true };
  spot = places = undefined;
  const tight = watchWords();
  const design = p.style.design;
  if (design?.font && !p.style.layout)
    bodyFonts.set(
      g,
      design.font === "serif"
        ? FACES.song
        : design.font === "mono"
          ? "monospace," + SANS
          : SANS,
    );
  try {
    if (p.style.layout) paintLayout(g, p, p.style.layout, w, h);
    else side(g, p, tint);
    if (design) decorateFace(g, p, w, h);
  } finally {
    for (const v of lent) delete ICONS[v.name];
  }
  looks.set(el, { spot, tight, places });
  return el;
}
function decorateFace(g: G, p: Painting, w: number, h: number) {
  const design = p.style.design!;
  const unit = Math.min(w, h) / 1000;
  g.save();
  if (design.frame && design.frame !== "none") {
    g.strokeStyle = design.border ?? design.accent ?? "#ccb584";
    g.lineWidth = 5 * unit;
    g.strokeRect(unit * 6, unit * 6, w - 12 * unit, h - 12 * unit);
    if (design.frame === "double") {
      g.lineWidth = 2 * unit;
      g.strokeRect(unit * 14, unit * 14, w - 28 * unit, h - 28 * unit);
    }
  }
  if (!p.style.layout && design.rarity) {
    const color = design.accent ?? "#f4ca77";
    for (let i = 0; i < design.rarity; i++)
      star(g, w - (33 + i * 35) * unit, 36 * unit, 16 * unit, color);
  }
  const icon = picture(p.logo);
  if (icon) {
    const k = (50 * unit) / Math.max(1, icon.naturalWidth, icon.naturalHeight);
    g.drawImage(
      icon,
      17 * unit,
      17 * unit,
      icon.naturalWidth * k,
      icon.naturalHeight * k,
    );
  }
  g.restore();
}
function side(g: G, p: Painting, tint: string) {
  switch (p.kind) {
    case "role":
      role(g, p, tint);
      break;
    case "facility":
      facility(g, p, tint);
      break;
    case "pattern":
      pattern(g, p, tint);
      break;
    case "company":
      company(g, p, tint);
      break;
    case "expert":
      expert(g, p, tint);
      break;
    case "event":
      event(g, p, tint);
      break;
    case "award":
      award(g, p, tint);
      break;
    default:
      dilemma(g, p, tint);
  }
}
/** Head and upper body of an entrepreneur, for the places that show no card. */
export function portrait(p: Painting, w: number, h: number) {
  const [el, g] = canvas(w, h);
  if (w === h) {
    g.fillStyle = "#efe8d6";
    g.fillRect(0, 0, w, h);
    const own = picture(p.art);
    if (own) cover(g, own, [0, 0, w, h], p.art, 0);
    else head(g, p, [0, 0, w, h]);
    return el;
  }
  g.save();
  g.scale(w / 1200, w / 1200);
  backdrop(g, p, (h / w) * 1200);
  figure(g, p, [60, 90, 1080, (h / w) * 1200 - 90]);
  g.restore();
  return el;
}
