/** Every change the map editor makes, as plain steps from one map to the next. */
import {
  GROUNDS,
  MAP_LIMITS,
  MAP_VIEWS,
  middle,
  regionOf,
  shapeOf,
  TRACK,
  viewOf,
  wayOf,
  wayThrough,
  type GroundKind,
} from "../../../../packages/rules/src/board-map.ts";
import { EVENTS } from "../../../../packages/rules/src/data.ts";
import type { ScenarioDef } from "../../../../packages/rules/src/mods/compile.ts";
import { officialEvents } from "../../../../packages/rules/src/mods/official-events.ts";
import type {
  MapDef,
  MapNode,
  MapPoint,
  MapProp,
  MapRoad,
  SiteShape,
} from "../../../../packages/rules/src/types.ts";
import { groundPlan, landsOf } from "../board-ground.ts";
import { isPrinted, officialMap, smoothPoints } from "../board-layout.ts";
import { grownProps } from "../board-props.ts";
import { freeId } from "./model.ts";

export type Tier = MapNode["tier"];
type Place = MapNode | MapRoad;
type Spot = { x: number; y: number };
export const siteOf = (map: MapDef, id: string): Place | undefined =>
  map.nodes.find((n) => n.id === id) ?? map.roads.find((r) => r.id === id);
export const isRoad = (site: Place): site is MapRoad => !("tier" in site);
const each = (map: MapDef, change: (site: Place) => Place): MapDef => ({
  ...map,
  nodes: map.nodes.map((n) => change(n) as MapNode),
  roads: map.roads.map((r) => change(r) as MapRoad),
});

/** The nearest spot at which all of a place stays on the map. */
export function within(map: MapDef, site: Place, to: Spot): Spot {
  const view = viewOf(map);
  const { frame: f } = shapeOf({ ...site, shape: undefined });
  const left = site.x - f.x;
  const top = site.y - f.y;
  const fit = (n: number, low: number, high: number) =>
    Math.round(Math.min(high, Math.max(low, n)));
  // The start's bonus stands on top of the frame.
  const over = !isRoad(site) && site.start?.gain ? 16 : 2;
  return {
    x: fit(
      to.x,
      Math.ceil(view.x + left + 2),
      Math.floor(view.x + view.w - TRACK.right - f.w + left),
    ),
    y: fit(
      to.y,
      Math.ceil(view.y + top + over),
      Math.floor(view.y + view.h - TRACK.bottom - f.h + top),
    ),
  };
}
/** The nearest spot where a new place covers no other. */
function free(map: MapDef, site: Place, to: Spot): Spot {
  const others = [...map.nodes, ...map.roads]
    .filter((v) => v.id !== site.id)
    .map((v) => shapeOf(v).frame);
  const clear = (at: Spot) => {
    const f = shapeOf({ ...site, ...at, shape: undefined }).frame;
    return !others.some((o) => covers(f, o, 4));
  };
  for (let far = 0; far <= 260; far += 12)
    for (let turn = 0; turn < 12; turn++) {
      const at = within(map, site, {
        x: to.x + Math.cos((turn * Math.PI) / 6) * far,
        y: to.y + Math.sin((turn * Math.PI) / 6) * far,
      });
      if (clear(at)) return at;
    }
  return within(map, site, to);
}
/** Whether a place belongs to the printed board below and has to stay. */
export function isFixed(map: MapDef, id: string) {
  const site = siteOf(map, id);
  return !!site && isPrinted(map, site);
}
export function moveSite(map: MapDef, id: string, to: Spot): MapDef {
  if (isFixed(map, id)) return map;
  return rebent(
    map,
    each(map, (site) => {
      if (site.id !== id) return site;
      const { shape: _, ...rest } = site;
      return { ...rest, ...within(map, site, to) } as Place;
    }),
  );
}
/**
 * The ways the author has bent, for places that have moved since `before`:
 * each keeps its curve and turns and stretches with its two ends. A way
 * traced from a print is of no use elsewhere and is dropped.
 */
function rebent(before: MapDef, after: MapDef): MapDef {
  const ends = (map: MapDef, road: MapRoad, node: string) =>
    [siteOf(map, node)!, road].map((s) => shapeOf(s).frame);
  return {
    ...after,
    roads: after.roads.map((road) => {
      const old = before.roads.find((r) => r.id === road.id);
      if (!road.paths || !old) return road;
      let next = road;
      for (const id of Object.keys(road.paths)) {
        const [from, to] = [ends(before, old, id), ends(after, road, id)];
        if (JSON.stringify(from) === JSON.stringify(to)) continue;
        if (old.shape || siteOf(before, id)!.shape) {
          next = without(next, [id]);
          continue;
        }
        const [[a, b], [c, d]] = [from.map(middle), to.map(middle)];
        const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
        const [vx, vy] = [d[0] - c[0], d[1] - c[1]];
        const long = ux * ux + uy * uy || 1;
        const [re, im] = [
          (vx * ux + vy * uy) / long,
          (vy * ux - vx * uy) / long,
        ];
        const bends = road.paths[id].slice(1, -1).map(([x, y]): MapPoint => {
          const [px, py] = [x - a[0], y - a[1]];
          return inside(after, [
            c[0] + px * re - py * im,
            c[1] + px * im + py * re,
          ]);
        });
        next = {
          ...next,
          paths: { ...next.paths, [id]: wayThrough(after, road, id, bends) },
        };
      }
      return next;
    }),
  };
}
function without(road: MapRoad, ids: string[]): MapRoad {
  const { paths, ...rest } = road;
  const left = Object.entries(paths ?? {}).filter(([id]) => !ids.includes(id));
  return left.length ? { ...rest, paths: Object.fromEntries(left) } : rest;
}
/** The nearest point of the part on show. */
function inside(map: MapDef, [x, y]: MapPoint): MapPoint {
  const v = viewOf(map);
  return [
    Math.max(v.x + 4, Math.min(v.x + v.w - TRACK.right - 4, x)),
    Math.max(v.y + 4, Math.min(v.y + v.h - TRACK.bottom - 4, y)),
  ];
}
/** How many bends one half of a road can have. */
const BENDS = 16;
/** The points the way from a place to the toll box is led through. */
export const bendsOf = (map: MapDef, road: MapRoad, node: string) =>
  wayOf(map, road, node).slice(1, -1);
/** Leads a way through other points; `null` bends it as it is by itself. */
export function setBends(
  map: MapDef,
  id: string,
  node: string,
  bends: readonly MapPoint[] | null,
): MapDef {
  const road = map.roads.find((r) => r.id === id);
  if (!road?.nodes.includes(node) || isFixed(map, id)) return map;
  const next = bends
    ? {
        ...road,
        paths: {
          ...road.paths,
          [node]: wayThrough(
            map,
            road,
            node,
            bends.slice(0, BENDS).map((p) => inside(map, p)),
          ),
        },
      }
    : without(road, [node]);
  return { ...map, roads: map.roads.map((r) => (r === road ? next : r)) };
}
/**
 * The bend of a way to take hold of at a point: one that is there, or a
 * new one between two of them.
 */
export function bendAt(
  way: readonly MapPoint[],
  { x, y }: Spot,
): { index: number; fresh: boolean } {
  const far = ([a, b]: MapPoint) => Math.hypot(a - x, b - y);
  const near = way
    .slice(1, -1)
    .map((p, index) => ({ index, far: far(p) }))
    .sort((a, b) => a.far - b.far)[0];
  if (near && (near.far < 13 || way.length - 2 >= BENDS))
    return { index: near.index, fresh: false };
  const parts = smoothPoints(way).map((part) => Math.min(...part.map(far)));
  return { index: parts.indexOf(Math.min(...parts)), fresh: true };
}
/** Another size for the map, with everything on it moved in proportion. */
export function reframe(
  map: MapDef,
  view: NonNullable<MapDef["view"]>,
): MapDef {
  const from = viewOf(map);
  const next: MapDef = { ...map, view };
  const to = ({ x, y }: Spot) => ({
    x: view.x + ((x - from.x) * view.w) / from.w,
    y: view.y + ((y - from.y) * view.h) / from.h,
  });
  const moved = rebent(
    map,
    each(next, ({ shape: _, ...site }) => ({
      ...site,
      ...within(next, site as Place, to(site)),
    })),
  );
  return map.props
    ? {
        ...moved,
        props: map.props.map((p) => {
          const { x, y } = to(p);
          return { ...p, x: Math.round(x), y: Math.round(y) };
        }),
      }
    : moved;
}
/** The size of a map that shows all of a picture beside its two tracks. */
export function viewFor(width: number, height: number) {
  const { short, long } = MAP_LIMITS;
  // One side past 1000: only then a picture covers just the part on show.
  const least = 1012 - Math.min(TRACK.right, TRACK.bottom);
  const k = Math.min(
    least / Math.min(width, height),
    (long - TRACK.right) / Math.max(width, height),
  );
  const side = (n: number, track: number) =>
    Math.max(short, Math.min(long, Math.round(n * k + track)));
  return {
    x: 0,
    y: 0,
    w: side(width, TRACK.right),
    h: side(height, TRACK.bottom),
  };
}
/**
 * The same map and picture with more or fewer units across, which makes
 * the places smaller or larger beside the picture.
 */
export function rescaled(map: MapDef, by: number): MapDef {
  const { x, y, w, h } = viewOf(map);
  const { short, long } = MAP_LIMITS;
  const [least, most] = [Math.min(w, h), Math.max(w, h)];
  // Up to 1000 a picture would cover more than the part on show.
  const k = Math.min(long / most, Math.max(1001 / most, short / least, by));
  const view = { x, y, w: Math.round(w * k), h: Math.round(h * k) };
  return Math.abs(k - 1) < 0.005 || !fitsAfter(map, view)
    ? map
    : reframe(map, view);
}
/** Whether no two places would come to cover each other. */
function fitsAfter(map: MapDef, view: NonNullable<MapDef["view"]>) {
  if (view.w >= viewOf(map).w) return true;
  const next = reframe(map, view);
  const frames = [...next.nodes, ...next.roads].map((s) => shapeOf(s).frame);
  return !frames.some((a, i) =>
    frames.slice(0, i).some((b) => covers(a, b, -4)),
  );
}
/** Whether two frames come closer to each other than `gap`. */
const covers = (a: SiteShape["frame"], b: SiteShape["frame"], gap: number) =>
  a.x < b.x + b.w + gap &&
  b.x < a.x + a.w + gap &&
  a.y < b.y + b.h + gap &&
  b.y < a.y + a.h + gap;
/** A map with nothing on it yet. */
export const emptyMap = (): MapDef => ({ seats: [2], nodes: [], roads: [] });
/** Changes fields of one place; more slots give it another shape. */
export const changeSite = (
  map: MapDef,
  id: string,
  change: Partial<MapNode> & Partial<MapRoad>,
): MapDef => {
  const next = each(map, (site) => {
    if (site.id !== id || isPrinted(map, site)) return site;
    const next = { ...site, ...change } as Place;
    if (change.slots !== undefined) delete next.shape;
    for (const key of Object.keys(change) as (keyof typeof next)[])
      if (next[key] === undefined) delete next[key];
    return change.slots === undefined
      ? next
      : ({ ...next, ...within(map, next, next) } as Place);
  });
  return change.slots === undefined ? next : rebent(map, next);
};
export const named = (region: string, n: number, road: boolean) =>
  `${region}-${road ? n : String(n).padStart(2, "0")}`;
/** The first number still free in a region, for a place or for a road. */
export function nextId(map: MapDef, region: string, road: boolean) {
  const taken = new Set([...map.nodes, ...map.roads].map((v) => v.id));
  for (let n = 1; ; n++)
    if (!taken.has(named(region, n, road))) return named(region, n, road);
}
export function renameSite(map: MapDef, from: string, to: string): MapDef {
  if (from === to || siteOf(map, to) || isFixed(map, from)) return map;
  return each(map, (site) => {
    const next = site.id === from ? { ...site, id: to } : site;
    if (!isRoad(next) || !next.nodes.includes(from)) return next;
    const paths =
      next.paths &&
      Object.fromEntries(
        Object.entries(next.paths).map(([id, way]) => [
          id === from ? to : id,
          way,
        ]),
      );
    return {
      ...next,
      nodes: next.nodes.map((id) => (id === from ? to : id)),
      ...(paths ? { paths } : {}),
    };
  });
}
export function addNode(
  map: MapDef,
  region: string,
  tier: Tier,
  at: Spot,
): [MapDef, string] {
  const id = nextId(map, region, false);
  if (map.nodes.length >= MAP_LIMITS.nodes) return [map, ""];
  // A click means the middle of the frame, the city stands right of it.
  const node: MapNode = { id, tier, x: at.x + 20, y: at.y + 6, slots: 2 };
  return [
    { ...map, nodes: [...map.nodes, { ...node, ...free(map, node, node) }] },
    id,
  ];
}
/** Joins two places by a new road, with its toll box halfway. */
export function addRoad(map: MapDef, a: string, b: string): [MapDef, string] {
  const [from, to] = [a, b].map((id) => map.nodes.find((n) => n.id === id));
  if (!from || !to || a === b || map.roads.length >= MAP_LIMITS.roads)
    return [map, ""];
  const region = regionOf(a) === regionOf(b) ? regionOf(a) : "R";
  const [f, t] = [shapeOf(from).frame, shapeOf(to).frame];
  const road: MapRoad = {
    id: nextId(map, region, true),
    nodes: [a, b],
    x: (f.x + f.w / 2 + t.x + t.w / 2) / 2,
    y: (f.y + f.h / 2 + t.y + t.h / 2) / 2,
    slots: 1,
  };
  return [
    { ...map, roads: [...map.roads, { ...road, ...free(map, road, road) }] },
    road.id,
  ];
}
/** Takes a place into a road, or out of it while two are left. */
export function toggleEnd(map: MapDef, road: string, node: string): MapDef {
  const found = map.roads.find((r) => r.id === road);
  if (!found) return map;
  const had = found.nodes.includes(node);
  if (had ? found.nodes.length <= 2 : found.nodes.length >= MAP_LIMITS.ends)
    return map;
  return changeSite(map, road, {
    nodes: had
      ? found.nodes.filter((id) => id !== node)
      : [...found.nodes, node],
    paths: without(found, [node]).paths,
  });
}
/** Removes a place; a road left with one end goes with it. */
export function removeSite(map: MapDef, id: string): MapDef {
  if (isFixed(map, id)) return map;
  return {
    ...map,
    nodes: map.nodes.filter((n) => n.id !== id),
    roads: map.roads
      .filter((r) => r.id !== id)
      .map((r) => {
        if (!r.nodes.includes(id)) return r;
        return {
          ...without(r, [id]),
          nodes: r.nodes.filter((v) => v !== id),
        };
      })
      .filter((r) => r.nodes.length > 1),
  };
}
export type Side = "left" | "right" | "top" | "bottom";
/** Moves one side of the map out, or in as far as the places allow. */
export function stretch(map: MapDef, side: Side, by: number): Partial<MapDef> {
  const v = viewOf(map);
  const { low, high, short, long } = MAP_LIMITS;
  const frames = [...map.nodes, ...map.roads].map((s) => shapeOf(s).frame);
  const across = side === "left" || side === "right";
  const [from, size] = across ? [v.x, v.w] : [v.y, v.h];
  const [least, most] = [
    Math.min(...frames.map((f) => (across ? f.x : f.y))) - 2,
    Math.max(...frames.map((f) => (across ? f.x + f.w : f.y + f.h))) +
      (across ? TRACK.right : TRACK.bottom),
  ];
  let [a, b] = [from, from + size];
  if (side === "left" || side === "top")
    a = Math.max(
      low,
      b - long,
      Math.min(a - by, b - short, Math.max(a, least)),
    );
  else
    b = Math.min(
      high,
      a + long,
      Math.max(b + by, a + short, Math.min(b, most)),
    );
  [a, b] = [Math.floor(a), Math.ceil(b)];
  return {
    view: across ? { ...v, x: a, w: b - a } : { ...v, y: a, h: b - a },
  };
}
/** The sizes on offer; each holds all that the usual one does. */
export const SIZES: [string, NonNullable<MapDef["view"]>][] = [
  ["方形", MAP_VIEWS.tall],
  ["扁一点", MAP_VIEWS.wide],
  ["长方形", { x: -234, y: 58, w: 1476, h: 910 }],
  ["竖长方形", { x: 46, y: -222, w: 916, h: 1470 }],
];
export const fitsView = (map: MapDef, view: NonNullable<MapDef["view"]>) =>
  [...map.nodes, ...map.roads].every((s) => {
    const f = shapeOf(s).frame;
    return (
      f.x >= view.x &&
      f.y >= view.y &&
      f.x + f.w <= view.x + view.w &&
      f.y + f.h <= view.y + view.h
    );
  });
/** A printed board as it is, with room for new land on its left. */
export const widerMap = (count: 3 | 4): MapDef => {
  const map = officialMap(count);
  return {
    ...map,
    name: `官方 ${count} 人图加长`,
    ...stretch(map, "left", 300),
    decor: 2,
  };
};
/** Every change to scenery is one to the list of it. */
export const setProp = (
  map: MapDef,
  index: number,
  change: Partial<MapProp> | null,
): MapDef => {
  const props = [...(map.props ?? [])];
  if (change) {
    const next = { ...props[index], ...change };
    next.x = Math.round(next.x);
    next.y = Math.round(next.y);
    if (!next.flip) delete next.flip;
    if (!next.look) delete next.look;
    if (!next.turn) delete next.turn;
    if (!next.image) delete next.image;
    if (next.size === 100) delete next.size;
    props[index] = next;
  } else props.splice(index, 1);
  const { props: _, ...rest } = map;
  return props.length ? { ...rest, props } : rest;
};
export const addProp = (map: MapDef, prop: MapProp) =>
  (map.props?.length ?? 0) >= MAP_LIMITS.props
    ? map
    : setProp(map, map.props?.length ?? 0, prop);
/** What grew by itself becomes the author's own, to move and to remove. */
export function keepGrown(map: MapDef): MapDef {
  const { decor: _, grows: __, scatter: ___, ...rest } = map;
  const next: MapDef = {
    ...rest,
    props: [...(map.props ?? []), ...grownProps(map)].slice(
      0,
      MAP_LIMITS.props,
    ),
  };
  // The ground was painted for the scenery's sake; it stays as it is.
  return groundPlan(next)
    ? next
    : { ...next, ...setGround(next, "all", "wild") };
}
/** Lays a ground under one region, under `all`, or `around` them. */
export function setGround(
  map: MapDef,
  where: string,
  kind: GroundKind | undefined,
): Partial<MapDef> {
  if (where === "around") return { around: kind };
  // Back to the plain ground, with nothing left of the painted one.
  const plain =
    where === "all" && !kind ? { around: undefined, grain: undefined } : {};
  const regions = { ...map.regions };
  for (const id of where === "all" ? landsOf(map) : [where]) {
    const { ground: _, ...rest } = regions[id] ?? {};
    const made = kind ? { ...rest, ground: kind } : rest;
    if (Object.keys(made).length) regions[id] = made;
    else delete regions[id];
  }
  return {
    ...plain,
    regions: Object.keys(regions).length ? regions : undefined,
  };
}
/** A different ground for each region, with now and then a sea around. */
export function randomGrounds(
  map: MapDef,
  random: () => number = Math.random,
): Partial<MapDef> {
  const left = GROUNDS.filter((k) => k !== "sea" && k !== "wild");
  const regions = { ...map.regions };
  const kinds: GroundKind[] = [];
  for (const id of landsOf(map)) {
    if (!kinds.length) kinds.push(...left);
    const [ground] = kinds.splice(Math.floor(random() * kinds.length), 1);
    regions[id] = { ...regions[id], ground };
  }
  return {
    regions,
    around: random() < 0.5 ? "sea" : undefined,
    grain: Math.floor(random() * 1000),
    decor: 2,
  };
}
/** A printed board with nothing left of its picture, free to change. */
export const plainMap = ({
  image: _,
  printed: __,
  fog: ___,
  ...map
}: MapDef): MapDef => ({
  ...map,
  nodes: map.nodes.map(({ shape: _, ...n }) => ({ ...n, slots: n.slots })),
  roads: map.roads.map(({ shape: _, paths: __, ...r }) => r),
});
/** Six places that already make a game for two. */
export const starterMap = (): MapDef => ({
  seats: [2],
  nodes: [
    { id: "A-01", tier: "green", x: 240, y: 260, slots: 2 },
    { id: "A-02", tier: "yellow", x: 520, y: 200, slots: 2 },
    { id: "B-01", tier: "green", x: 800, y: 330, slots: 2 },
    { id: "B-02", tier: "yellow", x: 760, y: 680, slots: 2 },
    { id: "C-01", tier: "yellow", x: 280, y: 720, slots: 2 },
    { id: "C-02", tier: "red", x: 520, y: 480, slots: 2 },
  ],
  roads: [
    { id: "A-1", nodes: ["A-01", "A-02"], x: 360, y: 230, slots: 1 },
    { id: "B-1", nodes: ["B-01", "B-02"], x: 770, y: 500, slots: 1 },
    { id: "C-1", nodes: ["A-01", "C-01"], x: 240, y: 490, slots: 1 },
    { id: "R-1", nodes: ["A-02", "B-01"], x: 650, y: 250, slots: 2 },
    { id: "R-2", nodes: ["A-02", "C-02"], x: 510, y: 340, slots: 1 },
    { id: "R-3", nodes: ["B-02", "C-01", "C-02"], x: 510, y: 660, slots: 2 },
  ],
});
/** The printed events once more, for the places that lack one. */
export function moreEvents(
  map: MapDef,
  events: ScenarioDef["events"],
  taken: Set<string>,
): NonNullable<ScenarioDef["events"]> {
  const cards = [...(events?.cards ?? [])];
  for (const { tier, places, cards: have } of tierCounts(map, events)) {
    const printed = officialEvents().filter((e) => e.tier === tier);
    const first = cards.filter((e) => e.tier === tier).length;
    for (let n = 0; n < places - have; n++) {
      const { fourOnly: _, ...card } = printed[(first + n) % printed.length];
      const id = freeId(card.id, taken);
      taken.add(id);
      cards.push({ ...card, id });
    }
  }
  return { ...events, cards };
}
/** Places of each colour against the event cards there are for them. */
export const tierCounts = (map: MapDef, events: ScenarioDef["events"]) =>
  (
    [
      ["green", "绿"],
      ["yellow", "黄"],
      ["red", "红"],
    ] as const
  ).map(([tier, name]) => ({
    tier,
    name,
    places: map.nodes.filter((n) => n.tier === tier).length,
    cards:
      (events?.only ? 0 : EVENTS.filter((e) => e.tier === tier).length) +
      (events?.cards ?? [])
        .filter((e) => e.tier === tier)
        .reduce((n, e) => n + (e.copies ?? 1), 0),
  }));
