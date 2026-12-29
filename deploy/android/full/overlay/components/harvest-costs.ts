import type { PlayerView } from "../../../../packages/rules/src/types.ts";

type Tolls = ReadonlyArray<{ road: string; amount: number }>;

/** No saving can mean either a free site or a paid road still needed by
 * another site. Follow only zero-cost links in the actual selected route. */
export function freeHarvestSites(game: PlayerView, tolls: Tolls) {
  const city = game.players.find((p) => p.id === game.me)?.city;
  const reached = new Set<string>(city ? [city] : []);
  const free = new Set(tolls.filter((t) => t.amount === 0).map((t) => t.road));
  if (!free.size) return reached;
  const links = game.board.roads.filter((road) => free.has(road.id));
  let before;
  do {
    before = reached.size;
    for (const link of links)
      if (link.nodes.some((node) => reached.has(node)))
        for (const node of link.nodes) reached.add(node);
  } while (reached.size > before);
  return reached;
}

const total = (tolls: Tolls) => tolls.reduce((n, t) => n + t.amount, 0);

/** The rules have already pruned unused roads in each unselect option.
 * Compare those two bills, never a fresh shortest path or the printed fare. */
export function removalCost(
  node: string,
  freeSites: Set<string>,
  current?: Tolls,
  remaining?: Tolls,
) {
  if (!current || !remaining) return { full: "已选", short: "已选" };
  const now = total(current);
  const saved = now - total(remaining);
  if (saved > 0)
    return { full: `撤回省 ${saved} 金券`, short: `撤掉省${saved}券` };
  if (!now || freeSites.has(node))
    return { full: "免费，撤回不省金券", short: "免费" };
  return { full: "共用航道，单独撤回不省金券", short: "共用航道" };
}
