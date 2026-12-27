import { EVENT_BY_ID } from "./data.ts";
import { eventPool, scriptEvent, goodsOf } from "./fan/script.ts";
import type { PlayerView, Resource } from "./types.ts";

/**
 * What is still hidden under unexplored sites, from public knowledge only.
 * Scenarios can have more cards than sites. Use the public composition
 * before shuffling, less visible finds, never the order of the real deck.
 */
export type Outlook = {
  /** Unexplored sites of the tier. */
  hidden: number;
  /** Cards left by resource, each with its amount. */
  left: {
    resource: Resource;
    amount: number;
    goods?: Record<string, number>;
  }[];
  /** Chance that an unexplored site of the tier holds a prime vein. */
  primeChance: number;
};

export function tierDeck(
  tier: string,
  players: number,
  table: Pick<PlayerView, "script"> = {},
  places = 0,
): Outlook["left"] {
  return eventPool(table, tier, players, places).map((id) => {
    const custom = scriptEvent(table, id);
    const { resource, amount } = custom ?? EVENT_BY_ID[id];
    return custom?.goods
      ? { resource, amount, goods: custom.goods }
      : { resource, amount };
  });
}

export function outlook(view: PlayerView, tier: string): Outlook {
  const nodes = view.board.nodes.filter((n) => n.tier === tier);
  const left = tierDeck(tier, view.players.length, view, nodes.length);
  let hidden = 0;
  for (const node of nodes) {
    const site = view.sites[node.id];
    if (!site?.resource) {
      hidden++;
      continue;
    }
    const i = left.findIndex(
      (c) =>
        c.resource === site.resource &&
        c.amount === site.amount &&
        Object.keys(c.goods ?? {}).length ===
          Object.keys(site.goods ?? {}).length &&
        Object.entries(c.goods ?? {}).every(
          ([id, n]) => site.goods?.[id] === n,
        ),
    );
    if (i >= 0) left.splice(i, 1);
    else {
      const j = left.findIndex((c) => c.resource === site.resource);
      if (j >= 0) left.splice(j, 1);
    }
  }
  const primes = left.filter((c) => c.resource === "prime").length;
  return {
    hidden,
    left,
    primeChance: hidden && left.length ? primes / left.length : 0,
  };
}

/** Expected worth of exploring one more site of this tier. */
export function expectedFind(
  view: PlayerView,
  tier: string,
  value: Record<Resource, number>,
) {
  const { left, hidden } = outlook(view, tier);
  if (!hidden || !left.length) return 0;
  const goods = goodsOf(view);
  return (
    left.reduce(
      (n, c) =>
        n +
        c.amount * value[c.resource] +
        (c.goods
          ? goods.reduce(
              (v, g) =>
                g.rate
                  ? v + ((c.goods?.[g.id] ?? 0) * value.score) / g.rate
                  : v,
              0,
            )
          : 0),
      0,
    ) / left.length
  );
}

/** Prime veins on the map, revealed or not, for this player count. */
export function primeVeins(players: number) {
  return tierDeck("red", players).filter((c) => c.resource === "prime").length;
}
