/**
 * Scenery on an author's map: what grows by itself from the ground, clear
 * of every place and road, and what the author put there.
 */
import {
  BUILT,
  isGround,
  NATURE,
  OWN_PROP,
  PROPS,
  shapeOf,
  TRACK,
  viewOf,
  wayOf,
  type GroundKind,
  type PropKind,
} from "../../../packages/rules/src/board-map.ts";
import type { MapDef, MapProp } from "../../../packages/rules/src/types.ts";
import { groundAt, groundPlan, pictureOf, PRINTED } from "./board-ground.ts";
import { dustDepth } from "./board-fog.ts";
import { noise } from "./noise.ts";
import { assetUrl } from "./resource-media.ts";

/**
 * The name of each kind, and how wide its picture is on the map: a moving
 * city is about 57 wide, so what people built beside it stays small.
 */
export const PROP_KINDS: Record<PropKind, { name: string; size: number }> = {
  crystal: { name: "刺出的源石", size: 60 },
  shard: { name: "源石碎晶", size: 32 },
  rock: { name: "岩石", size: 28 },
  cliff: { name: "山脊", size: 58 },
  tree: { name: "树丛", size: 26 },
  pine: { name: "雪松", size: 26 },
  bush: { name: "灌木", size: 16 },
  ice: { name: "冰脊", size: 34 },
  reef: { name: "礁石", size: 34 },
  core: { name: "中枢", size: 46 },
  outpost: { name: "前哨", size: 26 },
  refinery: { name: "精炼厂", size: 28 },
  plant: { name: "种植仓", size: 28 },
  storage: { name: "仓储", size: 30 },
  power: { name: "供电", size: 24 },
  miner: { name: "采矿机", size: 25 },
  tank: { name: "储罐", size: 22 },
  pipe: { name: "管道", size: 30 },
  belt: { name: "传送带", size: 22 },
  pad: { name: "停机坪", size: 26 },
  vehicle: { name: "载具", size: 12 },
  ruin: { name: "废墟", size: 32 },
  ship: { name: "船", size: 28 },
  rig: { name: "海上平台", size: 34 },
};
/** How wide a piece of the author's own is, unless they say otherwise. */
const OWN_SIZE = 40;
export const isOwn = (p: { kind: string }) => p.kind === OWN_PROP;
export const propName = (kind: string) =>
  isProp(kind) ? PROP_KINDS[kind].name : "自己的元素";
/** Looks bent like a sickle: nice to build with, odd when strewn about. */
const CURVED: Partial<Record<PropKind, number>> = {
  crystal: 2,
  shard: 3,
  rock: 2,
  cliff: 1,
  pine: 2,
  tree: 3,
  reef: 2,
};
/** What stands in the sea; all else stands on land. */
const AFLOAT: PropKind[] = ["reef", "ship", "rig"];
const files = import.meta.glob<string>("./art/props/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
/** Four looks of a kind, two by two. */
export const propPicture = (kind: PropKind) =>
  files[`./art/props/${kind}.webp`];
export const isProp = (v: unknown): v is PropKind =>
  PROPS.includes(v as PropKind);
export const propSize = (p: MapProp) =>
  ((isProp(p.kind) ? PROP_KINDS[p.kind].size : isOwn(p) ? OWN_SIZE : 0) *
    (p.size ?? 100)) /
  100;

/**
 * How often something grows on a ground, and what nature puts there. What
 * people built stands only where the author wants it.
 */
const GROWS: Record<GroundKind, [number, ...[PropKind, number][]]> = {
  // The printed ground has stones and originium of its own.
  wild: [0.2, ["bush", 5], ["rock", 1], ["shard", 1]],
  rock: [0.55, ["rock", 5], ["cliff", 2], ["shard", 1], ["bush", 1]],
  snow: [0.55, ["pine", 4], ["ice", 3], ["rock", 3], ["cliff", 1]],
  sand: [0.35, ["rock", 4], ["bush", 4], ["cliff", 1]],
  grass: [0.55, ["tree", 4], ["bush", 4], ["rock", 3]],
  forest: [0.7, ["tree", 7], ["rock", 1]],
  swamp: [0.6, ["bush", 5], ["tree", 3]],
  lava: [0.5, ["crystal", 3], ["shard", 3], ["rock", 2]],
  crystal: [0.7, ["crystal", 5], ["shard", 4], ["rock", 1]],
  ruins: [0.4, ["rock", 1], ["bush", 2], ["shard", 1]],
  plate: [0.08, ["shard", 1]],
  sea: [0.07, ["reef", 1]],
};
/** What may grow on a ground of this map, and how readily. */
function growing(kind: GroundKind, chosen: string[] | undefined) {
  const [often, ...usual] = GROWS[kind];
  if (!chosen) return { often, list: usual };
  const list = chosen
    .filter(isProp)
    .filter((k) => AFLOAT.includes(k) === (kind === "sea"))
    .map((k): [PropKind, number] => [
      k,
      usual.find((v) => v[0] === k)?.[1] ?? 2,
    ]);
  return { often: list.length ? Math.max(often, 0.4) : 0, list };
}
/** How likely each level of `decor` makes a spot bear something. */
const LEVELS = [0, 0.3, 0.6, 1];
/** One candidate for every square this wide. */
const CELL = 32;

const grown = new WeakMap<MapDef, MapProp[]>();
/** What stands on the ground by itself; the same for the same map. */
export function grownProps(map: MapDef): MapProp[] {
  let found = grown.get(map);
  if (!found) grown.set(map, (found = grow(map)));
  return found;
}
function grow(map: MapDef): MapProp[] {
  const plan = groundPlan(map);
  if (!plan?.decor) return [];
  const view = viewOf(map);
  const spot = groundAt(plan);
  const seed = map.scatter ?? 0;
  const grove = noise(seed * 8 + 3, 110);
  /** From 0 to 1, the same for the same square however large the map is. */
  const roll = (i: number, j: number, n: number) => {
    let v = Math.imul(i + 611, 374761393) ^ Math.imul(j + 877, 668265263);
    v = Math.imul(v ^ Math.imul(seed * 8 + n + 1, 1274126177), 1103515245);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  // The sign of a road box stands left of it.
  const frames = [
    ...map.nodes.map((v) => shapeOf(v).frame),
    ...map.roads.map((v) => {
      const f = shapeOf(v).frame;
      return { ...f, x: f.x - 22, w: f.w + 22 };
    }),
  ];
  const lanes = map.roads.flatMap((road) =>
    road.nodes.flatMap((id) => {
      const way = [...wayOf(map, road, id), [road.x, road.y]];
      return way.slice(1).map((to, i) => [way[i], to]);
    }),
  );
  const taken = (map.props ?? []).map((p) => ({
    x: p.x,
    y: p.y,
    r: propSize(p) * 0.4,
  }));
  /** Whether something this large fits here without covering anything. */
  const fits = (x: number, y: number, r: number) =>
    x - r > view.x + 2 &&
    y - r > view.y + 2 &&
    x + r < view.x + view.w - TRACK.right - 2 &&
    y + r < view.y + view.h - TRACK.bottom - 2 &&
    frames.every(
      (f) =>
        Math.hypot(
          Math.max(f.x - x, 0, x - f.x - f.w),
          Math.max(f.y - y, 0, y - f.y - f.h),
        ) >
        r + 3,
    ) &&
    lanes.every(([a, b]) => {
      const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
      const part =
        ((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1);
      const t = Math.max(0, Math.min(1, part));
      return Math.hypot(x - a[0] - ux * t, y - a[1] - uy * t) > r * 0.9 + 7;
    }) &&
    taken.every((o) => Math.hypot(o.x - x, o.y - y) > (o.r + r) * 0.82);
  const out: MapProp[] = [];
  for (let j = Math.floor(view.y / CELL); j * CELL < view.y + view.h; j++)
    for (let i = Math.floor(view.x / CELL); i * CELL < view.x + view.w; i++) {
      const [a, b, c, d, e, f, h] = [0, 1, 2, 3, 4, 5, 6].map((n) =>
        roll(i, j, n),
      );
      const x = (i + a) * CELL;
      const y = (j + b) * CELL;
      if (
        plan.printed &&
        x > PRINTED.x - 20 &&
        x < PRINTED.x + PRINTED.w + 20 &&
        y > PRINTED.y - 20 &&
        y < PRINTED.y + PRINTED.h + 20
      )
        continue;
      const here = spot(x, y);
      if (here.edge > -30) continue;
      const most = here.shares.indexOf(Math.max(...here.shares));
      let kind = plan.regions[most].kind as string;
      if (plan.around && here.shore > -14) {
        if (here.shore < 34) continue;
        kind = plan.around;
      }
      // Together in groves and fields, with open ground between them.
      const lush = Math.max(0, 0.8 + grove(x, y) * 1.6);
      const { often, list } = growing(
        isGround(kind) ? kind : "wild",
        map.grows,
      );
      if (c > often * lush * LEVELS[plan.decor]) continue;
      let left = d * list.reduce((n, v) => n + v[1], 0);
      const [what] = list.find((v) => (left -= v[1]) <= 0) ?? list[0];
      // Where it does not fit, a smaller one may.
      for (const size of [88 + e * 34, 58 + e * 12]) {
        const r = (PROP_KINDS[what].size * size) / 250;
        if (!fits(x, y, r)) continue;
        taken.push({ x, y, r });
        // Not the look of the nearest one of its kind.
        const near = out
          .filter((o) => o.kind === what)
          .sort(
            (p, q) =>
              Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y),
          )[0];
        const looks = [0, 1, 2, 3].filter(
          (n) => n !== CURVED[what] && n !== near?.look,
        );
        const look = looks[Math.floor(f * looks.length)];
        // What was built stands squarely.
        const turn = BUILT.includes(what as (typeof BUILT)[number])
          ? Math.floor(h * 4) * 90
          : Math.floor(h * 360);
        out.push({
          kind: what,
          look,
          turn,
          x: Math.round(x),
          y: Math.round(y),
          size: Math.round(size),
          ...(Math.floor(f * 8) % 2 ? { flip: true } : {}),
        });
        break;
      }
    }
  return out;
}

/** What lies flat on the ground goes below what stands on it. */
const LAYERS: Record<string, number> = { pad: 0, belt: 1, pipe: 1 };
export const stacked = (list: MapProp[]) =>
  list
    .map((prop, index) => ({ prop, index }))
    .filter((v) => isProp(v.prop.kind) || (isOwn(v.prop) && v.prop.image))
    .sort((a, b) => (LAYERS[a.prop.kind] ?? 2) - (LAYERS[b.prop.kind] ?? 2));

type Tone = readonly [number, number, number];
/** The colour of each ground, seen from far away. */
const GROUND_TONES: Partial<Record<GroundKind, Tone>> = {
  wild: [134, 122, 128],
  rock: [124, 115, 113],
  snow: [146, 156, 168],
  sand: [172, 154, 133],
  grass: [112, 113, 77],
  forest: [70, 82, 54],
  swamp: [84, 84, 62],
  lava: [70, 66, 65],
  crystal: [92, 85, 80],
  ruins: [124, 121, 117],
  plate: [100, 100, 98],
};
/** The usual colour of what nature grows, and how much the ground tells. */
const TAKES_ON: Partial<Record<PropKind, { from: Tone; part: number }>> = {
  rock: { from: [117, 108, 104], part: 0.75 },
  cliff: { from: [109, 95, 84], part: 0.75 },
  bush: { from: [118, 95, 75], part: 0.5 },
  tree: { from: [72, 76, 47], part: 0.3 },
  pine: { from: [99, 104, 97], part: 0.15 },
};
/** The colour of the ground at a spot, red under the dust. */
export function toneOf(map: MapDef) {
  const plan = groundPlan(map);
  if (!plan) return () => undefined;
  const spot = groundAt(plan);
  const deep = dustDepth(map);
  return (x: number, y: number): Tone | undefined => {
    const { shares, shore } = spot(x, y);
    if (plan.around === "sea" && shore > 0) return undefined;
    const out = [0, 0, 0];
    plan.regions.forEach(({ kind }, i) => {
      const tone = GROUND_TONES[kind === "board" ? "wild" : kind];
      tone?.forEach((v, n) => (out[n] += v * shares[i]));
    });
    const red = deep && deep(x, y) < 0 ? [0.62, 0.4, 0.38] : [1, 1, 1];
    return [out[0] * red[0], out[1] * red[1], out[2] * red[2]];
  };
}
/** The widths a picture is brought down through, by halves at most. */
export function halvings(from: number, to: number) {
  const out: number[] = [];
  const last = Math.max(1, Math.round(Math.min(from, to)));
  for (let w = from / 2; w > last; w /= 2) out.push(Math.round(w));
  return [...out, last];
}
/** A picture brought down in steps, so that nothing of it flickers. */
function shrunk(
  image: HTMLImageElement,
  [x, y, w, h]: readonly [number, number, number, number],
  wide: number,
) {
  let el: HTMLCanvasElement | undefined;
  for (const width of halvings(w, wide)) {
    const next = document.createElement("canvas");
    next.width = width;
    next.height = Math.max(1, Math.round((h * width) / w));
    const g = next.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    if (el) g.drawImage(el, 0, 0, next.width, next.height);
    else g.drawImage(image, x, y, w, h, 0, 0, next.width, next.height);
    el = next;
  }
  return el!;
}

/**
 * One piece as it stands on the map, `scale` pixels to a unit: turned, in
 * the colour of its ground, and lit from the top left however it is turned.
 */
export function stampOf(
  image: HTMLImageElement,
  p: MapProp,
  scale: number,
  ground: Tone | undefined,
  /** Pictures already brought down to size. */
  small = new Map<string, HTMLCanvasElement>(),
) {
  const { naturalWidth: w, naturalHeight: h } = image;
  const size = propSize(p) * scale;
  const look = p.look ?? 0;
  const part = isOwn(p)
    ? ([0, 0, w, h] as const)
    : ([
        ((look % 2) * w) / 2,
        (Math.floor(look / 2) * h) / 2,
        w / 2,
        h / 2,
      ] as const);
  const wide = (size * part[2]) / Math.max(part[2], part[3]);
  const high = (size * part[3]) / Math.max(part[2], part[3]);
  // Pieces of nearly the same size share one.
  const near = Math.ceil(wide / 6) * 6;
  const key = [image.src, look, near].join();
  let picture = small.get(key);
  if (!picture) small.set(key, (picture = shrunk(image, part, near)));
  const side = Math.ceil(Math.hypot(wide, high)) + 2;
  const el = document.createElement("canvas");
  el.width = el.height = side;
  const g = el.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  const put = () => {
    g.save();
    g.translate(side / 2, side / 2);
    g.rotate(((p.turn ?? 0) * Math.PI) / 180);
    if (p.flip) g.scale(-1, 1);
    g.drawImage(picture, -wide / 2, -high / 2, wide, high);
    g.restore();
  };
  put();
  if (!NATURE.includes(p.kind as (typeof NATURE)[number])) return el;
  // Its thin edge gets a colour of its own first; the paint below would
  // show through it otherwise.
  for (let i = 0; i < 5; i++) put();
  const fill = (
    how: GlobalCompositeOperation,
    paint: string | CanvasGradient,
  ) => {
    g.globalCompositeOperation = how;
    g.fillStyle = paint;
    g.fillRect(0, 0, side, side);
  };
  const takes = TAKES_ON[p.kind as PropKind];
  if (takes && ground) {
    const ratio = ground.map(
      (v, n) => 1 + takes.part * ((v * 1.05) / takes.from[n] - 1),
    );
    const most = Math.max(1, ...ratio);
    fill(
      "multiply",
      `rgb(${ratio.map((v) => Math.round((255 * v) / most)).join()})`,
    );
    const lift = Math.round(255 * (1 - 1 / most));
    if (lift) fill("color-dodge", `rgb(${lift},${lift},${lift})`);
  }
  const half = Math.max(wide, high) * 0.36;
  const [from, to] = [side / 2 - half, side / 2 + half];
  const light = g.createLinearGradient(from, from, to, to);
  light.addColorStop(0, "rgba(255, 246, 238, 0.5)");
  light.addColorStop(0.45, "rgba(128, 128, 128, 0)");
  light.addColorStop(1, "rgba(14, 14, 44, 0.85)");
  fill("soft-light", light);
  g.globalCompositeOperation = "destination-in";
  put();
  return el;
}
/** Where the picture of a piece is found. */
export const propSource = (
  p: MapProp,
  own: (image: string) => string = assetUrl,
) => (isOwn(p) ? own(p.image!) : propPicture(p.kind as PropKind));

/** Draws scenery in units of the map. */
export async function drawProps(
  g: CanvasRenderingContext2D,
  list: MapProp[],
  tone: ReturnType<typeof toneOf> = () => undefined,
  /** Where a picture of the author's own is found. */
  own?: (image: string) => string,
) {
  const known = stacked(list).map((v) => v.prop);
  const from = (p: MapProp) => propSource(p, own);
  const art = new Map(
    await Promise.all(
      [...new Set(known.map(from))].map(
        async (src) =>
          // One lost picture does not take the others with it.
          [src, await pictureOf(src).catch(() => undefined)] as const,
      ),
    ),
  );
  const scale = g.getTransform().a;
  const small = new Map<string, HTMLCanvasElement>();
  g.save();
  // A shadow is measured in pixels and does not turn with what casts it.
  g.shadowColor = "rgba(10, 9, 18, 0.66)";
  for (const p of known) {
    const image = art.get(from(p));
    if (!image) continue;
    const stamp = stampOf(image, p, scale, tone(p.x, p.y), small);
    // Large things stand higher and throw a longer shadow.
    const tall = Math.min(1.7, 0.7 + propSize(p) / 60) * scale;
    g.shadowOffsetX = SHADOW.x * tall;
    g.shadowOffsetY = SHADOW.y * tall;
    g.shadowBlur = SHADOW.blur * 2 * tall;
    const side = stamp.width / scale;
    g.drawImage(stamp, p.x - side / 2, p.y - side / 2, side, side);
  }
  g.restore();
}
export const SHADOW = { x: 1.8, y: 2.2, blur: 1.4 };
/** Where originium glows out of the ground, the largest first. */
export const glowsOf = (map: MapDef) =>
  [...grownProps(map), ...(map.props ?? [])]
    .filter((p) => p.kind === "crystal" || p.kind === "shard")
    .map((p) => ({ x: p.x, y: p.y, size: propSize(p) }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 16);
