import source from "../../../assets/board-layout.json" with { type: "json" };
import roadSource from "../../../assets/board-roads.json" with { type: "json" };
import type { PlayerView } from "../../../packages/rules/src/types.ts";
type Point = { x: number; y: number };
export type SiteLayout = Point & {
  frame: { x: number; y: number; w: number; h: number };
  resource?: { x: number; y: number; w: number; h: number };
  slots: Point[];
};
const layouts = source.boards as Record<string, Record<string, SiteLayout>>;
export function siteLayout(
  game: { players: readonly unknown[] },
  id: string,
): SiteLayout {
  const layout = layouts[game.players.length === 4 ? "4" : "3"][id];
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
export function slotPoint(game: { players: readonly unknown[] }, slot: string) {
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
  game: { players: readonly unknown[] },
  roadId: string,
  siteId: string,
): RoadPoint[] | undefined {
  return roadPaths[game.players.length === 4 ? "4" : "3"][roadId]?.[siteId];
}
/** A smooth SVG path through the points (Catmull-Rom as cubic Béziers). */
export function smoothPath(points: RoadPoint[]): string {
  const [first, ...rest] = points;
  if (!rest.length) return `M${first[0]},${first[1]}`;
  let d = `M${first[0]},${first[1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)],
      p1 = points[i],
      p2 = points[i + 1],
      p3 = points[Math.min(points.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}
