import { EVENTS } from "./data.ts";
import type { PlayerView, Resource } from "./types.ts";

/**
 * What is still hidden under unexplored sites, from public knowledge only.
 * Each tier's event deck holds exactly one card per site of that tier, and
 * the deck depends on the player count: four players add one green ore, one
 * yellow ore, one yellow iron and a third prime vein in the red zone (six red
 * sites instead of five). Explored sites show which cards are gone, so the
 * rest is known in composition, though not in position.
 */
export type Outlook = {
  /** Unexplored sites of the tier. */
  hidden: number;
  /** Cards left by resource, each with its amount. */
  left: { resource: Resource; amount: number }[];
  /** Chance that an unexplored site of the tier holds a prime vein. */
  primeChance: number;
};

export function tierDeck(tier: string, players: number) {
  return EVENTS.filter(
    (e) => e.tier === tier && (players === 4 || !e.fourOnly),
  ).map((e) => ({ resource: e.resource, amount: e.amount }));
}

export function outlook(view: PlayerView, tier: string): Outlook {
  const left = tierDeck(tier, view.players.length);
  let hidden = 0;
  for (const node of view.board.nodes.filter((n) => n.tier === tier)) {
    const site = view.sites[node.id];
    if (!site?.resource) {
      hidden++;
      continue;
    }
    const i = left.findIndex(
      (c) => c.resource === site.resource && c.amount === site.amount,
    );
    if (i >= 0) left.splice(i, 1);
    else {
      const j = left.findIndex((c) => c.resource === site.resource);
      if (j >= 0) left.splice(j, 1);
    }
  }
  const primes = left.filter((c) => c.resource === "prime").length;
  return { hidden, left, primeChance: hidden ? primes / hidden : 0 };
}

/** Expected worth of exploring one more site of this tier. */
export function expectedFind(
  view: PlayerView,
  tier: string,
  value: Record<Resource, number>,
) {
  const { left } = outlook(view, tier);
  if (!left.length) return 0;
  return (
    left.reduce((n, c) => n + c.amount * value[c.resource], 0) / left.length
  );
}

/** Prime veins on the map, revealed or not, for this player count. */
export function primeVeins(players: number) {
  return tierDeck("red", players).filter((c) => c.resource === "prime").length;
}
