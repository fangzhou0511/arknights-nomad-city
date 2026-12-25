/**
 * The ground of an author's map. The map only names one for each region;
 * where it lies follows from the places, so it moves along with them and
 * a pack holds no picture of it.
 */
import { useEffect, useState } from "react";
import {
  EDGES,
  GROUNDS,
  isGround,
  regionOf,
  shapeOf,
  TRACK,
  viewOf,
  type EdgeKind,
  type GroundKind,
} from "../../../packages/rules/src/board-map.ts";
import type { MapDef } from "../../../packages/rules/src/types.ts";
import { dustDepth, RED_FROM } from "./board-fog.ts";
import { FOG, isPrinted, isWider, printedBoard } from "./board-layout.ts";
import { drawProps, grownProps, toneOf } from "./board-props.ts";
import { noise } from "./noise.ts";
import { assetUrl } from "./resource-media.ts";

export const GROUND_NAMES: Record<GroundKind, string> = {
  wild: "官方荒地",
  rock: "岩地",
  snow: "雪原",
  sand: "沙漠",
  grass: "草原",
  forest: "森林",
  swamp: "沼泽",
  lava: "焦土",
  crystal: "源石矿区",
  plate: "工业地台",
  ruins: "废墟",
  sea: "海",
};
export const EDGE_NAMES: Record<EdgeKind, string> = {
  cut: "切角",
  hex: "六角",
  oval: "椭圆",
  land: "跟着陆地",
};
const files = import.meta.glob<string>("./art/grounds/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
/** The ground under the printed boards, red soil on its left. */
const WILDERNESS = "/assets/terrain-margin-v1.webp";
/** A piece of a ground, to paint with or to show in a list. */
export const groundPicture = (kind: GroundKind) =>
  kind === "wild" ? assetUrl(WILDERNESS) : files[`./art/grounds/${kind}.webp`];

/** The part of a printed board that shows; the rest of it is cut away. */
export const PRINTED = { x: 45, y: 46, w: 915, h: 913 };
/** What to paint: `board` is the ground that goes on from a printed board. */
type Paint = GroundKind | "board";
/** The regions a ground can be chosen for: those that hold a drawn place. */
export const landsOf = (map: MapDef) =>
  [
    ...new Set(
      map.nodes.filter((n) => !isPrinted(map, n)).map((n) => regionOf(n.id)),
    ),
  ].sort();
/** What the ground is painted from, or null where the plain one stays. */
export function groundPlan(map: MapDef) {
  const printed = !!printedBoard(map.image ?? "");
  if (map.image && !printed) return null;
  const chosen = (region: string) => {
    const kind = map.regions?.[region]?.ground;
    return isGround(kind) ? kind : undefined;
  };
  const around = isGround(map.around) ? map.around : undefined;
  const edge = EDGES.find((v) => v === map.edge);
  const lands = landsOf(map);
  if (
    !map.nodes.length ||
    !(around || edge || map.decor || isWider(map) || lands.some(chosen))
  )
    return null;
  // A toll box keeps the ground of its region, a little less firmly.
  const sites = [
    ...map.nodes.map((n) => ({ site: n, far: 0 })),
    ...map.roads.map((r) => ({ site: r, far: 34 })),
  ].filter(({ site }) => !isPrinted(map, site));
  return {
    view: viewOf(map),
    printed,
    around,
    edge,
    grain: map.grain ?? 0,
    decor: map.decor ?? 0,
    regions: [
      ...(printed
        ? [{ id: "", kind: "board" as Paint, frames: [{ ...PRINTED, far: 0 }] }]
        : []),
      ...lands.map((id) => ({
        id,
        kind: (chosen(id) ?? "wild") as Paint,
        frames: sites
          .filter(({ site }) => regionOf(site.id) === id)
          .map(({ site, far }) => ({ ...shapeOf(site).frame, far })),
      })),
    ],
  };
}
export type GroundPlan = NonNullable<ReturnType<typeof groundPlan>>;

/** How far the land reaches past a place, and how far that can waver. */
const REACH = 62;
const WAVE = [22, 11, 5] as const;
/** The width over which one ground turns into the next. */
const BLEND = 11;
/** How far the line between two grounds strays from halfway. */
const STRAY = [
  [150, 58],
  [58, 26],
] as const;
/** Several distances as one, without a crease where they are the same. */
const ROUND = 16;
/** Says of any spot how far it is from land and what grows there. */
export function groundAt(plan: GroundPlan) {
  const shift = [130, 52, 19].map((size, i) => [
    noise(plan.grain * 8 + i, size),
    noise(plan.grain * 8 + i + 4, size),
  ]);
  const stray = plan.regions.map((_, n) =>
    STRAY.map(
      ([size, far], i) =>
        [noise(plan.grain * 8 + 1000 + n * 16 + i, size), far] as const,
    ),
  );
  const near = new Array<number>(plan.regions.length);
  return (x: number, y: number) => {
    let [px, py] = [x, y];
    shift.forEach(([a, b], i) => {
      px += a(x, y) * WAVE[i];
      py += b(x, y) * WAVE[i];
    });
    let least = Infinity;
    let round = 0;
    plan.regions.forEach(({ frames }, i) => {
      let best = Infinity;
      for (const f of frames) {
        const dx = Math.max(f.x - px, 0, px - f.x - f.w);
        const dy = Math.max(f.y - py, 0, py - f.y - f.h);
        const far = Math.sqrt(dx * dx + dy * dy) + f.far;
        best = Math.min(best, far);
        round += Math.exp(-far / ROUND);
      }
      near[i] = best;
      least = Math.min(least, best);
    });
    // Next to a place its own ground stays, away from it the line strays.
    let first = Infinity;
    if (near.length > 1)
      near.forEach((d, i) => {
        const free = Math.min(1, d / 60);
        for (const [f, far] of stray[i]) d += f(x, y) * far * free;
        near[i] = d;
        first = Math.min(first, d);
      });
    else first = least;
    let sum = 0;
    const shares = near.map((d) => {
      const share = Math.exp((first - d) / BLEND);
      sum += share;
      return share;
    });
    // Too far out for the sum there is only the distance itself.
    const far = round > 1e-9 ? -ROUND * Math.log(round) : least;
    return {
      /** Below zero on land. */
      shore: far - REACH,
      /** What is lost of the board here, below zero for nothing. */
      edge: Math.min(edgeAt(plan, x, y, far), least - 44),
      shares: shares.map((v) => v / sum),
    };
  };
}
/** How far a spot is outside of what the board is cut out to. */
function edgeAt({ view, edge }: GroundPlan, x: number, y: number, far: number) {
  if (!edge) return -1000;
  if (edge === "land") return far - 88;
  const [w, h] = [(view.w - TRACK.right) / 2, (view.h - TRACK.bottom) / 2];
  const [dx, dy] = [Math.abs(x - view.x - w), Math.abs(y - view.y - h)];
  if (edge === "oval")
    return (
      (Math.pow(Math.pow(dx / w, 2.5) + Math.pow(dy / h, 2.5), 0.4) - 1) *
        Math.min(w, h) +
      6
    );
  const side = Math.max(dx - w, dy - h) + 6;
  // Six corners, two of them left and right; or the four cut off.
  const slope =
    edge === "hex"
      ? (dx + (dy / h) * w * 0.3 - w) * 0.95
      : (dx + dy - w - h + Math.min(w, h) * 0.34) * 0.707;
  return Math.max(side, slope + 4);
}

/** Lets the page go on when this piece of work has taken long enough. */
function breather() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < 30) return;
    await new Promise((go) => setTimeout(go));
    since = performance.now();
  };
}
/** Reads a slow but smooth function between spots `gap` apart. */
function between(
  { x: left, y: top, w, h }: GroundPlan["view"],
  f: (x: number, y: number) => number,
  gap: number,
) {
  const side = Math.ceil(w / gap) + 3;
  const values = new Float32Array(side * (Math.ceil(h / gap) + 3)).fill(NaN);
  const at = (i: number, j: number) => {
    const n = j * side + i;
    if (Number.isNaN(values[n]))
      values[n] = f(left + (i - 1) * gap, top + (j - 1) * gap);
    return values[n];
  };
  return (x: number, y: number) => {
    const [u, v] = [(x - left) / gap + 1, (y - top) / gap + 1];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [p, q] = [u - i, v - j];
    return (
      (at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) +
      (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q
    );
  };
}
const step = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const sheet = (w: number, h: number) => {
  const el = document.createElement("canvas");
  [el.width, el.height] = [w, h];
  const g = el.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  return [el, g] as const;
};
const pictures = new Map<string, Promise<HTMLImageElement>>();
/** A picture ready to draw; asked for again when the connection failed. */
export function pictureOf(src: string) {
  let found = pictures.get(src);
  if (!found) {
    const image = new Image();
    image.src = src;
    found = image.decode().then(() => image);
    found.catch(() => pictures.delete(src));
    pictures.set(src, found);
  }
  return found;
}
/** Pixels to a unit of the map; a large map gets no more of them in all. */
export function sharpness(view: GroundPlan["view"], wanted: number) {
  return Math.min(wanted, wanted * Math.sqrt(1.1e6 / (view.w * view.h)));
}
type G = CanvasRenderingContext2D;
/** Tiles of `w` × `h` units from where the map begins, turned over or not. */
function tiles(
  g: G,
  { x, y, w, h }: GroundPlan["view"],
  tile: { x: number; y: number; w: number; h: number },
  turn: boolean,
  draw: () => void,
) {
  const first = (from: number, at: number, size: number) =>
    Math.floor((from - at) / size);
  for (let i = first(x, tile.x, tile.w); tile.x + i * tile.w < x + w; i++)
    for (let j = first(y, tile.y, tile.h); tile.y + j * tile.h < y + h; j++) {
      const [a, b] = [turn && i % 2 !== 0, turn && j % 2 !== 0];
      g.save();
      g.translate(
        tile.x + (i + (a ? 1 : 0)) * tile.w,
        tile.y + (j + (b ? 1 : 0)) * tile.h,
      );
      g.scale(a ? -1 : 1, b ? -1 : 1);
      draw();
      g.restore();
    }
}
/** The side of a tile of our own grounds. */
const TILE = 560;
/** The part of the printed ground without its red soil. */
const CLEAR = { x: 400, y: 0, w: 600, h: 1000 };
/** How much of it goes into fading each edge over into the one opposite. */
const JOIN = 70;
const WILD = { w: CLEAR.w - JOIN, h: CLEAR.h - JOIN };
const joined = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
/** The clear part as a tile that goes on into itself, never mirrored. */
function wildTile(art: HTMLImageElement) {
  const old = joined.get(art);
  if (old) return old;
  const s = art.naturalWidth / 1000;
  const [w, h, m] = [CLEAR.w * s, CLEAR.h * s, JOIN * s].map(Math.round);
  const [whole, first] = sheet(w, h);
  first.drawImage(art, CLEAR.x * s, CLEAR.y * s, w, h, 0, 0, w, h);
  /** What lies past the far edge fades out from the near one inwards. */
  const wrap = (from: HTMLCanvasElement, across: boolean) => {
    const [fw, fh] = [from.width, from.height];
    const [tw, th] = across ? [fw - m, fh] : [fw, fh - m];
    const [strip, g] = sheet(across ? m : fw, across ? fh : m);
    g.drawImage(from, across ? m - fw : 0, across ? 0 : m - fh);
    const fade = g.createLinearGradient(0, 0, across ? m : 0, across ? 0 : m);
    fade.addColorStop(0, "#000");
    fade.addColorStop(1, "#0000");
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = fade;
    g.fillRect(0, 0, fw, fh);
    const [el, out] = sheet(tw, th);
    out.drawImage(from, 0, 0);
    out.drawImage(strip, 0, 0);
    return el;
  };
  const tile = wrap(wrap(whole, true), false);
  joined.set(art, tile);
  return tile;
}
function cover(
  g: G,
  view: GroundPlan["view"],
  kind: Paint,
  art: HTMLImageElement,
) {
  if (kind === "board") {
    // Mirrored past its edges, where next to nothing of it is left.
    const all = { x: 0, y: 0, w: 1000, h: 1000 };
    tiles(g, view, all, true, () => g.drawImage(art, 0, 0, 1000.5, 1000.5));
    return;
  }
  const wild = kind === "wild";
  const { w, h } = wild ? WILD : { w: TILE, h: TILE };
  const picture = wild ? wildTile(art) : art;
  tiles(g, view, { x: 0, y: 0, w, h }, false, () =>
    g.drawImage(picture, 0, 0, w + 0.5, h + 0.5),
  );
}
/** The light of the printed board: clear, a little rosy, deep shadows. */
function grade(g: G, view: GroundPlan["view"], kind: Paint) {
  if (kind === "wild" || kind === "board") return;
  const box = [view.x, view.y, view.w, view.h] as const;
  const [contrast, light] = TONES[kind] ?? [0.3, 0.12];
  g.save();
  g.globalCompositeOperation = "soft-light";
  g.globalAlpha = contrast;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(g.canvas, 0, 0);
  g.restore();
  g.globalAlpha = Math.abs(light);
  g.fillStyle = light > 0 ? "#fff2ee" : "#1a1416";
  g.fillRect(...box);
  g.restore();
}
/** How much more contrast and light a ground of our own needs. */
const TONES: Partial<Record<Paint, [number, number]>> = {
  snow: [0.25, -0.12],
  lava: [0.2, 0.3],
  crystal: [0.3, 0.42],
  forest: [0.3, 0.3],
  swamp: [0.3, 0.34],
  grass: [0.35, 0.28],
  rock: [0.4, 0.34],
  ruins: [0.4, 0.2],
  plate: [0.3, 0.2],
  sand: [0.4, 0.12],
  sea: [0.3, 0.1],
};
/** How strongly the hills show; what was built is flat. */
const RELIEF: Partial<Record<Paint, number>> = {
  board: 0,
  plate: 0,
  ruins: 0.4,
  forest: 0.5,
};
/** Where the sea throws up sand; elsewhere rock or snow meets the water. */
const SANDY: Paint[] = ["wild", "board", "sand", "grass", "forest", "swamp"];
/** Fine noise from -1 to 1 on a sheet that goes on into itself. */
const GRAIN = 256;
const grainOf = (seed: number, sizes: readonly number[]) => {
  const out = new Float32Array(GRAIN * GRAIN);
  let total = 0;
  sizes.forEach((size, n) => {
    const side = GRAIN / size;
    const part = 1 / (n + 1);
    total += part;
    const dots = noise(seed + n * 7, 1);
    for (let j = 0; j < GRAIN; j++)
      for (let i = 0; i < GRAIN; i++) {
        const [a, b] = [Math.floor(i / size), Math.floor(j / size)];
        const [u, v] = [step(0, size, i % size), step(0, size, j % size)];
        const [c, d] = [(a + 1) % side, (b + 1) % side];
        out[j * GRAIN + i] +=
          part *
          ((dots(a, b) * (1 - u) + dots(c, b) * u) * (1 - v) +
            (dots(a, d) * (1 - u) + dots(c, d) * u) * v);
      }
  });
  return out.map((v) => v / total);
};
/** What shows where the board has been cut away. */
const TABLE = "#1c2523";

/** Paints the part of a map on show, `scale` pixels to a unit. */
export async function paintGround(map: MapDef, wanted: number) {
  const plan = groundPlan(map)!;
  const { view } = plan;
  const scale = sharpness(view, wanted);
  // The printed ground loses its red soil a little way out of the board.
  const names: Paint[] = [
    ...new Set<Paint>([
      ...plan.regions.map((r) => r.kind),
      ...(plan.printed ? (["wild"] as const) : []),
    ]),
  ];
  const srcOf = (k: Paint) => groundPicture(k === "board" ? "wild" : k);
  const wantedArt = [...names, ...(plan.around ? [plan.around] : [])];
  const art = new Map(
    await Promise.all(
      wantedArt.map(async (k) => [k, await pictureOf(srcOf(k))] as const),
    ),
  );
  const rest = breather();
  // What grows where is worked out on spots this far apart; the lines
  // between grounds, of the coast and the edge are drawn finer than that.
  const gap = Math.max(7, Math.sqrt((view.w * view.h) / 18000));
  const cols = Math.ceil(view.w / gap);
  const rows = Math.ceil(view.h / gap);
  const [dx, dy] = [view.w / cols, view.h / rows];
  const blank = (n: number) => new Uint8ClampedArray(n * 4);
  // Every ground is laid twice, the second time shifted and in patches, so
  // that its tiles do not stand out.
  const patches = blank(cols * rows);
  const patch = noise(plan.grain * 8 + 5, 120);
  const relief = blank(cols * rows);
  const hills = [210, 84, 34].map((size, i) =>
    noise(plan.grain * 8 + 2000 + i, size),
  );
  const height = (x: number, y: number) =>
    hills[0](x, y) + hills[1](x, y) * 0.5 + hills[2](x, y) * 0.12;
  // One row and column more on every side, to read between them.
  const wide = cols + 2;
  const field = () => new Float32Array(wide * (rows + 2));
  const [shore, rim, soil, slow, sandy] = [0, 1, 2, 3, 4].map(field);
  const masks = names.map(field);
  const spot = groundAt(plan);
  const deep = dustDepth(map);
  const dust = deep && between(view, deep, 12);
  const drift = noise(plan.grain * 8 + 6, 45);
  const calm = noise(plan.grain * 8 + 7, 74);
  const shares = names.map(() => 0);
  const kindOf = plan.regions.map((r) => names.indexOf(r.kind));
  const redFrom = RED_FROM[map.fog === FOG[3] ? 3 : 4];
  const [board, wild] = [names.indexOf("board"), names.indexOf("wild")];
  for (let j = -1; j <= rows; j++) {
    await rest();
    for (let i = -1; i <= cols; i++) {
      const [x, y] = [view.x + (i + 0.5) * dx, view.y + (j + 0.5) * dy];
      const here = spot(x, y);
      const cell = (j + 1) * wide + i + 1;
      shore[cell] = here.shore;
      rim[cell] = here.edge;
      slow[cell] = calm(x, y);
      if (dust) soil[cell] = dust(x, y) + drift(x, y) * 13;
      shares.fill(0);
      here.shares.forEach((v, n) => (shares[kindOf[n]] += v));
      if (board >= 0) {
        const out = Math.max(48 - x, x - 952, 48 - y, y - 952);
        // Above the red soil on its left the board is as grey as the rest.
        const grey = x < 420 ? step(redFrom + 25, redFrom - 5, y) : 0;
        const kept =
          shares[board] * (1 - grey) * step(58, 0, out + drift(x, y) * 14);
        shares[wild] += shares[board] - kept;
        shares[board] = kept;
      }
      // Each is laid over those before it, so it only covers its own part.
      let sum = 0;
      shares.forEach((v, n) => {
        sum += v;
        masks[n][cell] = sum > 0.002 ? v / sum : 0;
        if (SANDY.includes(names[n])) sandy[cell] += v;
      });
      if (i < 0 || j < 0 || i === cols || j === rows) continue;
      const at = (j * cols + i) * 4;
      patches[at + 3] = 255 * step(-0.12, 0.12, patch(x, y));
      // Slopes towards the light at the top left, and away from it. What
      // was printed has slopes of its own.
      const plain = shares.reduce(
        (sum, v, n) =>
          sum + v * (plan.printed && n === wild ? 0 : (RELIEF[names[n]] ?? 1)),
        0,
      );
      const slope = (height(x + 9, y + 9) - height(x - 9, y - 9)) * 1.9;
      relief[at] = relief[at + 1] = relief[at + 2] = slope > 0 ? 255 : 0;
      relief[at + 3] =
        255 * plain * Math.min(slope > 0 ? 0.3 : 0.5, Math.abs(slope));
    }
  }
  /** Fine spots to one of those on a side. */
  const FINE = 4;
  const fine = { w: cols * FINE, h: rows * FINE };
  type Read = (a: Float32Array) => number;
  /**
   * Goes over the fine spots, reading the fields between their values.
   * Where `known` tells from the four around it, nothing is worked out.
   */
  const each = async (
    out: Uint8ClampedArray,
    by: Float32Array,
    known: (least: number, most: number) => number | undefined,
    draw: (at: number, read: Read, grain: number, i: number, j: number) => void,
  ) => {
    let [n, p, q] = [0, 0, 0];
    const read: Read = (a) =>
      (a[n] * (1 - p) + a[n + 1] * p) * (1 - q) +
      (a[n + wide] * (1 - p) + a[n + wide + 1] * p) * q;
    // Squares between four of the spots, half of one over at every side.
    const half = Math.floor(FINE / 2);
    for (let row = 0; row <= rows; row++) {
      await rest();
      for (let col = 0; col <= cols; col++) {
        n = row * wide + col;
        const [a, b, c, d] = [by[n], by[n + 1], by[n + wide], by[n + wide + 1]];
        const same = known(Math.min(a, b, c, d), Math.max(a, b, c, d));
        if (same === 0) continue;
        for (let v = 0; v < FINE; v++) {
          const j = row * FINE + v - half - 1;
          if (j < 0 || j >= fine.h) continue;
          q = (j + 0.5) / FINE + 0.5 - row;
          for (let u = 0; u < FINE; u++) {
            const i = col * FINE + u - half - 1;
            if (i < 0 || i >= fine.w) continue;
            const at = j * fine.w + i;
            if (same !== undefined) {
              out[at * 4 + 3] = same;
              continue;
            }
            p = (i + 0.5) / FINE + 0.5 - col;
            draw(at, read, (j % GRAIN) * GRAIN + (i % GRAIN), i, j);
          }
        }
      }
    }
  };
  const rough = grainOf(plan.grain * 8 + 3000, [32, 16, 8]);
  const speck = grainOf(plan.grain * 8 + 3100, [16, 8, 4]);
  const layer = (data: Uint8ClampedArray<ArrayBuffer>, w = cols) => {
    const h = data.length / 4 / w;
    const [el, g] = sheet(w, h);
    g.putImageData(new ImageData(data, w, h), 0, 0);
    return el;
  };
  const size = [
    Math.round(view.w * scale),
    Math.round(view.h * scale),
  ] as const;
  /** A sheet to draw on in units of the map. */
  const paper = () => {
    const [el, g] = sheet(...size);
    g.setTransform(
      size[0] / view.w,
      0,
      0,
      size[1] / view.h,
      (-view.x * size[0]) / view.w,
      (-view.y * size[1]) / view.h,
    );
    return [el, g] as const;
  };
  const box = [view.x, view.y, view.w, view.h] as const;
  const [one, brush] = paper();
  const [two, again] = paper();
  const [ground, g] = paper();
  /** Covers the first sheet with a ground. */
  const lay = (kind: Paint) => {
    const picture = art.get(kind)!;
    brush.globalCompositeOperation = "source-over";
    brush.clearRect(...box);
    cover(brush, view, kind, picture);
    // What joins the printed board has to go on as it began there.
    if (kind === "board") return;
    const { w, h } = kind === "wild" ? WILD : { w: TILE, h: TILE };
    const [sx, sy] = [w * 0.37, h * 0.61];
    again.globalCompositeOperation = "source-over";
    again.clearRect(...box);
    again.save();
    again.translate(sx, sy);
    cover(again, { ...view, x: view.x - sx, y: view.y - sy }, kind, picture);
    again.restore();
    again.globalCompositeOperation = "destination-in";
    again.drawImage(layer(patches), ...box);
    brush.drawImage(two, ...box);
    grade(brush, view, kind);
  };
  const LIGHT = 2;
  const lit = { w: cols * LIGHT, h: rows * LIGHT };
  const [small, reader] = sheet(lit.w, lit.h);
  /** How light every part of a sheet is, next to the rest of it. */
  const lightOf = (from: HTMLCanvasElement) => {
    reader.clearRect(0, 0, lit.w, lit.h);
    reader.drawImage(from, 0, 0, lit.w, lit.h);
    const { data } = reader.getImageData(0, 0, lit.w, lit.h);
    const out = new Float32Array(lit.w * lit.h);
    let sum = 0;
    for (let i = 0, at = 0; i < out.length; i++, at += 4)
      sum += out[i] =
        (data[at] * 0.35 + data[at + 1] * 0.5 + data[at + 2] * 0.15) / 255;
    const mean = sum / out.length;
    for (let i = 0; i < out.length; i++) out[i] -= mean;
    return out;
  };
  const share = FINE / LIGHT;
  const near = (i: number, j: number) =>
    Math.floor(j / share) * lit.w + Math.floor(i / share);
  /** The light of the grounds laid so far. */
  let light: Float32Array | undefined;
  for (const [n, kind] of names.entries()) {
    await rest();
    lay(kind);
    // The printed ground alone fades over into more of itself.
    const lights =
      names.length > 1 || dust || plan.around ? lightOf(one) : null;
    if (n) {
      // Where two grounds meet, what stands out of each of them stays: no
      // haze between them, but stones in the sand and grass in the cracks.
      const cut = blank(fine.w * fine.h);
      const soft = plan.printed && kind === "wild";
      const [above, below] = [lights, light!];
      const sure = (a: number, b: number) =>
        b < 0.002 ? 0 : a > 0.998 ? 255 : undefined;
      await each(cut, masks[n], sure, (at, read, k, i, j) => {
        let m = read(masks[n]);
        if (above && !soft) {
          const spot = near(i, j);
          const bump = (above[spot] - below[spot]) * 1.5 + rough[k] * 0.55;
          m = step(0.34, 0.66, m + bump * 4 * m * (1 - m));
        }
        cut[at * 4 + 3] = m * 255;
      });
      brush.globalCompositeOperation = "destination-in";
      brush.drawImage(layer(cut, fine.w), ...box);
      if (above)
        for (let j = 0, at = 0; j < lit.h; j++)
          for (let i = 0; i < lit.w; i++, at++)
            if (cut[(j * share * fine.w + i * share) * 4 + 3] > 127)
              below[at] = above[at];
    } else if (lights) light = lights;
    g.drawImage(one, ...box);
  }
  g.globalCompositeOperation = "soft-light";
  g.drawImage(layer(relief), ...box);
  g.globalCompositeOperation = "source-over";
  if (dust) {
    const red = blank(fine.w * fine.h);
    const clear = (a: number) => (a > 60 ? 0 : undefined);
    await each(red, soil, clear, (at, read, k, i, j) => {
      const depth = read(soil) + rough[k] * 14 - light![near(i, j)] * 34;
      red.set([112, 34, 22, 165 * step(6, -7, depth)], at * 4);
    });
    g.globalCompositeOperation = "multiply";
    g.drawImage(layer(red, fine.w), ...box);
    g.globalCompositeOperation = "source-over";
  }
  if (plan.around) {
    const sea = plan.around === "sea";
    lay(plan.around);
    const land = blank(fine.w * fine.h);
    const coast = blank(fine.w * fine.h);
    const above = sea ? null : light!;
    const below = above && lightOf(one);
    // Nothing but land, or nothing but water.
    const sure = (a: number, b: number) =>
      b < -50 ? 255 : a > 110 ? 0 : undefined;
    await each(land, shore, sure, (at, read, k, i, j) => {
      const s = read(shore) + rough[k] * 11;
      if (above && below) {
        const spot = near(i, j);
        const bump = (above[spot] - below[spot]) * 44;
        land[at * 4 + 3] = 255 * step(4, -4, s - bump);
        return;
      }
      land[at * 4 + 3] = 255 * step(2, -2, s);
      if (s < -24 || s > 84) return;
      const [far, bare] = [read(slow), 1 - read(sandy)];
      let [r, g, b, a] = [0, 0, 0, 0];
      if (s < -1.5) {
        // Wet along the water, and sand behind it in some of the bays.
        const beach = step(
          -5 - 15 * step(-0.3, 0.7, far),
          -1,
          s + speck[k] * 5,
        );
        const wet = step(-5, 0, s);
        a = Math.max(beach * 0.62 * (1 - bare), wet * 0.5);
        const w = wet * (0.35 + 0.65 * bare);
        [r, g, b] = [214 - 160 * w, 194 - 142 * w, 154 - 108 * w];
      } else {
        // Shoals of changing width, and broken lines of foam.
        const shoal = step(46 + far * 26, 0, s + speck[k] * 5);
        const swash =
          step(-1.5, 1.2, s) *
          step(4.6, 1.2, s) *
          step(-0.75, 0.25, speck[k] + far * 0.5);
        const wave =
          step(2.6, 0, Math.abs(s - 12 - far * 7 - rough[k] * 5)) *
          step(-0.1, 0.6, speck[k] + far * 0.4) *
          0.2;
        const foam = Math.max(swash * 0.62, wave);
        a = foam + (1 - foam) * shoal * shoal * 0.42;
        const f = foam / (a || 1);
        [r, g, b] = [96 + 140 * f, 176 + 68 * f, 170 + 72 * f];
      }
      coast.set([r, g, b, a * 255], at * 4);
    });
    g.globalCompositeOperation = "destination-in";
    g.drawImage(layer(land, fine.w), ...box);
    g.globalCompositeOperation = "destination-over";
    g.drawImage(one, ...box);
    g.globalCompositeOperation = "source-over";
    if (sea) g.drawImage(layer(coast, fine.w), ...box);
  }
  if (plan.edge) {
    const kept = blank(fine.w * fine.h);
    const shade = blank(fine.w * fine.h);
    const sure = (_: number, b: number) => (b < -20 ? 255 : undefined);
    await each(kept, rim, sure, (at, read, k) => {
      const e = read(rim) + rough[k] * 6;
      kept[at * 4 + 3] = 255 * step(1.8, -1.8, e);
      // A cliff: light along the rim, and a shadow on the table below.
      const tone = e < 0 ? 255 : 0;
      const a =
        e < 0
          ? 0.26 * step(-5, -1, e) * step(0.5, -0.5, e)
          : 0.6 * step(26, 0, e);
      shade.set([tone, tone, tone, a * 255], at * 4);
    });
    g.globalCompositeOperation = "destination-in";
    g.drawImage(layer(kept, fine.w), ...box);
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = TABLE;
    g.fillRect(...box);
    g.globalCompositeOperation = "source-over";
    g.drawImage(layer(shade, fine.w), ...box);
  }
  await rest();
  await drawProps(g, grownProps(map), toneOf(map));
  for (const el of [one, two, small]) el.width = el.height = 0;
  return ground;
}

/** The last few pictures painted, by what they were painted from. */
const kept = new Map<string, Promise<string>>();
const KEEP = 8;
function painted(
  key: string,
  paint: () => Promise<HTMLCanvasElement>,
  type: string,
) {
  let url = kept.get(key);
  if (!url) {
    url = paint().then(async (el) => {
      const blob = await new Promise<Blob | null>((done) =>
        el.toBlob(done, type, 0.9),
      );
      if (!blob) throw new Error("地面存不成图片");
      const image = new Image();
      image.src = URL.createObjectURL(blob);
      // Ready to show at once, so nothing blinks when it takes its place.
      await image.decode();
      return image.src;
    });
    url.catch(() => kept.delete(key));
  }
  kept.delete(key);
  kept.set(key, url);
  for (const old of kept.keys()) {
    if (kept.size <= KEEP) break;
    void kept.get(old)!.then(
      (v) => URL.revokeObjectURL(v),
      () => {},
    );
    kept.delete(old);
  }
  return url;
}
/**
 * A picture painted from what `key` says: null where there is none or it
 * could not be painted, "" until it is ready. A change keeps the last one
 * on show in the meantime, and a run of changes is painted once.
 */
function usePainted(
  key: string,
  paint: () => Promise<HTMLCanvasElement>,
  type: string,
) {
  const [made, setMade] = useState<string | null>("");
  useEffect(() => {
    if (!key) return;
    let left = false;
    const timer = setTimeout(
      () =>
        painted(key, paint, type).then(
          (url) => !left && setMade(url),
          () => !left && setMade(null),
        ),
      made ? 150 : 0,
    );
    return () => {
      left = true;
      clearTimeout(timer);
    };
    // The key says all there is to say about the picture.
  }, [key]);
  return key ? made : null;
}
/** The painted ground of a map, over all of its part on show. */
export function useGround(map: MapDef | undefined, scale = 2) {
  const plan = map && groundPlan(map);
  // Nothing else of a map changes its ground.
  const key = plan
    ? JSON.stringify([
        scale,
        plan,
        map.nodes.map((n) => [n.tier, n.x, n.y]),
        map.roads.map((r) => [r.nodes, r.x, r.y, plan.decor && r.paths]),
        plan.decor && [map.props, map.grows, map.scatter],
      ])
    : "";
  return usePainted(key, () => paintGround(map!, scale), "image/jpeg");
}
/** The scenery the author put on a map, over its part on show. */
export function useProps(map: MapDef | undefined, scale = 2) {
  const key = map?.props?.length
    ? JSON.stringify([
        scale,
        viewOf(map),
        map.props,
        // Nature takes on the colour of the ground, also under the dust.
        groundPlan(map),
        map.nodes.map((n) => [n.tier, n.x, n.y]),
      ])
    : "";
  return usePainted(key, () => paintProps(map!, scale), "image/webp");
}
async function paintProps(map: MapDef, wanted: number) {
  const view = viewOf(map);
  const scale = sharpness(view, wanted);
  const [el, g] = sheet(Math.round(view.w * scale), Math.round(view.h * scale));
  g.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
  await drawProps(g, map.props!, toneOf(map));
  return el;
}
