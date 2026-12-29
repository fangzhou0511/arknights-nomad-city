import { resourceScoring, routeTo, scoreGame } from "./engine.ts";
import { defaultValues, remainingTriggers } from "./bot-enterprise.ts";
import { resourceValues } from "./bot-resources.ts";
import { roundsLeft } from "./bot-pace.ts";
import { exposedControl } from "./bot-region-durability.ts";
import type { GameState, PlayerView } from "./types.ts";

// A lead vulnerable to one deployment has just one window left. The other
// regions keep the same opening discount as role selection.
export function openingScore(s: GameState, me: string) {
  const left = Math.max(1, roundsLeft(s));
  const weight = 1 / Math.sqrt(left);
  const rows = scoreGame(s);
  const value = (r: (typeof rows)[number]) => {
    const all = Object.values(r.regions).reduce((n, x) => n + x, 0);
    const fragile = all ? exposedControl(s, r.playerId) : 0;
    return r.total - all + (all - fragile) * weight + fragile / left;
  };
  const mine = rows.find((r) => r.playerId === me)!;
  const lead =
    value(mine) - Math.max(...rows.filter((r) => r !== mine).map(value));
  return {
    lead,
    correction:
      lead -
      mine.total +
      Object.values(mine.expert ?? {}).reduce((n, x) => n + x, 0),
  };
}

// Only one known, occupied source per player. Several nodes may share
// the same road. Never add the same toll saving for multiple harvests.
function access(s: GameState, id: string, shared?: GameState) {
  const p = s.players.find((p) => p.id === id)!;
  if (!p.city || s.rules?.harvests === 0) return 0;
  const value = defaultValues();
  let best = 0;
  for (const node of s.board.nodes) {
    const site = s.sites[node.id];
    if (
      !site.resource ||
      node.id === p.city ||
      !site.slots.includes(id) ||
      (shared && !shared.sites[node.id].slots.includes(id))
    )
      continue;
    const toll = routeTo(s, id, node.id).cost;
    if (toll <= p.wallet.cash)
      best = Math.max(
        best,
        site.amount * value[site.resource] - toll * value.cash,
      );
  }
  return best / value.score;
}

// A public road can also save the rival a toll. A new or lost site is
// already priced in the role rollout's harvestChange, so exclude it here.
export function roadOpportunity(
  before: GameState,
  after: GameState,
  me: string,
) {
  if (
    !before.board.roads.some(
      (r) => !before.sites[r.id].publicRoad && after.sites[r.id].publicRoad,
    )
  )
    return 0;
  return before.players.reduce(
    (total, p) =>
      total +
      (access(after, p.id, before) - access(before, p.id, after)) *
        (p.id === me ? 1 : -1 / (before.players.length - 1)),
    0,
  );
}

/** Scores the end of a matched search, not every intermediate prompt.
 * Current marker compensation, removals and purchases have already settled.
 * Replace whole resource points with the net price of the wallet change. */
export function openingEndpoint(view: PlayerView, s: GameState) {
  const me = view.me;
  const p = s.players.find((p) => p.id === me)!;
  const value = defaultValues();
  const { price, rates } = resourceValues(view, value);
  const held = resourceScoring(p, s.players.length, s.rules);
  let lead = openingScore(s, me).lead;
  for (const [i, r] of rates.entries())
    lead +=
      price(r.resource, held[i].have - r.have) / value.score -
      (held[i].points - r.points);
  lead += remainingTriggers(view, p.enterprise);
  for (const player of s.players) {
    lead +=
      access(s, player.id) *
      (player.id === me ? 1 : -1 / (s.players.length - 1));
  }
  return lead;
}
