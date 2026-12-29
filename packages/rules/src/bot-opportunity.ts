import { buildChoices, regionStandings } from "./engine.ts";
import { FACILITY_BY_ID, RESOURCES, RESOURCE_NAMES } from "./data.ts";
import { completedPatterns, specialYield } from "./bot-patterns.ts";
import { expectedFind } from "./bot-map.ts";
import { roundsLeft } from "./bot-pace.ts";
import { teamRegionDelta } from "./bot-teams.ts";
import { facilityEffects } from "./fan/index.ts";
import { skillEffects } from "./bot-skill-effects.ts";
import type { BotWeights } from "./bot-weights.ts";
import type {
  GameState,
  PlayerView,
  Resource,
  Reward,
  Wallet,
} from "./types.ts";

type Price = (r: Resource, n: number) => number;

/** Only the offered payments are legal. Combine the entry and the bill
 * before pricing them so a refund does not cost a conversion point. */
function bestBuild(
  view: PlayerView,
  state: GameState | undefined,
  w: BotWeights,
  price: Price,
  followUp = false,
) {
  if (
    !state ||
    state.revision !== view.revision ||
    state.active !== view.active ||
    state.players[state.active]?.id !== view.me
  )
    return;
  const actions = buildChoices(state, view.me);
  const menu: PlayerView = {
    ...view,
    actions,
    decision: { kind: "build", title: "", playerId: view.me, options: [] },
  };
  const seen = new Set<string>();
  let best = -Infinity;
  for (const a of actions) {
    const [instance, cell, mode] = a.id.split(":");
    const id = instance.split("@")[0];
    const card = FACILITY_BY_ID[id];
    if (!card) continue;
    const bill = a.label.split(" · ").at(-1)!;
    const key = id + ":" + mode + ":" + bill + (followUp ? ":" + cell : "");
    const fixed = facilityEffects(id);
    // A workshop formula can read the particular cell.
    if (fixed || card.effect === "none" || !id.startsWith("fan-")) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const net: Reward = { score: card.points };
    if (bill !== "免费") {
      const known = bill.split("、").every((part) => {
        const match = /^(\d+) (\S+)$/.exec(part);
        const r =
          match && RESOURCES.find((r) => RESOURCE_NAMES[r] === match[2]);
        if (!r || !match) return false;
        net[r] = (net[r] ?? 0) - Number(match[1]);
        return true;
      });
      if (!known) continue;
    }
    const effects =
      fixed ?? (card.effect !== "none" ? skillEffects(menu, a) : undefined);
    let total = 0;
    if (
      card.effect !== "none" &&
      (!effects || effects.some((e) => e.kind !== "gain"))
    )
      total = w.build_effect;
    for (const e of effects ?? [])
      if (e.kind === "gain")
        for (const r of RESOURCES) net[r] = (net[r] ?? 0) + (e.reward[r] ?? 0);
    for (const r of RESOURCES) if (net[r]) total += price(r, net[r]!);
    // Keep the payment, cell and new action on the same affordable build.
    // Credit only the best new use, not every overlapping pattern.
    if (followUp && roundsLeft(view) > 1) {
      const next = completedPatterns(view, id, Number(cell)).filter(
        (pattern) =>
          !view.players[view.active].claims.some(
            (c) => c.patternId === pattern && c.uses !== 0,
          ),
      );
      total +=
        w.res_score *
        Math.max(0, ...next.map((pattern) => specialYield(view, pattern)));
    }
    best = Math.max(best, total);
  }
  return Number.isFinite(best) ? best : undefined;
}

/** A deployment or discovery can earn access to a harvest and change the
 * region result. Compare legal targets only, reusing one delta per region.
 * No event is drawn. Expected yields use the public composition of the tier. */
function mapOptions(
  view: PlayerView,
  w: BotWeights,
  value: Wallet,
  price: Price,
  immediateMargin: boolean,
) {
  const p = view.players.find((p) => p.id === view.me)!;
  const current = view.regionStandings ?? regionStandings(view);
  const regions = new Map(
    current.flatMap((r) => r.sites.map((site) => [site, r] as const)),
  );
  const cache = new Map<string, number>();
  const finds = new Map<string, number>();
  const left = Math.max(1, roundsLeft(view));
  const harvests = Math.min(2, left) * (view.rules?.harvests ?? 1);
  function control(site: string) {
    const old = regions.get(site);
    if (!old) return 0;
    const region = old.region;
    if (cache.has(region)) return cache.get(region)!;
    const after = regionStandings(view, [
      { region, playerId: view.me, count: 1 },
    ]).find((r) => r.region === region)!;
    const own = (r: typeof after) =>
      r.winner === view.me || r.shared?.includes(view.me) ? r.points : 0;
    // A skill valued on the immediate score gap must compete against a
    // deployment on that same scale. In a duel a tie can deny the entire
    // award even though it earns our seat no points.
    const rival = (r: typeof after) =>
      view.players.length === 2 &&
      ((r.winner && r.winner !== view.me) ||
        r.shared?.some((id) => id !== view.me))
        ? r.points
        : 0;
    const denial = immediateMargin ? rival(old) - rival(after) : 0;
    const delta =
      teamRegionDelta(view, old, after) ?? own(after) - own(old) + denial;
    const worth =
      (delta * value.score) / (immediateMargin ? 1 : Math.sqrt(left));
    cache.set(region, worth);
    return worth;
  }
  return (explore: boolean) => {
    const choices = explore
      ? view.explorationTargets
      : view.influencePlacements;
    if (!choices?.length) return;
    let best = -Infinity;
    for (const { target, label } of choices) {
      const site = view.sites[target];
      if (!site) continue;
      const access = p.city === target || site.slots.includes(p.id);
      if (!explore) {
        const income =
          site.resource && !access
            ? price(site.resource, site.amount * harvests)
            : 0;
        best = Math.max(best, control(target) + income);
        continue;
      }
      const node = view.board.nodes.find((n) => n.id === target);
      if (!node) continue;
      const place =
        p.availableMarkers > 0 &&
        node.region !== view.oripathy?.lock?.region &&
        site.slots.includes(null) &&
        !view.players.some((v) => v.id !== p.id && v.city === target);
      if (!finds.has(node.tier))
        finds.set(node.tier, expectedFind(view, node.tier, value));
      const income = place && !access ? finds.get(node.tier)! * harvests : 0;
      const toll = Number(/路费 (\d+)/.exec(label)?.[1] ?? 0);
      best = Math.max(
        best,
        w.site_unexplored +
          income +
          price("cash", -toll) +
          (place ? control(target) : 0),
      );
    }
    return Number.isFinite(best) ? best : undefined;
  };
}

/** Put the skill just above or below the strongest ordinary priority by
 * the difference in net value. Keep ordinary actions in their own order.
 * Unpriced alternatives retain the old break-even point (32 + net). */
export function mainOpportunity(
  view: PlayerView,
  state: GameState | undefined,
  base: number[],
  w: BotWeights,
  value: Wallet,
  price: Price,
  immediateMargin = false,
  followUp = false,
) {
  let rank = -Infinity,
    worth = 0;
  let map: ReturnType<typeof mapOptions> | undefined;
  for (const [i, action] of view.actions.entries()) {
    if (
      action.command.type !== "main" &&
      !(action.command.type === "special" && action.group === "main")
    )
      continue;
    const id = action.command.action;
    let net: number | undefined;
    if (id === "build") net = bestBuild(view, state, w, price, followUp);
    if (id === "deploy" || id === "explore") {
      map ??= mapOptions(view, w, value, price, immediateMargin);
      net = map(id === "explore");
    }
    rank = Math.max(rank, base[i]);
    worth = Math.max(worth, net ?? base[i] - 32);
  }
  if (Number.isFinite(rank)) return { rank, worth };
}
