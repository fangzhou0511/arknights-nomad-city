import source from "../../../assets/board-layout.json" with { type: "json" };
import roadSource from "../../../assets/board-roads.json" with { type: "json" };
import {
  MAP_VIEWS,
  shapeOf,
  usualColor,
  viewOf,
  wayOf,
} from "../../../packages/rules/src/board-map.ts";
import { boardFor, startAt } from "../../../packages/rules/src/data.ts";
import { scriptOf } from "../../../packages/rules/src/fan/script.ts";
import type {
  MapDef,
  PlayerView,
  SiteShape,
} from "../../../packages/rules/src/types.ts";
type Point = { x: number; y: number };
export type SiteLayout = Point & SiteShape;
type Table = { players: readonly unknown[]; script?: string };
/** The scenario's own map this game is played on, if there is one. */
export const ownMap = (game: Table): MapDef | undefined =>
  scriptOf(game)?.maps?.find((m) => m.seats.includes(game.players.length));
/** The picture under the map; none where the game draws all of it. */
export const boardPicture = (game: Table & { board: { image: string } }) => {
  const own = ownMap(game);
  return own ? (own.image ?? "") : game.board.image;
};
/**
 * Where the ground lies under the map, in parts of the map on show. The
 * picture has red soil on the left, right where the printed boards want it;
 * an author's map only uses the part without.
 */
export const PLAIN_GROUND = { x: 0.44, y: 0.28, size: 0.56 };
export function groundStyle(game: Table) {
  const own = ownMap(game);
  const { x, y, size } =
    own && !printedBoard(own.image ?? "")
      ? PLAIN_GROUND
      : { x: 0, y: 0, size: 1 };
  return layerStyle(mapBounds(game), x, y, size);
}
/** Where the board's picture lies under the map. */
export function boardArtStyle(game: Table) {
  const own = ownMap(game);
  return own && isWider(own) && !printedBoard(own.image ?? "")
    ? WHOLE
    : layerStyle(mapBounds(game), 0, 0, 1);
}
/** For a picture made of exactly the part on show. */
export const WHOLE = { width: "100%", height: "100%", left: 0, top: 0 };
function layerStyle(
  b: { x: number; y: number; w: number; h: number },
  x: number,
  y: number,
  size: number,
) {
  const side = 1000 / size;
  return {
    width: `${(side / b.w) * 100}%`,
    height: `${(side / b.h) * 100}%`,
    left: `${((-b.x - x * side) / b.w) * 100}%`,
    top: `${((-b.y - y * side) / b.h) * 100}%`,
  };
}
/** Which printed board a picture is, if it is one. */
export const printedBoard = (image: string) =>
  /^\/assets\/board-([34])\.webp$/.exec(image)?.[1] as "3" | "4" | undefined;
/** Whether the printed board below already shows this place or road. */
export const isPrinted = (map: MapDef, site: { shape?: SiteShape }) =>
  !!site.shape && !!printedBoard(map.image ?? "");
/** Whether some of a map is not in its picture and has to be drawn. */
export const drawsSites = (map: MapDef) =>
  !map.printed ||
  (!!printedBoard(map.image ?? "") &&
    [...map.nodes, ...map.roads].some((site) => !site.shape));
/** Whether a map reaches past the 1000 × 1000 of the printed boards. */
export function isWider(map: MapDef) {
  const v = viewOf(map);
  return v.x < 0 || v.y < 0 || v.x + v.w > 1000 || v.y + v.h > 1000;
}
/**
 * What a map's picture covers: 1000 × 1000 like the printed boards, or all
 * of a map that reaches further.
 */
export const imageBox = (map: MapDef) =>
  isWider(map) && !printedBoard(map.image ?? "")
    ? viewOf(map)
    : { x: 0, y: 0, w: 1000, h: 1000 };
/**
 * How far in a printed board fades on the sides where more land joins it, as
 * four lines; a side without is cut off at the frame.
 */
export function boardFade(map: MapDef) {
  const v = viewOf(map);
  return {
    left: v.x < 0 ? 64 : 45,
    right: v.x + v.w > 1000 ? 951 : 960,
    top: v.y < 0 ? 62 : 46,
    bottom: v.y + v.h > 1000 ? 950 : 959,
  };
}
export function mapBounds(game: Table) {
  const own = ownMap(game);
  return own
    ? viewOf(own)
    : game.players.length === 4
      ? MAP_VIEWS.tall
      : MAP_VIEWS.wide;
}
const drawn = new WeakMap<MapDef, Record<string, SiteLayout>>();
export function layoutOf(map: MapDef): Record<string, SiteLayout> {
  let found = drawn.get(map);
  if (!found) {
    found = Object.fromEntries(
      [...map.nodes, ...map.roads].map((v) => [
        v.id,
        { x: v.x, y: v.y, ...shapeOf(v) },
      ]),
    );
    drawn.set(map, found);
  }
  return found;
}
const layouts = source.boards as Record<string, Record<string, SiteLayout>>;
export function siteLayout(game: Table, id: string): SiteLayout {
  const own = ownMap(game);
  const layout = own
    ? layoutOf(own)[id]
    : layouts[game.players.length === 4 ? "4" : "3"][id];
  if (!layout) throw new Error("Unknown printed map site: " + id);
  return layout;
}
// A saved game may contain coordinates from an older version. Rebase only the
// display copy; server topology, costs, state and legal action IDs stay intact.
export function displayBoard(game: PlayerView): PlayerView {
  const position = <T extends Point & { id: string }>(site: T): T => {
    const { x, y } = siteLayout(game, site.id);
    return { ...site, x, y };
  };
  return {
    ...game,
    board: {
      ...game.board,
      nodes: game.board.nodes.map(position),
      roads: game.board.roads.map(position),
    },
  };
}
export function slotPoint(game: Table, slot: string) {
  const split = slot.lastIndexOf(":"),
    siteId = slot.slice(0, split),
    index = Number(slot.slice(split + 1));
  const point = siteLayout(game, siteId).slots[index];
  if (!point) throw new Error("Unknown printed slot: " + slot);
  return { ...point, siteId };
}

type RoadPoint = [number, number];
const roadPaths = roadSource.boards as unknown as Record<
  string,
  Record<string, Record<string, RoadPoint[]>>
>;
/**
 * The printed road from a site to a toll box, traced on the board art, as
 * points from the site's frame edge to the toll's frame edge.
 */
export function roadPath(
  game: Table,
  roadId: string,
  siteId: string,
): RoadPoint[] | undefined {
  const own = ownMap(game);
  if (own)
    return wayOf(
      own,
      own.roads.find((r) => r.id === roadId)!,
      siteId,
    );
  return roadPaths[game.players.length === 4 ? "4" : "3"][roadId]?.[siteId];
}
/** The region colours printed on the board, or the author's. */
export const colorOf = (map: MapDef | undefined, region: string) =>
  map?.regions?.[region]?.color ?? usualColor(region);
export const regionName = (map: MapDef | undefined, region: string) =>
  map?.regions?.[region]?.name ??
  (region === "R" && !map ? "航道 R" : `${region} 区`);
/**
 * The dust boundary, traced on the original 5000px map scans, in the
 * board's 0–1000 coordinates. Two players use the three-player map
 * (appendix p.23).
 */
export const FOG = {
  3: "M46 165H315 C335 193 320 250 380 270 C430 285 473 288 470 330 C468 355 415 395 400 440 L385 575 C385 615 362 632 363 679 C361 742 300 779 222 775 C155 777 104 746 46 719Z",
  4: "M46 196 C125 170 190 158 250 165 C340 155 410 220 448 270 C488 320 505 375 480 420 C450 460 441 496 446 531 L444 588 C440 620 398 644 408 683 C425 733 375 775 317 772 C250 768 219 728 170 742 C120 760 75 760 46 766Z",
};
/** A printed board written out as a map, to play on or to start from. */
export function officialMap(count: 3 | 4): MapDef {
  const board = boardFor(count);
  const spots = layouts[count];
  return {
    seats: count === 4 ? [4] : [2, 3],
    name: `官方 ${count} 人图`,
    image: board.image,
    printed: true,
    view: { ...(count === 4 ? MAP_VIEWS.tall : MAP_VIEWS.wide) },
    fog: FOG[count],
    nodes: board.nodes.map(({ id, tier, slots }) => {
      const { x, y, ...shape } = spots[id];
      const start = startAt(board, id);
      return { id, tier, x, y, slots, shape, ...(start ? { start } : {}) };
    }),
    roads: board.roads.map(({ id, nodes, slots }) => {
      const { x, y, ...shape } = spots[id];
      return { id, nodes, x, y, slots, shape, paths: roadPaths[count][id] };
    }),
  };
}
/** The curve between each two points: both of them and what bends it. */
const curves = (points: readonly RoadPoint[]) =>
  points.slice(1).map((p2, i): [RoadPoint, RoadPoint, RoadPoint, RoadPoint] => {
    const p1 = points[i];
    const p0 = points[Math.max(0, i - 1)];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    return [
      p1,
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ];
  });
/** Points along the smooth way, for each two it is led through. */
export const smoothPoints = (points: readonly RoadPoint[]): RoadPoint[][] =>
  curves(points).map(([a, b, c, d]) =>
    Array.from({ length: 13 }, (_, n) => {
      const t = n / 12;
      const u = 1 - t;
      const mix = (k: 0 | 1) =>
        u * u * u * a[k] +
        3 * u * u * t * b[k] +
        3 * u * t * t * c[k] +
        t * t * t * d[k];
      return [mix(0), mix(1)];
    }),
  );
/** A smooth SVG path through the points (Catmull-Rom as cubic Béziers). */
export function smoothPath(points: RoadPoint[]): string {
  const [first] = points;
  let d = `M${first[0]},${first[1]}`;
  for (const [, c1, c2, p2] of curves(points))
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1]}`;
  return d;
}
