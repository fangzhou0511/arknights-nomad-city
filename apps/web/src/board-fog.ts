/**
 * The dust over the red places. The printed boards have it traced by hand;
 * around the red places of an author's map the outline is worked out here.
 */
import {
  regionOf,
  shapeOf,
  viewOf,
} from "../../../packages/rules/src/board-map.ts";
import type { MapDef } from "../../../packages/rules/src/types.ts";
import { FOG } from "./board-layout.ts";
import { noise } from "./noise.ts";

type Box = { x: number; y: number; w: number; h: number };
type Point = [number, number];
export type Dust = {
  outline: string;
  /** Where the clouds and the specks drift. */
  box: Box;
  /** The middle of the sign that says when it lifts. */
  sign: { x: number; y: number };
};
const PRINTED_BOX = { x: 46, y: 157, w: 442, h: 622 };
export const PRINTED_DUST: Record<3 | 4, Dust> = {
  3: { outline: FOG[3], box: PRINTED_BOX, sign: { x: 214, y: 546 } },
  4: { outline: FOG[4], box: PRINTED_BOX, sign: { x: 260, y: 465 } },
};
/** How far the dust reaches past a red place, and the step it is traced in. */
const REACH = 46;
const STEP = 14;
const ROUND = 16;
const SIGN = { w: 136, h: 38 };

const away = (f: Box, x: number, y: number) =>
  Math.hypot(
    Math.max(f.x - x, 0, x - f.x - f.w),
    Math.max(f.y - y, 0, y - f.y - f.h),
  );
const apart = (a: Box, b: Box) =>
  Math.hypot(
    Math.max(a.x - b.x - b.w, 0, b.x - a.x - a.w),
    Math.max(a.y - b.y - b.h, 0, b.y - a.y - a.h),
  );
function alongside([ax, ay]: Point, [bx, by]: Point, x: number, y: number) {
  const [dx, dy] = [bx - ax, by - ay];
  const part = Math.max(
    0,
    Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(x - ax - dx * part, y - ay - dy * part);
}

const made = new WeakMap<MapDef, Dust | null>();
/** The dust of a map; `null` where nothing is red. */
export function dustOf(map: MapDef): Dust | null {
  const known = made.get(map);
  if (known !== undefined) return known;
  const printed = ([3, 4] as const).find((n) => map.fog === FOG[n]);
  const dust = printed ? grown(drifted(printed, map), map) : traced(map);
  made.set(map, dust);
  return dust;
}
/** The places an author added to a printed board, red ones above all. */
const addedRed = (map: MapDef): MapDef => ({
  ...map,
  fog: undefined,
  nodes: map.nodes.filter((n) => n.tier !== "red" || !n.shape),
});
/** The top of the red soil on the left edge of the printed boards. */
export const RED_FROM = { 3: 165, 4: 196 };
/** With more land on its left, the dust drifts a little way onto it. */
function drifted(count: 3 | 4, map: MapDef): Dust {
  const dust = PRINTED_DUST[count];
  if (viewOf(map).x >= 0) return dust;
  const [from, to] = [RED_FROM[count], count === 3 ? 719 : 766];
  const at = (part: number) => Math.round(from + (to - from) * part);
  const edge =
    ` C24 ${to} 4 ${at(0.95)} 6 ${at(0.86)}` +
    ` C8 ${at(0.76)} -16 ${at(0.72)} -12 ${at(0.6)}` +
    ` C-8 ${at(0.48)} 12 ${at(0.44)} 6 ${at(0.32)}` +
    ` C2 ${at(0.2)} -6 ${at(0.08)} 46 ${from}Z`;
  const { x, w } = dust.box;
  return {
    ...dust,
    outline: dust.outline.replace(/Z$/, edge),
    box: { ...dust.box, x: -16, w: x + w + 16 },
  };
}
/** The dust of a printed board, and that over red places added to it. */
function grown(dust: Dust, map: MapDef): Dust {
  const more = traced(addedRed(map));
  if (!more) return dust;
  const [a, b] = [dust.box, more.box];
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return {
    outline: `${dust.outline} ${more.outline}`,
    box: {
      x,
      y,
      w: Math.max(a.x + a.w, b.x + b.w) - x,
      h: Math.max(a.y + a.h, b.y + b.h) - y,
    },
    sign: dust.sign,
  };
}
/** The closed lines around the red places, before they are smoothed. */
export function dustRings(map: MapDef): Point[][] {
  const { view, depth } = field(map);
  // One row more on every side, always clear, closes each line.
  const cols = Math.ceil(view.w / STEP) + 1;
  const rows = Math.ceil(view.h / STEP) + 1;
  const spot = (i: number, j: number): Point => [
    Math.min(view.x + view.w, Math.max(view.x, view.x + (i - 0.5) * STEP)),
    Math.min(view.y + view.h, Math.max(view.y, view.y + (j - 0.5) * STEP)),
  ];
  const values = Array.from({ length: cols + 1 }, (_, i) =>
    Array.from({ length: rows + 1 }, (_, j) =>
      i === 0 || j === 0 || i === cols || j === rows ? 1 : depth(...spot(i, j)),
    ),
  );
  // Walks the squares with the dust on the left; each edge crossed once.
  const next = new Map<string, { to: string; at: Point }>();
  const cross = (a: Point, b: Point): [string, Point] => {
    const [va, vb] = [values[a[0]][a[1]], values[b[0]][b[1]]];
    const part = va / (va - vb);
    const [pa, pb] = [spot(...a), spot(...b)];
    const key = [a, b]
      .map((v) => v.join())
      .sort()
      .join("|");
    return [
      key,
      [pa[0] + (pb[0] - pa[0]) * part, pa[1] + (pb[1] - pa[1]) * part],
    ];
  };
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const corners: Point[] = [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j + 1],
      ];
      const inside = corners.map(([a, b]) => values[a][b] < 0);
      const ins: [string, Point][] = [];
      const outs: [string, Point][] = [];
      corners.forEach((a, n) => {
        const m = (n + 1) % 4;
        if (inside[n] === inside[m]) return;
        (inside[n] ? outs : ins).push(cross(a, corners[m]));
      });
      ins.forEach(([key, at], n) => next.set(key, { to: outs[n][0], at }));
    }
  const rings: Point[][] = [];
  while (next.size) {
    const ring: Point[] = [];
    let key = next.keys().next().value!;
    for (let step = next.get(key); step; step = next.get(key)) {
      next.delete(key);
      ring.push(step.at);
      key = step.to;
    }
    if (ring.length > 5) rings.push(ring);
  }
  return rings;
}
/**
 * How far inside the dust a spot lies: below zero is under it. A printed
 * board already shows its own red soil.
 */
export function dustDepth(map: MapDef) {
  const { closed, depth } = field(map.fog ? addedRed(map) : map);
  return closed.length ? depth : null;
}
/** Below zero under the dust: near a red place and nearer than an open one. */
function field(map: MapDef) {
  const view = viewOf(map);
  const tier = new Map(map.nodes.map((n) => [n.id, n.tier]));
  const frames = (red: boolean) =>
    map.nodes
      .filter((n) => (n.tier === "red") === red)
      .map((n) => shapeOf(n).frame);
  const [closed, open] = [frames(true), frames(false)];
  const middle = new Map(
    map.nodes.map((n) => {
      const f = shapeOf(n).frame;
      return [n.id, [f.x + f.w / 2, f.y + f.h / 2] as Point];
    }),
  );
  // A road between two red places lies in the dust as well.
  const lanes = map.roads.flatMap((r) => {
    const red = r.nodes.filter((id) => tier.get(id) === "red");
    return red.length < 2
      ? []
      : red.map((id): [Point, Point] => [middle.get(id)!, [r.x, r.y]]);
  });
  const near = (x: number, y: number) => [
    ...closed.map((f) => away(f, x, y)),
    ...lanes.map(([a, b]) => alongside(a, b, x, y) + 12),
  ];
  // It drifts: the outline wavers, and fills the corners between places.
  const winds = [0, 1].map((n) => [noise(40 + n, 120), noise(50 + n, 46)]);
  const depth = (x: number, y: number) => {
    const [px, py] = winds.map(
      ([a, b], n) => [x, y][n] + a(x, y) * 20 + b(x, y) * 9,
    );
    let sum = 0;
    for (const v of near(px, py)) sum += Math.exp(-v / ROUND);
    return Math.max(
      (sum > 1e-9 ? -ROUND * Math.log(sum) : 400) - REACH,
      (Math.min(...near(x, y)) -
        Math.min(1e4, ...open.map((f) => away(f, x, y)))) *
        0.8,
    );
  };
  return { view, closed, depth };
}
function traced(map: MapDef): Dust | null {
  const { view, closed, depth } = field(map);
  if (!closed.length) return null;
  const rings = dustRings(map);
  const all = rings.flat();
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
  const box = {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
  // The sign goes where it hides the least.
  const frames = [...map.nodes, ...map.roads].map((v) => shapeOf(v).frame);
  const center = {
    x: closed.reduce((n, f) => n + f.x + f.w / 2, 0) / closed.length,
    y: closed.reduce((n, f) => n + f.y + f.h / 2, 0) / closed.length,
  };
  let sign = { x: closed[0].x + closed[0].w / 2, y: closed[0].y - 14 };
  let best = -Infinity;
  for (let x = view.x + SIGN.w / 2; x <= view.x + view.w - SIGN.w / 2; x += 12)
    for (let y = view.y + SIGN.h / 2; y <= view.y + view.h - SIGN.h; y += 12) {
      if (depth(x, y) >= 0) continue;
      const here = { x: x - SIGN.w / 2, y: y - SIGN.h / 2, ...SIGN };
      const room = Math.min(...frames.map((f) => apart(here, f)), 12);
      const score = room * 40 - Math.hypot(x - center.x, y - center.y);
      if (score > best) [best, sign] = [score, { x, y }];
    }
  return {
    outline: map.fog ?? rings.map(smoothRing).join(" "),
    box,
    sign,
  };
}
/** A closed line through every other point, rounded. */
function smoothRing(ring: Point[]) {
  const points = ring.filter((_, i) => !(i % 2));
  const at = (i: number) => points[(i + points.length) % points.length];
  const say = (n: number) => n.toFixed(1);
  let d = `M${say(at(0)[0])} ${say(at(0)[1])}`;
  points.forEach((p1, i) => {
    const [p0, p2, p3] = [at(i - 1), at(i + 1), at(i + 2)];
    d += ` C${say(p1[0] + (p2[0] - p0[0]) / 6)} ${say(p1[1] + (p2[1] - p0[1]) / 6)} ${say(p2[0] - (p3[0] - p1[0]) / 6)} ${say(p2[1] - (p3[1] - p1[1]) / 6)} ${say(p2[0])} ${say(p2[1])}`;
  });
  return `${d}Z`;
}
/** The regions a map has, in order, with every place in each. */
export function regionsOf(map: MapDef) {
  const out = new Map<string, string[]>();
  for (const { id } of [...map.nodes, ...map.roads])
    out.set(regionOf(id), [...(out.get(regionOf(id)) ?? []), id]);
  return [...out].sort(([a], [b]) => a.localeCompare(b));
}
