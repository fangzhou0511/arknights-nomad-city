/** The signs printed in rule texts, drawn as shapes so they stay sharp. */
import { gameArt, SANS, texture, type G } from "./kit.ts";

const BLACK = "#0b0a0a";
const GREEN = "#6fa84c";
const RED = "#9a2b26";
const BLUE = "#24376f";
type Point = [number, number];
function shape(g: G, points: Point[], fill: string | CanvasGradient) {
  g.fillStyle = fill;
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}
/** Cuts a thin gap around a shape, then fills it. */
function apart(g: G, points: Point[], fill: string, gap = 7) {
  g.save();
  g.globalCompositeOperation = "destination-out";
  g.lineWidth = gap;
  g.lineJoin = "miter";
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.stroke();
  g.fill();
  g.restore();
  shape(g, points, fill);
}
const down = (x: number, y: number, s = 1): Point[] =>
  [
    [10, 0],
    [26, 0],
    [26, 30],
    [36, 30],
    [18, 52],
    [0, 30],
    [10, 30],
  ].map(([a, b]) => [x + a * s, y + b * s]);
const up = (x: number, y: number, s = 1): Point[] =>
  [
    [18, 0],
    [36, 22],
    [26, 22],
    [26, 52],
    [10, 52],
    [10, 22],
    [0, 22],
  ].map(([a, b]) => [x + a * s, y + b * s]);
const right = (x: number, y: number, s = 1): Point[] =>
  [
    [0, 9],
    [30, 9],
    [30, 0],
    [52, 18],
    [30, 36],
    [30, 27],
    [0, 27],
  ].map(([a, b]) => [x + a * s, y + b * s]);
function cube(g: G, body = BLACK, floor = "#f1a968") {
  shape(
    g,
    [
      [24, 78],
      [34, 72],
      [62, 88],
      [90, 72],
      [100, 78],
      [62, 100],
    ],
    floor,
  );
  shape(
    g,
    [
      [62, 0],
      [95, 18],
      [62, 37],
      [29, 18],
    ],
    body,
  );
  shape(
    g,
    [
      [27, 22],
      [60, 41],
      [60, 80],
      [27, 61],
    ],
    body,
  );
  shape(
    g,
    [
      [97, 22],
      [64, 41],
      [64, 80],
      [97, 61],
    ],
    body,
  );
}
/** The handshake as printed: a light hand from the left, a dark one behind. */
const HANDSHAKE = {
  around:
    "M9.3 3.2L13 5.2L13.2 8.2L21 7.9Q24 6 28 6.2L36 6L39.8 3.2L47.3 17.3L47 18.8L40.8 25.5L36.5 30L30.5 34L27 35L22 36L16 33L9 29L8 20L1.5 18.5Z",
  cuffs:
    "M8.6 3.5Q9.3 2.9 10.2 3.5L12.6 4.9Q13.3 5.5 12.9 6.5L6.6 19.6Q5.9 20.7 4.9 20.2L2 18.7Q1.2 18.1 1.7 17Z M36.4 5.3L39 3.6Q40.1 3 40.7 4.1L47.2 17Q47.7 18.2 46.7 18.8L44.2 20.2Q43 20.8 42.4 19.7L36 6.6Q35.7 5.8 36.4 5.3Z",
  dark: "M13.2 9.8L14.8 8L21 7.9Q22.6 6.6 25 6.2Q28.5 5.9 31 7.2L35 8L40.6 20.2L40 23L40.9 25.2Q40.6 27.2 38 27.9Q37.6 30.2 34.2 30.8Q32.4 34.4 28.6 32.9Q27.2 35.2 24.5 34.5Q23 36.9 20.4 34.1Q17.2 34.8 15.8 31.9Q12.8 32 12 29.2Q9 29.6 8.2 27Q8.4 25.2 10 24.6L10 22.6L8.1 20L9.4 18.7Z",
  light:
    "M12.3 9.8L17.1 9.8L16 16.6Q16.2 18.4 18.6 18.1Q20.6 17.9 21.6 16.2Q22.2 13.6 23.7 12.7Q25 12.1 26.6 13.5L38.6 23.2Q39.6 24.6 38.6 25.8Q37.4 26.9 36.3 26.6Q36.8 28 35.8 29.1Q34.4 30.3 32 29.4Q32.6 30.4 31.7 31.2Q30.2 32.2 28 31Q27.8 32.8 26.2 32.6Q24.4 31.4 22 29.2L20 28L18.1 25.8L15.6 24.8L14.7 22.3L12 21.4L9.4 18Z",
  fingers: "M27.8 20.9L37.4 27.5M25.8 24.7L34 30.6M23.8 28.4L28.7 32.2",
};
function hands(g: G, x: number, y: number, w: number) {
  const k = w / 46;
  const path = (name: keyof typeof HANDSHAKE) => new Path2D(HANDSHAKE[name]);
  g.save();
  g.translate(x - 1.5 * k, y - 3 * k);
  g.scale(k, k);
  g.lineJoin = "round";
  g.lineCap = "round";
  g.fillStyle = BLACK;
  g.strokeStyle = BLACK;
  // The paper shows through the light hand and a thin line around both.
  g.globalCompositeOperation = "destination-out";
  g.lineWidth = 1.4;
  g.fill(path("around"));
  for (const part of ["cuffs", "dark"] as const) g.stroke(path(part));
  g.globalCompositeOperation = "source-over";
  g.fill(path("cuffs"));
  g.fill(path("dark"));
  g.globalCompositeOperation = "destination-out";
  g.fill(path("light"));
  g.globalCompositeOperation = "source-over";
  g.lineWidth = 1.7;
  g.stroke(path("fingers"));
  g.restore();
}
type Icon = {
  w: number;
  draw: (g: G, n: string) => void;
  /** Changes from card to card, so its drawing is not kept. */
  lent?: boolean;
};
const art =
  (name: string, turn = 0) =>
  (g: G) => {
    const image = gameArt(name);
    if (!image) return;
    const k = 100 / Math.max(image.naturalWidth, image.naturalHeight);
    const [w, h] = [image.naturalWidth * k, image.naturalHeight * k];
    g.save();
    g.translate(50, 50);
    g.rotate(turn);
    g.drawImage(image, -w / 2, -h / 2, w, h);
    g.restore();
  };
/** A gold note, folded a little at its end. */
function note(g: G) {
  g.save();
  g.translate(50, 50);
  g.rotate(1.02);
  const gold = g.createLinearGradient(-52, 0, 52, 0);
  for (const [at, color] of [
    [0, "#8d6f14"],
    [0.25, "#e9cf4a"],
    [0.5, "#a98a1c"],
    [0.75, "#d9bb34"],
    [1, "#f4ecc0"],
  ] as const)
    gold.addColorStop(at, color);
  g.fillStyle = "#0005";
  g.fillRect(-50, -20, 104, 48);
  g.fillStyle = gold;
  g.fillRect(-52, -24, 104, 48);
  const image = gameArt("resource-cash");
  if (image) {
    g.globalAlpha = 0.55;
    g.globalCompositeOperation = "multiply";
    g.drawImage(image, -52, -24, 104, 48);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  }
  g.strokeStyle = "#5c4708";
  g.lineWidth = 2.5;
  g.strokeRect(-51, -23, 102, 46);
  g.fillStyle = "#fbf6e2";
  g.fillRect(36, -22, 14, 44);
  g.fillStyle = "#7a2a1c";
  g.fillRect(40, -5, 6, 10);
  g.restore();
}
const hexagon = (cx: number, cy: number, r: number): Point[] =>
  [0, 60, 120, 180, 240, 300].map((a) => [
    cx + r * Math.cos((a * Math.PI) / 180),
    cy + r * 0.98 * Math.sin((a * Math.PI) / 180),
  ]);
export function star(g: G, x: number, y: number, r: number, color: string) {
  g.save();
  g.translate(x, y);
  g.fillStyle = color;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-r * 0.3, -r * 0.62);
    g.lineTo(-r * 0.12, -r * 0.7);
    g.lineTo(0, -r);
    g.lineTo(r * 0.12, -r * 0.7);
    g.lineTo(r * 0.3, -r * 0.62);
    g.closePath();
    g.fill();
    g.rotate((Math.PI * 2) / 5);
  }
  g.restore();
}
export const NUMERALS =
  '"Arial Black","Segoe UI Black","Roboto Black",sans-serif-black,Arial,sans-serif';
/** The scoring badge, in gold for texts and in a card's colour for titles. */
export function badge(
  g: G,
  cx: number,
  cy: number,
  r: number,
  text: string,
  [rim, line, face, burst = "#ffe4a0"]: [
    rim: string | CanvasGradient,
    line: string,
    face: string,
    burst?: string,
  ] = ["#f0c25a", "#c08a2c", "#d3a248"],
) {
  shape(g, hexagon(cx, cy, r), rim);
  shape(g, hexagon(cx, cy, r * 0.84), line);
  shape(g, hexagon(cx, cy, r * 0.76), rim);
  shape(g, hexagon(cx, cy, r * 0.62), line);
  shape(g, hexagon(cx, cy, r * 0.56), face);
  star(g, cx - r * 0.6, cy + r * 0.62, r * 0.42, burst);
  g.save();
  g.fillStyle = "#fffdf6";
  g.font = `900 ${r * (text.length > 2 ? 0.62 : text.length > 1 ? 0.8 : 1)}px ${NUMERALS}`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const m = g.measureText(text);
  g.fillText(
    text,
    cx,
    cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
  );
  g.restore();
}
function disc(g: G, color: string, draw: () => void) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(50, 50, 46, 0, 7);
  g.fill();
  draw();
}
const triangle = (g: G) => {
  // Three bars around the hands, open where they reach out.
  for (const p of [
    [
      [58, 0],
      [78, 35],
      [71, 36],
      [58, 13],
      [45, 36],
      [38, 35],
    ],
    [
      [14, 76],
      [20, 80],
      [12, 93],
      [28, 93],
      [32, 100],
      [0, 100],
    ],
    [
      [102, 76],
      [96, 80],
      [104, 93],
      [88, 93],
      [84, 100],
      [116, 100],
    ],
  ] as Point[][])
    shape(g, p, BLACK);
};
/** The tower in its triangle, with the name across, as on 阿米娅's card. */
function operative(g: G) {
  // Measured on the scan, where it is 1042 wide and 905 high.
  g.save();
  g.scale(1 / 9.05, 1 / 9.05);
  g.translate(-65, -45);
  g.fillStyle = "#978d89";
  g.beginPath();
  for (const [[ax, ay], ...rest] of [
    [
      [587, 45],
      [1107, 950],
      [65, 950],
    ],
    [
      [587, 228],
      [222, 860],
      [952, 860],
    ],
  ] as Point[][]) {
    g.moveTo(ax, ay);
    for (const [x, y] of rest) g.lineTo(x, y);
    g.closePath();
  }
  g.fill("evenodd");
  const blue = "#0f69ae";
  const wing: Point[] = [
    [366, 305],
    [418, 296],
    [430, 372],
    [412, 512],
    [418, 530],
    [440, 548],
    [430, 740],
    [415, 794],
    [362, 812],
    [302, 893],
    [232, 893],
    [232, 880],
    [285, 803],
    [342, 790],
    [395, 548],
    [402, 520],
    [340, 498],
  ];
  apart(g, wing, blue, 26);
  apart(
    g,
    wing.map(([x, y]) => [1174 - x, y]),
    blue,
    26,
  );
  const half: Point[] = [
    [558, 315],
    [552, 389],
    [512, 389],
    [510, 319],
    [454, 326],
    [430, 490],
    [434, 520],
    [496, 548],
    [447, 740],
    [430, 806],
    [374, 826],
    [322, 916],
  ];
  apart(
    g,
    [...half, ...[...half].reverse().map(([x, y]): Point => [1174 - x, y])],
    blue,
    30,
  );
  g.fillStyle = "#1d1c1b";
  g.fillRect(86, 555, 1001, 185);
  g.fillStyle = "#fbfaf4";
  g.font = `900 158px ${SANS}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("干员特派", 587, 652, 900);
  g.restore();
}
export const ICONS: Record<string, Icon> = {
  源岩: { w: 1, draw: art("resource-rock") },
  源石: { w: 1, draw: art("resource-ore") },
  异铁: { w: 1.05, draw: art("resource-iron") },
  至纯源石: { w: 1.02, draw: art("resource-prime") },
  金券: { w: 0.95, draw: note },
  分: { w: 1.1, draw: (g, n) => badge(g, 55, 50, 55, n || "1") },
  放置: {
    w: 1.02,
    draw: (g) => {
      cube(g);
      apart(g, down(0, 40), GREEN);
    },
  },
  移除: {
    w: 1.02,
    draw: (g) => {
      cube(g);
      apart(g, up(0, 36), RED);
    },
  },
  移动: {
    w: 1.02,
    draw: (g) => {
      cube(g);
      apart(g, right(0, 44, 0.96), BLUE);
    },
  },
  替换: {
    w: 1.02,
    draw: (g) => {
      cube(g);
      apart(g, up(17, 40, 0.86), RED, 5);
      apart(g, down(-1, 42, 0.86), GREEN, 5);
    },
  },
  标记: { w: 1, draw: (g) => cube(g, BLACK, "#6d83b8") },
  建设: {
    w: 1.12,
    draw: (g) => {
      g.strokeStyle = BLACK;
      g.fillStyle = BLACK;
      g.lineWidth = 5;
      g.lineJoin = "miter";
      g.beginPath();
      g.moveTo(14, 24);
      g.lineTo(30, 7);
      g.lineTo(98, 7);
      g.moveTo(14, 24);
      g.lineTo(98, 24);
      for (let x = 30; x < 92; x += 17) {
        g.moveTo(x, 8);
        g.lineTo(x + 8.5, 23);
        g.lineTo(x + 17, 8);
      }
      g.stroke();
      g.fillRect(90, 2, 20, 27);
      g.fillRect(80, 24, 9, 72);
      g.fillRect(60, 90, 48, 8);
      g.fillRect(26, 24, 5, 28);
      g.lineWidth = 6;
      g.beginPath();
      g.arc(29, 58, 8, -1.2, 2.6);
      g.stroke();
      g.lineWidth = 7;
      g.strokeRect(3.5, 70, 36, 26);
      g.fillRect(18, 62, 7, 34);
      g.fillRect(3, 58, 7, 38);
    },
  },
  城市移动: {
    w: 1.95,
    draw: (g) => {
      shape(
        g,
        [
          [22, 40],
          [32, 33],
          [25, 24],
          [25, 4],
          [32, 4],
          [32, 24],
          [42, 24],
          [42, 32],
          [52, 38],
          [58, 34],
          [58, 0],
          [67, 0],
          [67, 36],
          [76, 40],
          [76, 22],
          [92, 22],
          [92, 12],
          [110, 12],
          [110, 22],
          [116, 34],
          [124, 34],
          [124, 24],
          [160, 24],
          [162, 14],
          [170, 14],
          [170, 28],
          [178, 34],
          [190, 58],
          [190, 30],
          [195, 30],
          [195, 72],
          [172, 60],
          [172, 74],
          [22, 74],
        ],
        BLACK,
      );
      g.fillStyle = BLACK;
      g.fillRect(22, 79, 104, 5);
      for (let x = 22; x < 122; x += 14) g.fillRect(x, 79, 8, 17);
      g.fillRect(0, 84, 7, 6);
      g.fillRect(9, 74, 8, 8);
      g.fillRect(8, 90, 10, 7);
      apart(g, right(134, 62, 1.08), BLUE, 6);
    },
  },
  提升: {
    w: 1.18,
    draw: (g) => {
      // Three steps up, with the hands before their lower right.
      for (const [top, foot] of [
        [0, 46],
        [26, 73],
        [53, 100],
      ])
        shape(
          g,
          [
            [0, top + 25],
            [45, top],
            [90, top + 25],
            [90, foot],
            [45, foot - 25],
            [0, foot],
          ],
          BLACK,
        );
      hands(g, 21, 32, 96);
    },
  },
  触发: {
    w: 1.18,
    draw: (g) => {
      triangle(g);
      hands(g, 10, 33, 96);
    },
  },
  企业: { w: 1.2, draw: (g) => hands(g, 4, 8, 112) },
  干员特派: { w: 1.152, draw: operative },
  箭头: {
    w: 0.86,
    draw: (g) => {
      g.fillStyle = "#9d2c27";
      g.fillRect(2, 33, 7, 34);
      g.fillRect(12, 33, 24, 34);
      shape(
        g,
        [
          [34, 14],
          [80, 50],
          [34, 86],
        ],
        "#9d2c27",
      );
    },
  },
  公路: {
    w: 2.4,
    draw: (g) => {
      g.fillStyle = "#141313";
      g.fillRect(0, 16, 236, 68);
      for (const y of [16, 78]) {
        g.save();
        g.beginPath();
        g.rect(0, y, 236, 6);
        g.clip();
        for (let x = -6; x < 240; x += 14)
          shape(
            g,
            [
              [x, y + 6],
              [x + 6, y],
              [x + 13, y],
              [x + 7, y + 6],
            ],
            "#d9b13a",
          );
        g.restore();
      }
      g.strokeStyle = "#ddd";
      g.lineWidth = 3;
      g.setLineDash([12, 7]);
      g.beginPath();
      g.moveTo(8, 50);
      g.lineTo(92, 50);
      g.moveTo(146, 50);
      g.lineTo(228, 50);
      g.stroke();
      g.setLineDash([]);
      star(g, 118, 50, 26, "#f1efe8");
    },
  },
  分隔线: {
    // As long as sixteen letters, with a heavier end.
    w: 32,
    draw: (g) => {
      g.fillStyle = "#3a3330";
      g.fillRect(0, 47, 3200, 6);
      g.fillRect(2720, 42, 480, 14);
    },
  },
  一次性: {
    w: 1,
    draw: (g) =>
      disc(g, RED, () => {
        g.fillStyle = "#fff8ec";
        g.font = "bold 72px Georgia,serif";
        g.textAlign = "center";
        g.textBaseline = "alphabetic";
        g.fillText("1", 50, 75);
        g.textAlign = "left";
      }),
  },
  持续: {
    w: 1,
    draw: (g) =>
      disc(g, "#e6a335", () => {
        g.strokeStyle = "#fff8ec";
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(50, 50);
        g.bezierCurveTo(38, 30, 16, 32, 16, 50);
        g.bezierCurveTo(16, 68, 38, 70, 50, 50);
        g.bezierCurveTo(62, 30, 84, 32, 84, 50);
        g.bezierCurveTo(84, 68, 62, 70, 50, 50);
        g.stroke();
      }),
  },
};
/** The building with an arrow beside what a facility does on entering. */
export function entrySign(g: G, x: number, y: number, s: number) {
  g.save();
  g.translate(x, y);
  g.scale(s / 100, s / 100);
  const c = "#5f4c4d";
  shape(
    g,
    [
      [36, 0],
      [60, 13],
      [34, 36],
      [12, 22],
    ],
    c,
  );
  shape(
    g,
    [
      [10, 28],
      [32, 41],
      [32, 90],
      [10, 74],
    ],
    c,
  );
  shape(
    g,
    [
      [38, 40],
      [62, 18],
      [62, 76],
      [38, 88],
    ],
    c,
  );
  g.fillStyle = "#e8e2d6";
  for (const a of [42, 48, 54]) g.fillRect(a, 36 - (a - 42) * 0.7, 3, 44);
  shape(
    g,
    [
      [4, 98],
      [34, 114],
      [84, 94],
      [70, 86],
      [34, 102],
      [16, 92],
    ],
    c,
  );
  shape(
    g,
    [
      [-18, 50],
      [-4, 50],
      [-4, 84],
      [8, 84],
      [-11, 108],
      [-30, 84],
      [-18, 84],
    ],
    c,
  );
  g.restore();
}
const scratch = new Map<string, HTMLCanvasElement>();
/** Icons cut gaps into themselves, so each is made on a sheet of its own. */
export function drawIcon(
  g: G,
  name: string,
  x: number,
  y: number,
  size: number,
  n = "",
) {
  const icon = ICONS[name];
  if (!icon) return;
  const px = Math.max(8, Math.round(size * g.getTransform().a * 1.5));
  const key = `${name}|${n}|${px}`;
  let el = icon.lent ? undefined : scratch.get(key);
  if (!el) {
    el = document.createElement("canvas");
    // A margin on every side for what reaches over the edge.
    const k = px / 100;
    el.width = Math.ceil((icon.w * 100 + 24) * k);
    el.height = Math.ceil(124 * k);
    const c = el.getContext("2d")!;
    c.imageSmoothingQuality = "high";
    c.scale(k, k);
    c.translate(12, 12);
    icon.draw(c, n);
    if (scratch.size > 300) scratch.clear();
    if (!icon.lent) scratch.set(key, el);
  }
  const s = size / 100;
  g.drawImage(el, x - 12 * s, y - 12 * s, (icon.w * 100 + 24) * s, 124 * s);
}
