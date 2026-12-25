/**
 * Maps of a scenario's own. An author only says where the places are and
 * what joins them; how a place looks follows from that, so a map can be
 * drawn, dragged and played without a single picture.
 */
import { RESOURCE_NAMES } from "./data.ts";
import type {
  BoardDef,
  MapDef,
  MapNode,
  MapPoint,
  MapRoad,
  Reward,
  SiteShape,
} from "./types.ts";

export const MAP_LIMITS = {
  nodes: 40,
  roads: 60,
  ends: 6,
  slots: 4,
  maps: 3,
  props: 300,
  /** How far a map reaches; the printed boards lie on 0 to 1000. */
  low: -1000,
  high: 2000,
  /** The least and the most a side can measure. */
  short: 400,
  long: 2000,
};
/** The grounds a region can lie on. Only for the eye; packs name them. */
export const GROUNDS = [
  "wild",
  "rock",
  "snow",
  "sand",
  "grass",
  "forest",
  "swamp",
  "lava",
  "crystal",
  "ruins",
  "plate",
  "sea",
] as const;
export type GroundKind = (typeof GROUNDS)[number];
export const isGround = (v: unknown): v is GroundKind =>
  GROUNDS.includes(v as GroundKind);
/** What a board can be cut out to; `land` keeps to the places. */
export const EDGES = ["cut", "hex", "oval", "land"] as const;
export type EdgeKind = (typeof EDGES)[number];
/** The scenery there is, each in four looks: what nature left, … */
export const NATURE = [
  "crystal",
  "shard",
  "rock",
  "cliff",
  "tree",
  "pine",
  "bush",
  "ice",
  "reef",
] as const;
/** … and what was built. */
export const BUILT = [
  "core",
  "outpost",
  "refinery",
  "plant",
  "storage",
  "power",
  "miner",
  "tank",
  "pipe",
  "belt",
  "pad",
  "vehicle",
  "ruin",
  "ship",
  "rig",
] as const;
export const PROPS = [...NATURE, ...BUILT] as const;
export type PropKind = (typeof PROPS)[number];
/** A piece the author brought along, with a picture of its own. */
export const OWN_PROP = "own";
/** The part of the 1000 × 1000 picture on show, as on the printed boards. */
export const MAP_VIEWS = {
  tall: { x: 46, y: 58, w: 916, h: 910 },
  wide: { x: 46, y: 150, w: 916, h: 818 },
};
export const viewOf = (map: Pick<MapDef, "view">) => map.view ?? MAP_VIEWS.tall;
/** The score track covers this much of the right and the lower edge. */
export const TRACK = { right: 26, bottom: 24 };
export const isNode = (site: MapNode | MapRoad): site is MapNode =>
  "tier" in site;
export const regionOf = (id: string) => id[0];

const COLORS = [
  "#2f4f86",
  "#e0703a",
  "#5fae9c",
  "#9a7fd0",
  "#e3a22c",
  "#b8322e",
  "#3e9a63",
  "#8c6b4f",
  "#4b8fc2",
  "#c25b8c",
  "#7d8f35",
  "#5a5f9e",
];
/** The colour of a region nobody has chosen one for. */
export const usualColor = (region: string) =>
  region === "R"
    ? "#c9c2b3"
    : COLORS[(region.charCodeAt(0) - 65 + COLORS.length) % COLORS.length];

/** Where everything of a place is drawn: its frame, resource and slots. */
export function shapeOf(site: MapNode | MapRoad): SiteShape {
  if (site.shape) return site.shape;
  const { x, y, slots } = site;
  if (!isNode(site)) {
    const w = 14 + 18 * slots;
    return {
      frame: box(x - w / 2, y - 14.5, w, 29),
      slots: Array.from({ length: slots }, (_, i) =>
        point(x - w / 2 + 16 + i * 18, y + 5.5),
      ),
    };
  }
  // The city stands right of the slots, which run down under the resource.
  const h = 101 + Math.max(0, slots - 2) * 20.4;
  const left = x - 69.6;
  const top = y - 56.4;
  return {
    frame: box(left, top, 98, h),
    resource: box(left, top, 41.2, 41.2),
    slots: Array.from({ length: slots }, (_, i) =>
      point(left + 27.8, top + 56.8 + i * 20.4),
    ),
  };
}
const round = (n: number) => Math.round(n * 10) / 10;
const point = (x: number, y: number) => ({ x: round(x), y: round(y) });
const box = (x: number, y: number, w: number, h: number) => ({
  ...point(x, y),
  w: round(w),
  h: round(h),
});

/** The way from a place to a road's toll box, from frame to frame. */
export function wayOf(map: MapDef, road: MapRoad, node: string): MapPoint[] {
  const own = road.paths?.[node];
  if (own) return own;
  const site = map.nodes.find((n) => n.id === node);
  if (!site) return [];
  const from = shapeOf(site).frame;
  const to = shapeOf(road).frame;
  const a = middle(from);
  const b = middle(to);
  const start = leave(from, a, b);
  const end = leave(to, b, a);
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
  const long = Math.hypot(dx, dy);
  if (long < 24) return [start, end];
  // A slight bend, always the same for the same road, as roads have.
  const bend =
    ((node.charCodeAt(3) + road.id.charCodeAt(2)) % 2 ? 1 : -1) * 0.07;
  return [
    start,
    [
      round((start[0] + end[0]) / 2 - dy * bend),
      round((start[1] + end[1]) / 2 + dx * bend),
    ],
    end,
  ];
}
/** The same way led through these points instead. */
export function wayThrough(
  map: MapDef,
  road: MapRoad,
  node: string,
  bends: readonly MapPoint[],
): MapPoint[] {
  const site = map.nodes.find((n) => n.id === node);
  if (!site) return [];
  const from = shapeOf(site).frame;
  const to = shapeOf(road).frame;
  const a = middle(from);
  const b = middle(to);
  return [
    leave(from, a, bends[0] ?? b),
    ...bends.map(([x, y]): MapPoint => [round(x), round(y)]),
    leave(to, b, bends.at(-1) ?? a),
  ];
}
type Frame = SiteShape["frame"];
export const middle = (f: Frame): MapPoint => [f.x + f.w / 2, f.y + f.h / 2];
/** Where a line from the middle of a frame towards `to` comes out of it. */
function leave(f: Frame, [x, y]: MapPoint, to: MapPoint): MapPoint {
  const dx = to[0] - x;
  const dy = to[1] - y;
  const part = Math.min(
    dx ? f.w / 2 / Math.abs(dx) : Infinity,
    dy ? f.h / 2 / Math.abs(dy) : Infinity,
    1,
  );
  return [round(x + dx * part), round(y + dy * part)];
}

/** The board a game is played on, from an author's map. */
export const boardFrom = (map: MapDef): BoardDef => ({
  image: map.image ?? "",
  own: true,
  nodes: map.nodes.map((n) => ({
    id: n.id,
    region: regionOf(n.id),
    tier: n.tier,
    x: n.x,
    y: n.y,
    slots: n.slots,
    ...(n.start ? { start: structuredClone(n.start) } : {}),
  })),
  roads: map.roads.map((r) => ({
    id: r.id,
    region: regionOf(r.id),
    nodes: [...r.nodes],
    x: r.x,
    y: r.y,
    slots: r.slots,
  })),
});
/** The places a city may begin at with this many players. */
export const startsFor = (map: MapDef, players: number) =>
  map.nodes.filter(
    (n) => n.tier === "green" && !n.start?.closed?.includes(players),
  );
/** What a place gives a city that begins there, in words. */
export const startGain = (gain: Reward | undefined) =>
  Object.entries(gain ?? {})
    .filter(([, n]) => n)
    .map(
      ([key, n]) =>
        `${n} ${key === "score" ? "分" : (RESOURCE_NAMES[key as keyof typeof RESOURCE_NAMES] ?? key)}`,
    )
    .join("、");

/** Every place that cannot be reached from any start, however long it takes. */
export function unreachable(map: Pick<MapDef, "nodes" | "roads">): string[] {
  const seen = new Set(
    map.nodes.filter((n) => n.tier === "green").map((n) => n.id),
  );
  for (let size = -1; size !== seen.size;) {
    size = seen.size;
    for (const road of map.roads)
      if (road.nodes.some((id) => seen.has(id)))
        road.nodes.forEach((id) => seen.add(id));
  }
  return map.nodes.map((n) => n.id).filter((id) => !seen.has(id));
}

type Say = (at: string, text: string) => void;
const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const OUTLINE = /^[MLHVCSQTAZmlhvcsqtaz0-9 ,.\-\n]{1,8000}$/;
/** Lists what is wrong with a map; none means it can be played on. */
export function inspectMap(value: unknown, say: Say) {
  if (!isRecord(value)) return say("", "地图写得不对");
  const only = (v: object, at: string, allowed: string[]) => {
    for (const key of Object.keys(v))
      if (!allowed.includes(key)) say(at, `没有「${key.slice(0, 40)}」这一项`);
  };
  const whole = (v: unknown, at: string, low: number, high: number) => {
    const good =
      typeof v === "number" && Number.isInteger(v) && v >= low && v <= high;
    if (!good) say(at, `应为 ${low} 到 ${high} 的整数`);
    return good;
  };
  const { low, high } = MAP_LIMITS;
  const place = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= low && v <= high;
  const boxed = (v: unknown) =>
    isRecord(v) && [v.x, v.y, v.w, v.h].every(place) && v.w > 0 && v.h > 0;
  const map = value as MapDef;
  only(map, "", [
    "seats",
    "name",
    "image",
    "printed",
    "view",
    "regions",
    "around",
    "grain",
    "edge",
    "decor",
    "grows",
    "scatter",
    "props",
    "nodes",
    "roads",
    "fog",
  ]);
  if (
    !Array.isArray(map.seats) ||
    !map.seats.length ||
    new Set(map.seats).size !== map.seats.length ||
    map.seats.some((n) => ![2, 3, 4, 5, 6].includes(n))
  )
    say("seats", "选一下这张地图几个人玩");
  if (
    map.name !== undefined &&
    (typeof map.name !== "string" || map.name.length > 16)
  )
    say("name", "最多 16 个字");
  if (map.printed !== undefined && typeof map.printed !== "boolean")
    say("printed", "应为是或否");
  if (map.printed && !map.image) say("image", "还没有放画好的地图");
  if (
    map.fog !== undefined &&
    (typeof map.fog !== "string" || !OUTLINE.test(map.fog))
  )
    say("fog", "尘雾的轮廓写得不对");
  if (map.around !== undefined && !isGround(map.around))
    say("around", "没有这种地面");
  if (map.grain !== undefined) whole(map.grain, "grain", 0, 999);
  if (map.edge !== undefined && !EDGES.includes(map.edge as EdgeKind))
    say("edge", "没有这种形状");
  if (map.decor !== undefined) whole(map.decor, "decor", 1, 3);
  if (map.scatter !== undefined) whole(map.scatter, "scatter", 0, 999);
  if (
    map.grows !== undefined &&
    (!Array.isArray(map.grows) ||
      !map.grows.length ||
      new Set(map.grows).size !== map.grows.length ||
      map.grows.some((k) => !PROPS.includes(k as PropKind)))
  )
    say("grows", "没有这种地形元素");
  if (map.props !== undefined) {
    if (!Array.isArray(map.props)) say("props", "地形元素写得不对");
    else if (map.props.length > MAP_LIMITS.props)
      say("props", `地形元素最多 ${MAP_LIMITS.props} 个`);
    else
      map.props.forEach((p: unknown, i) => {
        const at = `props.${i}`;
        if (!isRecord(p)) return say(at, "地形元素写得不对");
        const own = p.kind === OWN_PROP;
        only(p, at, [
          ...["kind", "x", "y", "size", "turn", "flip"],
          own ? "image" : "look",
        ]);
        if (!own && !PROPS.includes(p.kind))
          say(`${at}.kind`, "没有这种地形元素");
        if (own && typeof p.image !== "string")
          say(`${at}.image`, "还没有选图片");
        if (!place(p.x) || !place(p.y)) say(at, "位置写得不对");
        if (p.look !== undefined) whole(p.look, `${at}.look`, 0, 3);
        if (p.size !== undefined)
          whole(p.size, `${at}.size`, 40, own ? 1000 : 250);
        if (p.turn !== undefined) whole(p.turn, `${at}.turn`, 0, 359);
        if (p.flip !== undefined && typeof p.flip !== "boolean")
          say(`${at}.flip`, "应为是或否");
      });
  }
  if (map.view !== undefined) {
    const v = map.view;
    const { short, long } = MAP_LIMITS;
    if (
      !boxed(v) ||
      Math.min(v.w, v.h) < short ||
      Math.max(v.w, v.h) > long ||
      v.x + v.w > high ||
      v.y + v.h > high
    )
      say("view", "地图大小写得不对");
  }
  if (map.regions !== undefined) {
    if (!isRecord(map.regions)) say("regions", "应按区块分别填写");
    else
      for (const [id, r] of Object.entries(map.regions)) {
        const at = `regions.${id.slice(0, 10)}`;
        if (!/^[A-Z]$/.test(id) || !isRecord(r)) {
          say(at, "区块用一个大写字母");
          continue;
        }
        only(r, at, ["name", "color", "ground"]);
        if (
          r.name !== undefined &&
          (typeof r.name !== "string" ||
            r.name.length > 8 ||
            /[\p{Cc}\p{Cf}]/u.test(r.name))
        )
          say(`${at}.name`, "区块名最多 8 个字");
        if (r.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(r.color)))
          say(`${at}.color`, "颜色写得不对");
        if (r.ground !== undefined && !isGround(r.ground))
          say(`${at}.ground`, "没有这种地面");
      }
  }
  const lists: Record<"nodes" | "roads", (MapNode | MapRoad)[]> = {
    nodes: [],
    roads: [],
  };
  const taken = new Map<string, string>();
  let sound = true;
  for (const kind of ["nodes", "roads"] as const) {
    const list: unknown = map[kind];
    const word = kind === "nodes" ? "资源点" : "航道";
    if (!Array.isArray(list)) {
      say(kind, `还没有${word}`);
      sound = false;
      continue;
    }
    if (list.length > MAP_LIMITS[kind]) {
      say(kind, `${word}最多 ${MAP_LIMITS[kind]} 个`);
      sound = false;
      continue;
    }
    list.forEach((site, i) => {
      const at = `${kind}.${i}`;
      if (!isRecord(site)) {
        say(at, `${word}写得不对`);
        sound = false;
        return;
      }
      only(site, at, [
        "id",
        "x",
        "y",
        "slots",
        "shape",
        ...(kind === "nodes" ? ["tier", "start"] : ["nodes", "paths"]),
      ]);
      if (typeof site.id !== "string" || !/^[A-Z]-\d{1,2}$/.test(site.id)) {
        say(`${at}.id`, "编号写成 A-01 这样：一个大写字母、横线、数字");
        sound = false;
      } else if (taken.has(site.id)) say(`${at}.id`, `编号 ${site.id} 重复了`);
      else taken.set(site.id, at);
      if (!place(site.x) || !place(site.y)) {
        say(at, "位置写得不对");
        sound = false;
      }
      if (!whole(site.slots, `${at}.slots`, 1, MAP_LIMITS.slots)) sound = false;
      if (kind === "nodes") {
        if (!["green", "yellow", "red"].includes(site.tier)) {
          say(`${at}.tier`, "没有这种颜色");
          sound = false;
        }
        if (site.start !== undefined) checkStart(site.start, `${at}.start`);
      } else {
        const ends: unknown = site.nodes;
        if (
          !Array.isArray(ends) ||
          ends.length < 2 ||
          ends.length > MAP_LIMITS.ends
        ) {
          say(`${at}.nodes`, `航道要连 2 到 ${MAP_LIMITS.ends} 个资源点`);
          if (!Array.isArray(ends)) sound = false;
        } else if (new Set(ends).size !== ends.length)
          say(`${at}.nodes`, "同一个资源点连了两次");
        if (site.paths !== undefined) {
          if (
            !isRecord(site.paths) ||
            Object.entries(site.paths).some(
              ([id, way]) =>
                !(Array.isArray(ends) && ends.includes(id)) ||
                !Array.isArray(way) ||
                way.length < 2 ||
                way.length > 60 ||
                way.some(
                  (p) => !Array.isArray(p) || p.length !== 2 || !p.every(place),
                ),
            )
          )
            say(`${at}.paths`, "路线写得不对");
        }
      }
      if (site.shape !== undefined) {
        const s = site.shape;
        if (
          !isRecord(s) ||
          !boxed(s.frame) ||
          (kind === "nodes" && !boxed(s.resource)) ||
          !Array.isArray(s.slots) ||
          s.slots.length !== site.slots ||
          s.slots.some((p: any) => !isRecord(p) || !place(p.x) || !place(p.y))
        ) {
          say(`${at}.shape`, "画法和影响力位数量对不上");
          sound = false;
        }
      }
      lists[kind].push(site as MapNode | MapRoad);
    });
  }
  function checkStart(v: unknown, at: string) {
    if (!isRecord(v)) return say(at, "起步写得不对");
    only(v, at, ["gain", "closed"]);
    if (v.gain !== undefined) {
      if (!isRecord(v.gain)) say(`${at}.gain`, "应为资源和数量");
      else
        for (const [key, n] of Object.entries(v.gain))
          if (!["rock", "ore", "iron", "prime", "cash", "score"].includes(key))
            say(`${at}.gain`, `没有「${key.slice(0, 20)}」这种资源`);
          else whole(n, `${at}.gain`, 0, 20);
    }
    if (
      v.closed !== undefined &&
      (!Array.isArray(v.closed) ||
        v.closed.some((n: unknown) => ![2, 3, 4, 5, 6].includes(n as number)))
    )
      say(`${at}.closed`, "只有 2 到 6 人局");
  }
  if (!sound) return;

  // From here on every place can be read; now whether they make a map.
  const nodes = lists.nodes as MapNode[];
  const roads = lists.roads as MapRoad[];
  const ids = new Set(nodes.map((n) => n.id));
  let joined = true;
  roads.forEach((r, i) => {
    const lost = r.nodes.find((id) => !ids.has(id));
    if (lost !== undefined) {
      say(`roads.${i}.nodes`, `没有「${String(lost).slice(0, 10)}」这个资源点`);
      joined = false;
    }
  });
  if (!nodes.length) return say("nodes", "还没有资源点");
  if (Array.isArray(map.seats))
    for (const n of map.seats) {
      const starts = startsFor(map, n).length;
      if (!starts)
        say("nodes", `没有${n} 人局能用的起步点，绿色资源点才能起步`);
      else if (starts < n)
        say(
          "nodes",
          `${n} 人局只有 ${starts} 个起步点，绿色资源点至少要 ${n} 个`,
        );
    }
  if (joined && nodes.some((n) => n.tier === "green"))
    for (const id of unreachable({ nodes, roads }))
      say(
        `nodes.${nodes.findIndex((n) => n.id === id)}`,
        `从起步点走不到 ${id}，用航道把它连上`,
      );
  const view = viewOf(map);
  const frames = [
    ...nodes.map((n, i) => ({ id: n.id, at: `nodes.${i}`, site: n })),
    ...roads.map((r, i) => ({ id: r.id, at: `roads.${i}`, site: r })),
  ].map((v) => ({ ...v, f: shapeOf(v.site).frame }));
  frames.forEach(({ id, at, f }, i) => {
    if (
      f.x < view.x ||
      f.y < view.y ||
      f.x + f.w > view.x + view.w ||
      f.y + f.h > view.y + view.h
    )
      say(at, `${id} 有一部分在画面外面`);
    const over = frames
      .slice(0, i)
      .find(
        ({ f: o }) =>
          Math.min(f.x + f.w, o.x + o.w) - Math.max(f.x, o.x) > 4 &&
          Math.min(f.y + f.h, o.y + o.h) - Math.max(f.y, o.y) > 4,
      );
    if (over) say(at, `${id} 和 ${over.id} 叠在一起了，拖开一点`);
  });
}
