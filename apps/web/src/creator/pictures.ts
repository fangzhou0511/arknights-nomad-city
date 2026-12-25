/** Pictures for cards: the author's own, or a face drawn from the settings. */
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { sheetsOf, type Printed } from "./print.ts";
import { needs, sidesOf } from "./face/card.ts";
import { LAYOUT, lookOf, paint, portrait, type FaceKind } from "./face/draw.ts";
import { prepare } from "./face/kit.ts";
import type { Tight } from "./face/rich.ts";
import { fitsCity, misplacedIn, put } from "./model.ts";
import { sayBlock } from "./words.ts";

export type Shape =
  | "card"
  | "tile"
  | "wide"
  | "board"
  | "square"
  | "bust"
  | "map"
  | "figure"
  | "scene"
  | "logo";
/** Width and height a picture is kept in, near those of the official scans. */
export const SIZES: Record<Shape, [number, number]> = {
  card: [720, 1020],
  tile: [600, 850],
  wide: [930, 600],
  board: [420, 1194],
  square: [360, 360],
  bust: [660, 730],
  map: [2000, 2000],
  figure: [960, 800],
  scene: [960, 912],
  logo: [480, 360],
};
/** Illustrations keep what is see-through; the template shows behind them. */
const CLEAR: Shape[] = ["figure", "scene", "logo"];
const canvas = (w: number, h: number) => {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return [el, el.getContext("2d")!] as const;
};
/** WebP where the browser can write it; elsewhere PNG if clear, or JPEG. */
export function save(el: HTMLCanvasElement, most = 1_000_000, clear = false) {
  for (const type of ["image/webp", clear ? "image/png" : "image/jpeg"])
    for (const quality of [0.88, 0.75, 0.6]) {
      const data = el.toDataURL(type, quality);
      if (data.startsWith(`data:${type}`) && data.length < most) return data;
    }
  throw new Error("这张图压缩后仍然太大，请换一张小一点的");
}
export async function openPicture(file: Blob) {
  if (!/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type))
    throw new Error("请选择图片文件（PNG、JPEG 或 WebP）");
  if (file.size > 30 * 1024 * 1024)
    throw new Error("图片太大，请先缩小到 30 MB 以内");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("这张图片打不开，请换一张");
  }
}
/** An illustration as it is, without empty edges; the card shows its part. */
export function wholeArt(
  picture: ImageBitmap | HTMLCanvasElement,
  sizes = [1200, 900, 640],
): string {
  const small = canvas(200, 200);
  small[1].drawImage(picture, 0, 0, 200, 200);
  const { data } = small[1].getImageData(0, 0, 200, 200);
  let [x1, y1, x2, y2] = [200, 200, 0, 0];
  for (let i = 0; i < 40_000; i++)
    if (data[i * 4 + 3] > 8) {
      const [x, y] = [i % 200, Math.floor(i / 200)];
      [x1, y1] = [Math.min(x1, x), Math.min(y1, y)];
      [x2, y2] = [Math.max(x2, x + 1), Math.max(y2, y + 1)];
    }
  if (x2 <= x1) throw new Error("这张图是全透明的，请换一张");
  const [kx, ky] = [picture.width / 200, picture.height / 200];
  const [w, h] = [(x2 - x1) * kx, (y2 - y1) * ky];
  for (const most of sizes) {
    const k = Math.min(1, most / Math.max(w, h));
    const [el, g] = canvas(
      Math.max(1, Math.round(w * k)),
      Math.max(1, Math.round(h * k)),
    );
    g.imageSmoothingQuality = "high";
    g.drawImage(picture, x1 * kx, y1 * ky, w, h, 0, 0, el.width, el.height);
    try {
      return save(el, 500_000, true);
    } catch {
      // Smaller, then.
    }
  }
  throw new Error("这张图压缩后仍然太大，请换一张小一点的");
}
/**
 * A picture of one thing without the plain colour around it, as drawing
 * programs and AIs hand them out; any other picture stays as it is.
 */
export function withoutBackdrop(picture: ImageBitmap) {
  const k = Math.min(1, 900 / Math.max(picture.width, picture.height));
  const [w, h] = [picture.width, picture.height].map((n) =>
    Math.max(1, Math.round(n * k)),
  );
  const [el, g] = canvas(w, h);
  g.imageSmoothingQuality = "high";
  g.drawImage(picture, 0, 0, w, h);
  const image = g.getImageData(0, 0, w, h);
  const { data } = image;
  const rim: number[] = [];
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) rim.push(y * w, y * w + w - 1);
  if (rim.some((i) => data[i * 4 + 3] < 250)) return picture;
  const middle = [0, 1, 2].map(
    (c) =>
      rim.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[rim.length >> 1],
  );
  const far = (i: number) =>
    Math.hypot(...middle.map((v, c) => data[i * 4 + c] - v));
  if (rim.filter((i) => far(i) < 24).length < rim.length * 0.92) return picture;
  // From the rim inwards, so the same colour inside the thing is kept.
  const gone = new Uint8Array(w * h);
  const next = rim.filter((i) => far(i) < 36);
  for (const i of next) gone[i] = 1;
  while (next.length) {
    const i = next.pop()!;
    const x = i % w;
    for (const [n, there] of [
      [i - 1, x > 0],
      [i + 1, x < w - 1],
      [i - w, i >= w],
      [i + w, i < w * (h - 1)],
    ] as const) {
      if (!there || gone[n]) continue;
      const off = far(n);
      if (off < 36) {
        gone[n] = 1;
        next.push(n);
      } else if (off < 110) {
        // Half thing, half backdrop: see-through by as much.
        gone[n] = 2;
      }
    }
  }
  for (let i = 0; i < gone.length; i++) {
    if (gone[i] === 1) data[i * 4 + 3] = 0;
    if (gone[i] !== 2) continue;
    const part = Math.max(0.15, (far(i) - 36) / 74);
    data[i * 4 + 3] = Math.round(part * 255);
    middle.forEach((v, c) => {
      const at = i * 4 + c;
      data[at] = Math.max(0, Math.min(255, v + (data[at] - v) / part));
    });
  }
  g.putImageData(image, 0, 0);
  return el;
}
/** A piece of scenery of the author's own; small, as many fit in a pack. */
export const propArt = (picture: ImageBitmap, cut: boolean) =>
  wholeArt(cut ? withoutBackdrop(picture) : picture, [560, 420, 300]);
/** An illustration, small enough for a pack to hold many. */
export const saveArt = (el: HTMLCanvasElement, shape: Shape) =>
  save(el, CLEAR.includes(shape) ? 500_000 : 1_000_000, CLEAR.includes(shape));
export type Crop = { zoom: number; x: number; y: number };
/** Fills the frame; `x` and `y` say which part shows, from -1 to 1. */
export function crop(
  picture: ImageBitmap,
  shape: Shape,
  { zoom, x, y }: Crop,
  target?: HTMLCanvasElement,
  [w, h]: [number, number] = SIZES[shape],
) {
  const el = target ?? canvas(w, h)[0];
  el.width = w;
  el.height = h;
  const g = el.getContext("2d")!;
  if (!CLEAR.includes(shape)) {
    g.fillStyle = "#1d2422";
    g.fillRect(0, 0, w, h);
  }
  const cover = Math.max(w / picture.width, h / picture.height);
  const contain = Math.min(w / picture.width, h / picture.height);
  // Below 1 the whole picture comes into view, with a dark edge.
  const scale = zoom >= 1 ? cover * zoom : contain + (cover - contain) * zoom;
  const [pw, ph] = [picture.width * scale, picture.height * scale];
  g.imageSmoothingQuality = "high";
  g.drawImage(
    picture,
    (w - pw) / 2 + (Math.max(0, pw - w) / 2) * x,
    (h - ph) / 2 + (Math.max(0, ph - h) / 2) * y,
    pw,
    ph,
  );
  return el;
}

/** The same frame, with the whole picture lying where it was put. */
export function cutAt(
  picture: ImageBitmap,
  shape: Shape,
  at: { x: number; y: number; w: number; h: number },
  [w, h]: [number, number] = SIZES[shape],
) {
  const [el, g] = canvas(w, h);
  if (!CLEAR.includes(shape)) {
    g.fillStyle = "#1d2422";
    g.fillRect(0, 0, w, h);
  }
  g.imageSmoothingQuality = "high";
  g.drawImage(picture, at.x, at.y, at.w, at.h);
  return el;
}
/**
 * What was cut, while the page is open: cutting again then starts from the
 * whole picture. Later only the part that was kept is there.
 */
const originalsCut = new Map<
  string,
  { picture: ImageBitmap; at: { x: number; y: number; w: number; h: number } }
>();
export function rememberCut(
  data: string,
  cut: {
    picture: ImageBitmap;
    at: { x: number; y: number; w: number; h: number };
  },
) {
  originalsCut.delete(data);
  originalsCut.set(data, cut);
  if (originalsCut.size > 12)
    originalsCut.delete(originalsCut.keys().next().value!);
}
export async function cutAgain(data: string) {
  const known = originalsCut.get(data);
  if (known) return known;
  return { picture: await createImageBitmap(await (await fetch(data)).blob()) };
}

/** Drawn pictures carry this in front of their name and are never edited. */
const DRAWN = "auto-";
const isDrawn = (key: unknown) => String(key ?? "").startsWith(DRAWN);
const kept = new Map<string, string>();
/** The same card gives the same picture without drawing it again. */
function once(what: unknown, draw: () => HTMLCanvasElement) {
  const key = packKey(JSON.stringify(what));
  let data = kept.get(key);
  if (!data) {
    data = save(draw(), 400_000);
    if (kept.size > 240) kept.delete(kept.keys().next().value!);
    kept.set(key, data);
  }
  return data;
}
/** Short and different enough to tell cards of one sitting apart. */
function packKey(text: string) {
  let [a, b] = [7, 11];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b + c, 0x9e3779b1) ^ (b >>> 13);
  }
  return `${text.length}.${a}.${b}`;
}
const pause = () => new Promise((done) => setTimeout(done));

/**
 * Gives every card without a picture a drawn one, so it can be played.
 * `scale` draws them smaller, where they are only looked at.
 */
export async function withFaces(pack: CardPack, scale = 1): Promise<CardPack> {
  const images = { ...pack.images };
  const cards: ModuleDef[] = [];
  for (const def of pack.cards) {
    const open = sidesOf(pack, def).filter((s) => !s.whole);
    const face = def.expert && !def.expert.image;
    if (!open.length) {
      cards.push(def);
      continue;
    }
    await prepare(open.flatMap(needs));
    let next = def;
    const show = (path: string, key: string, data: string) => {
      const name = `${DRAWN}${key}`.slice(0, 40);
      images[name] = data;
      next = put(next, path, name);
    };
    for (const s of open) {
      const size = LAYOUT[s.kind][2] * scale;
      show(
        s.image,
        s.key,
        once([s.painting, size], () => paint(s.painting, size)),
      );
      await pause();
    }
    // The places that show an entrepreneur without the card.
    if (face)
      for (const [part, w, h] of [
        ["avatar", 360, 360],
        ["bust", 660, 730],
      ] as const) {
        const s = open.find((v) => v.kind === "expert")!;
        if (!def.expert![part])
          show(
            `expert.${part}`,
            `${s.key}-${part}`,
            once([part, s.painting, scale], () =>
              portrait(s.painting, w * scale, h * scale),
            ),
          );
      }
    cards.push(next);
  }
  return { ...pack, images, cards };
}
/** A finished pack as something to go on with: drawn faces are let go. */
export function withoutDrawn(pack: CardPack): CardPack {
  if (!Object.keys(pack.images).some(isDrawn)) return pack;
  const go = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(go);
    if (!v || typeof v !== "object") return v;
    const out: Record<string, unknown> = {};
    for (const [key, x] of Object.entries(v)) {
      if (["avatar", "bust", "back"].includes(key) && isDrawn(x)) continue;
      out[key] = key === "image" && isDrawn(x) ? "" : go(x);
    }
    // An event or award may do without a picture.
    if (
      out.image === "" &&
      ("options" in out || !NEEDS_FACE.some((k) => k in out))
    )
      delete out.image;
    return out;
  };
  return {
    ...pack,
    images: Object.fromEntries(
      Object.entries(pack.images).filter(([key]) => !isDrawn(key)),
    ),
    cards: go(pack.cards) as ModuleDef[],
  };
}
/** Only cards that must have a picture have one of these. */
const NEEDS_FACE = [
  ...["strategyText", "cashCost", "description", "effects"],
  ...["dilemmas", "a"],
];
export { faceless } from "../../../../packages/rules/src/mods/draft.ts";

export type Advice = {
  at: string;
  name: string;
  tight?: Tight;
  /** What is odd, where nothing else says so. */
  text?: string;
};
/** What would look or play badly, though nothing about it is wrong. */
export async function adviceFor(pack: CardPack): Promise<Advice[]> {
  const out: Advice[] = [];
  for (const [i, def] of pack.cards.entries()) {
    for (const { path, block, why } of misplacedIn(def))
      out.push({ at: `cards.${i}.${path}`, name: sayBlock(block), text: why });
    def.patterns?.forEach((p, n) => {
      if (p.shape.length && !fitsCity(p.shape))
        out.push({ at: `cards.${i}.patterns.${n}.shape`, name: p.name });
    });
    for (const side of sidesOf(pack, def)) {
      if (side.whole) continue;
      await prepare(needs(side));
      // How the words fit does not depend on the size of the picture.
      const look = lookOf(paint(side.painting, 0.1));
      for (const tight of look?.tight ?? [])
        out.push({ at: `cards.${i}.${side.path}`, name: side.label, tight });
      await pause();
    }
  }
  return out;
}

export type Finished = {
  name: string;
  kind: FaceKind;
  /** How many of it belong to a full set. */
  copies: number;
  el: HTMLCanvasElement;
};
/** Every face of the pack, drawn or brought, one after the other. */
export async function eachFace(
  pack: CardPack,
  address: (path: string) => string,
  take: (face: Finished) => Promise<void> | void,
) {
  const done = await withFaces(pack);
  const add = async (
    name: string,
    image: string | undefined,
    kind: FaceKind,
    copies = 1,
  ) => {
    const src = !image
      ? ""
      : image.startsWith("/")
        ? address(image)
        : done.images[image];
    if (!src) return;
    const picture = new Image();
    picture.src = src;
    await picture.decode();
    const [el, g] = canvas(picture.naturalWidth, picture.naturalHeight);
    g.drawImage(picture, 0, 0);
    await take({ name, kind, copies, el });
  };
  for (const c of done.cards) {
    if (c.expert) await add(c.expert.name, c.expert.image, "expert");
    if (c.company) await add(c.company.name, c.company.image, "company");
    for (const v of c.roles ?? []) await add(v.name, v.image, "role");
    for (const v of c.facilities ?? [])
      await add(v.name, v.image, "facility", v.copies);
    for (const v of c.patterns ?? []) await add(v.name, v.image, "pattern");
    for (const v of c.scenario?.events?.cards ?? [])
      await add(v.name, v.image, "event");
    for (const v of c.scenario?.awards?.cards ?? [])
      await add(v.name, v.image, "award");
    for (const [i, d] of (c.expert?.dilemmas ?? []).entries()) {
      await add(`${c.name}-第${i * 2 + 1}回合A`, d.image, "dilemma");
      await add(`${c.name}-第${i * 2 + 1}回合B`, d.back, "dilemma");
    }
  }
}
const bytesOf = async (el: HTMLCanvasElement, type?: string, q?: number) => {
  const blob = await new Promise<Blob | null>((r) => el.toBlob(r, type, q));
  if (!blob) throw new Error("图片存不下来");
  return new Uint8Array(await blob.arrayBuffer());
};
/** Every face as a PNG file, named after its card. */
export async function cardPictures(
  pack: CardPack,
  address: (path: string) => string,
): Promise<Record<string, Uint8Array<ArrayBuffer>>> {
  const out: Record<string, Uint8Array<ArrayBuffer>> = {};
  await eachFace(pack, address, async ({ name, el }) => {
    const plain = name.replace(/[\\/:*?"<>|\s]+/g, "-");
    let file = `${plain}.png`;
    for (let n = 2; file in out; n++) file = `${plain}-${n}.png`;
    out[file] = await bytesOf(el);
  });
  return out;
}
/** Every face on sheets of A4, at the size of common card sleeves. */
export async function printSheets(
  pack: CardPack,
  address: (path: string) => string,
) {
  const faces: Printed[] = [];
  await eachFace(pack, address, async ({ kind, copies, el }) => {
    // JPEG knows no clear parts; paper is white.
    const g = el.getContext("2d")!;
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, el.width, el.height);
    faces.push({
      kind,
      copies,
      width: el.width,
      height: el.height,
      jpeg: await bytesOf(el, "image/jpeg", 0.92),
    });
  });
  return sheetsOf(faces);
}
