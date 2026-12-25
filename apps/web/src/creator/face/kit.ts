/** Pictures the card templates are made of, and those the author brought. */
import { assetUrl } from "../../resource-media.ts";

const files = import.meta.glob<string>("../../art/faces/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
const built = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [
    path.replace(/^.*\/|\.webp$/g, ""),
    url,
  ]),
);
export { FIGURES, VIEWS } from "../../../../../packages/shared/card-looks.ts";
export const builtIn = (name: string) => built[name];
/** The same one for the same card, so nothing changes between two looks. */
export function pick<T>(list: readonly T[], seed: string): T {
  let n = 7;
  for (const c of seed) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return list[n % list.length];
}

const loaded = new Map<string, HTMLImageElement | null>();
async function load(src: string) {
  if (loaded.get(src)) return;
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    loaded.set(src, image);
  } catch {
    // Drawn without it; another resource pack may not have this one.
    loaded.set(src, null);
  }
}
const GAME = [
  "resource-rock",
  "resource-ore",
  "resource-iron",
  "resource-prime",
  "resource-cash",
].map((v) => `/assets/${v}.webp`);
let ready: Promise<unknown> | undefined;
export function prepareKit() {
  ready ??= Promise.all([
    ...Object.values(built).map(load),
    ...GAME.map((v) => load(assetUrl(v))),
  ]).then(() => {
    // Asked for again next time when the connection failed.
    if (Object.values(built).some((v) => !loaded.get(v))) ready = undefined;
  });
  return ready;
}
/** Loads what is about to be drawn, by address. */
export const prepare = (list: string[]) =>
  Promise.all(
    [prepareKit(), ...new Set(list)].map((v) =>
      typeof v === "string" ? load(v) : v,
    ),
  );
export const picture = (src: string | undefined) =>
  (src && loaded.get(src)) || undefined;
export const texture = (name: string) => picture(built[name]);
export const gameArt = (name: string) =>
  picture(assetUrl(`/assets/${name}.webp`));

export const SANS =
  '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Sans SC",sans-serif';
export type G = CanvasRenderingContext2D;
export type Box = [x: number, y: number, w: number, h: number];
export function canvas(w: number, h: number): [HTMLCanvasElement, G] {
  const el = document.createElement("canvas");
  el.width = Math.max(1, Math.round(w));
  el.height = Math.max(1, Math.round(h));
  const g = el.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  return [el, g];
}
/**
 * Which part of an official scan holds the illustration. A role's is taken
 * from the very place it is drawn to, so that the heads end where they do in
 * print.
 */
const scanned: [RegExp, Box][] = [
  [/\/oripathy\/(115\d|139[4-7]|1184)\./, [0.26, 0.142, 0.74, 0.43]],
  [/\/role-\d+(-hd)?\.webp$|\/oripathy\//, [0, 0.0882, 1, 0.4824]],
  [/\/operatives\//, [0.022, 0.0882, 0.956, 0.466]],
  // No price is printed over these.
  [/\/cards-166\/(21|32|43|44)\./, [0, 0.16, 1, 0.42]],
  [/\/cards-166\//, [0.26, 0.142, 0.74, 0.43]],
];
/** Where the white emblem is printed on an official board. */
const EMBLEMS: Record<string, Box> = {
  "cards-625/1": [0.1, 0.058, 0.445, 0.1],
  "cards-625/2": [0.05, 0.057, 0.49, 0.107],
  "cards-625/3": [0.1, 0.043, 0.38, 0.13],
  "cards-625/4": [0.02, 0.088, 0.563, 0.055],
  "cards-625/5": [0.085, 0.045, 0.415, 0.125],
  "cards-625/6": [0.08, 0.052, 0.435, 0.11],
  "cards-625/7": [0.05, 0.063, 0.515, 0.083],
  "oripathy/1072": [0.085, 0.028, 0.47, 0.148],
  "oripathy/1191": [0.05, 0.062, 0.215, 0.093],
  "oripathy/1192": [0.055, 0.038, 0.405, 0.146],
};
const lifted = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
/** The emblem alone, off the colour of its board, if that is a scan. */
export function emblemOf(image: HTMLImageElement, src: string) {
  const name = /(cards-625|oripathy)\/\d+/.exec(src)?.[0] ?? "";
  if (!Object.hasOwn(EMBLEMS, name)) return null;
  const known = lifted.get(image);
  if (known) return known;
  const [a, b, c, d] = EMBLEMS[name];
  const [w, h] = [image.naturalWidth, image.naturalHeight];
  const [el, g] = canvas(Math.round(c * w), Math.round(d * h));
  if (name === "oripathy/1192") {
    // A round seal, with the edition's badge in the corner beside it.
    g.ellipse(
      el.width / 2,
      el.height / 2,
      el.width / 2,
      el.height / 2,
      0,
      0,
      7,
    );
    g.clip();
  }
  g.drawImage(image, -a * w, -b * h);
  const part = g.getImageData(0, 0, el.width, el.height);
  const { data } = part;
  const pale = (i: number) => Math.min(data[i], data[i + 1], data[i + 2]);
  const all = [];
  for (let i = 0; i < data.length; i += 44) if (data[i + 3]) all.push(pale(i));
  // Most of the darker half is the plain board.
  const board = all.sort((x, y) => x - y)[Math.floor(all.length / 4)] + 22;
  for (let i = 0; i < data.length; i += 4) {
    const light = (pale(i) - board) / (232 - board);
    data[i + 3] = Math.min(data[i + 3], Math.max(0, light) * 255);
    data[i] = data[i + 1] = data[i + 2] = 255;
  }
  g.putImageData(part, 0, 0);
  lifted.set(image, el);
  return el;
}
/** How the author moved an illustration, by shares of its frame. */
export type Fit = { x?: number; y?: number; zoom?: number; flip?: boolean };
/** Where an illustration went, as far as its frame let it go. */
export type Spot = {
  box: Box;
  x: number;
  y: number;
  least: number;
  /** How far it may be moved, in frames. */
  far: number;
  /** What is shown, to choose a region of it. */
  image: HTMLImageElement | HTMLCanvasElement;
  part: Box;
  /** Lets the frame show at its edges. */
  free: boolean;
  /** The whole picture at a place, measured from the frame's corner. */
  place: (fit: Fit) => { x: number; y: number; w: number; h: number };
  /** The other way round. */
  fit: (at: { x: number; y: number; w: number }) => Fit;
};
const share = (n: number, far = 8) => Math.max(-far, Math.min(far, n));
/** From an author's numbers to the place of the picture, and back. */
function placing(
  [, , w, h]: Box,
  [iw, ih]: [number, number],
  scale: number,
  hang: number,
): Pick<Spot, "place" | "fit"> {
  const fine = (n: number) => Math.round(n * 1000) / 1000;
  return {
    place: ({ x = 0, y = 0, zoom = 1 }) => {
      const [pw, ph] = [iw * scale * zoom, ih * scale * zoom];
      return {
        x: (w - pw) / 2 + x * w,
        y: (h - ph) * hang + y * h,
        w: pw,
        h: ph,
      };
    },
    fit: (at) => {
      const ph = (at.w * ih) / iw;
      return {
        x: fine(share((at.x - (w - at.w) / 2) / w)),
        y: fine(share((at.y - (h - ph) * hang) / h)),
        zoom: fine(at.w / (iw * scale)),
      };
    },
  };
}
/** Draws into a frame, turned round if the author wants it so. */
function turned(g: G, [x, , w]: Box, flip: unknown, draw: () => void) {
  if (!flip) return draw();
  g.save();
  g.translate(2 * x + w, 0);
  g.scale(-1, 1);
  draw();
  g.restore();
}
/** Shows a whole picture in a frame, at its foot or in its middle. */
export function stand(
  g: G,
  image: HTMLImageElement | HTMLCanvasElement,
  box: Box,
  fit: Fit = {},
  foot = true,
): Spot {
  const [x, y, w, h] = box;
  const whole = Math.min(w / image.width, h / image.height);
  const k = whole * (fit.zoom ?? 1);
  const [iw, ih] = [image.width * k, image.height * k];
  const [a, b] = [share(fit.x ?? 0), share(fit.y ?? 0)];
  turned(g, box, fit.flip, () =>
    g.drawImage(
      image,
      x + (w - iw) / 2 + a * w * (fit.flip ? -1 : 1),
      y + (h - ih) / (foot ? 1 : 2) + b * h,
      iw,
      ih,
    ),
  );
  return {
    box,
    x: a,
    y: b,
    least: 0.4,
    far: 1,
    image,
    part: [0, 0, image.width, image.height],
    free: true,
    ...placing(box, [image.width, image.height], whole, foot ? 1 : 0.5),
  };
}
/** Fills a box with a picture, cutting off what is too much. */
export function cover(
  g: G,
  image: HTMLImageElement,
  box: Box,
  src = "",
  focus = 0.5,
  fit: Fit = {},
): Spot {
  const [x, y, w, h] = box;
  const [a, b, c, d] = scanned.find(([re]) => re.test(src))?.[1] ?? [
    0, 0, 1, 1,
  ];
  const [iw, ih] = [image.naturalWidth * c, image.naturalHeight * d];
  const full = Math.max(w / iw, h / ih);
  const scale = full * Math.max(1, fit.zoom ?? 1);
  const [sw, sh] = [w / scale, h / scale];
  // The frame stays full, however far the picture is moved.
  const way = fit.flip ? -1 : 1;
  const inside = (n: number, most: number) => Math.max(0, Math.min(most, n));
  const [midX, midY] = [(iw - sw) / 2, (ih - sh) * focus];
  const left = inside(midX - (way * (fit.x ?? 0) * w) / scale, iw - sw);
  const top = inside(midY - ((fit.y ?? 0) * h) / scale, ih - sh);
  turned(g, box, fit.flip, () =>
    g.drawImage(
      image,
      image.naturalWidth * a + left,
      image.naturalHeight * b + top,
      sw,
      sh,
      x,
      y,
      w,
      h,
    ),
  );
  return {
    box,
    x: share((way * (midX - left) * scale) / w),
    y: share(((midY - top) * scale) / h),
    least: 1,
    far: 8,
    image,
    part: [image.naturalWidth * a, image.naturalHeight * b, iw, ih],
    free: false,
    ...placing(box, [iw, ih], full, focus),
  };
}
/** The outline of a picture filled with one colour. */
export function inked(image: HTMLImageElement, color: string) {
  const [el, g] = canvas(image.naturalWidth, image.naturalHeight);
  g.drawImage(image, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, el.width, el.height);
  return el;
}
const cutouts = new WeakMap<HTMLImageElement, boolean>();
/** A figure without a background may stand in front of the title. */
export function isCutout(image: HTMLImageElement) {
  let known = cutouts.get(image);
  if (known === undefined) {
    const [, g] = canvas(24, 24);
    g.drawImage(image, 0, 0, 24, 24);
    const { data } = g.getImageData(0, 0, 24, 24);
    let clear = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++;
    known = clear > 24;
    cutouts.set(image, known);
  }
  return known;
}
/** A grey picture in one colour, with its shadows left dark. */
export function dyed(name: string, color: string, light = 1.7) {
  const image = texture(name);
  const [el, g] = canvas(image?.naturalWidth ?? 8, image?.naturalHeight ?? 8);
  if (!image) return el;
  g.drawImage(image, 0, 0);
  g.globalCompositeOperation = "multiply";
  g.fillStyle = color;
  g.fillRect(0, 0, el.width, el.height);
  // Dodging with a grey divides by what is left of it, so that light colours
  // come out as light as they are.
  g.globalCompositeOperation = "color-dodge";
  const grey = Math.round(255 * (1 - 1 / light));
  g.fillStyle = `rgb(${grey} ${grey} ${grey})`;
  g.fillRect(0, 0, el.width, el.height);
  g.globalCompositeOperation = "destination-in";
  g.drawImage(image, 0, 0);
  return el;
}
export const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
export const mix = (a: string, b: string, k: number) => {
  const [p, q] = [rgb(a), rgb(b)];
  return `#${p
    .map((v, i) =>
      Math.round(v + (q[i] - v) * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};
/** Draws onto a sheet of its own, scratches it, and lays it on the card. */
export function worn(
  g: G,
  [x, y, w, h]: Box,
  draw: (g: G) => void,
  much = 1,
  shadow = false,
) {
  const k = g.getTransform().a;
  const [el, sheet] = canvas(w * k, h * k);
  sheet.scale(k, k);
  sheet.translate(-x, -y);
  draw(sheet);
  const wear = texture("wear");
  if (wear) {
    sheet.globalCompositeOperation = "destination-out";
    sheet.globalAlpha = much;
    for (let a = 0; a < w; a += 460)
      for (let b = 0; b < h; b += 460)
        sheet.drawImage(wear, x + a - ((x * 7) % 60), y + b, 460, 460);
  }
  g.save();
  if (shadow) {
    g.shadowColor = "#0008";
    g.shadowBlur = 8 * k;
    g.shadowOffsetY = 4 * k;
  }
  g.drawImage(el, x, y, w, h);
  g.restore();
}
