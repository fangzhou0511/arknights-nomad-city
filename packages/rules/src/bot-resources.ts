import { resourceScoring } from "./engine.ts";
import { harvestGoods } from "./bot-goods.ts";
import { objectiveChange } from "./bot-goals.ts";
import { hasDilemma } from "./oripathy-experts.ts";
import { roundsLeft } from "./bot-pace.ts";
import type { BotDifficulty } from "./bot-personas.ts";
import type {
  LegalAction,
  PlayerView,
  Resource,
  Reward,
  Wallet,
} from "./types.ts";

const resources: Record<string, Resource> = {
  源岩: "rock",
  源石: "ore",
  异铁: "iron",
  金券: "cash",
  至纯源石: "prime",
  分: "score",
};
const payments = new Set([
  "build",
  "build-payment",
  "o:build-payment",
  "o:basic-payment",
  "o:investment",
  "composite-payment",
]);

/** Price a whole change, not each unit separately. Engine rates include
 * scenario overrides, Paul's alternate rates and Martin's stacked iron. */
export function resourcePricing(
  view: PlayerView,
  difficulty: BotDifficulty | undefined,
  value: Wallet,
) {
  if (difficulty !== "normal" && difficulty !== "hard") return;
  const decision = view.decision;
  if (!decision) return;
  const kind = decision.kind;
  if (kind === "sell") {
    const project = objectiveChange(view, {});
    if (!project) return;
    return (_action: LegalAction, id: string, base: number) => {
      const [key, count] = id.split(":");
      const offer = decision.trade?.[key as Resource];
      const n = Number(count);
      if (!offer || !Number.isInteger(n) || n <= 0 || n > offer.sell)
        return base;
      return base + value.score * project({ [key]: -n, cash: n * offer.price });
    };
  }
  if (
    !payments.has(kind) &&
    !["harvest", "allocate", "least", "pay-basic", "commercial"].includes(kind)
  )
    return;
  const goods =
    kind === "harvest" && view.script ? harvestGoods(view) : undefined;
  const pending: Reward = {};
  const toll = (id: string) =>
    decision.options
      .find((o) => o.id === id)
      ?.preview?.tolls?.reduce((sum, t) => sum + t.amount, 0);
  if (kind === "harvest") {
    pending.cash = -(toll("done") ?? 0);
    for (const node of decision.map?.selected ?? []) {
      const site = view.sites[node];
      if (site?.resource)
        pending[site.resource] = (pending[site.resource] ?? 0) + site.amount;
    }
  }
  const { price, weight, rates, delta } = resourceValues(view, value, pending);
  const project = objectiveChange(view, pending);
  const bonusFor = (change: Reward) => (project?.(change) ?? 0) * value.score;
  return (action: LegalAction, id: string, base: number, entry?: Reward) => {
    if (kind === "harvest") {
      const site = view.sites[action.target ?? ""];
      if (!site?.resource || id !== action.target) return base;
      const cost =
        toll(id) ?? Number(/总路费 (\d+)/.exec(action.label)?.[1] ?? 0);
      const extra = cost - (toll("done") ?? 0);
      const bonus =
        (goods?.(id) ?? 0) * value.score +
        bonusFor(
          site.resource === "cash"
            ? { cash: site.amount - extra }
            : { [site.resource]: site.amount, cash: -extra },
        );
      if (site.resource === "cash")
        return price("cash", site.amount - extra) + bonus;
      return price(site.resource, site.amount) + price("cash", -extra) + bonus;
    }
    if (
      kind === "allocate" ||
      kind === "least" ||
      kind === "pay-basic" ||
      kind === "commercial"
    ) {
      const r = id as Resource;
      if (!Object.hasOwn(value, r)) return base;
      if (kind === "pay-basic") return price(r, -1) + bonusFor({ [r]: -1 });
      if (kind === "commercial") {
        const n = r === "cash" ? 4 : 1;
        return price(r, n) + bonusFor({ [r]: n });
      }
      const amount = kind === "least" ? 4 : 1;
      const step = rates.find((v) => v.resource === r)?.toNext;
      const count =
        kind === "allocate"
          ? Number(/剩 (\d+) 个/.exec(decision.title)?.[1] ?? 1)
          : 1;
      // If two or more picks remain, avoid splitting them short of a point.
      const progress = step && step > 1 && step <= count ? 1 / step : 0;
      return (
        (1 - weight) * base +
        weight * value.score * (delta(r, amount) + progress) +
        bonusFor({ [r]: amount })
      );
    }
    // A subsidy lists the substitution before the colon and the actual bill
    // after it. Counting both would charge for materials the player saved.
    const bill = action.label.slice(action.label.lastIndexOf("：") + 1);
    const net =
      project || (entry && Object.keys(entry).length)
        ? { ...entry }
        : undefined;
    let normal = 0,
      adjusted = 0;
    for (const [, count, name] of bill.matchAll(
      /(\d+) (至纯源石|源岩|源石|异铁|金券|分)/g,
    )) {
      const r = resources[name];
      normal += Number(count) * value[r];
      if (net) net[r] = (net[r] ?? 0) - Number(count);
      else adjusted += price(r, -Number(count));
    }
    if (net) {
      for (const r of Object.keys(net) as Resource[])
        adjusted += price(r, net[r]!);
      adjusted += bonusFor(net);
    }
    // Preserve the facility's points, effect, layout and persona preference.
    return kind === "build"
      ? base + normal + adjusted
      : normal
        ? adjusted
        : base;
  };
}

/** Net effect of a skill or a purchase at the current conversion thresholds. */
export function resourceValues(
  view: PlayerView,
  value: Wallet,
  pending: Reward = {},
) {
  const me = view.players.find((p) => p.id === view.me)!;
  const rates = resourceScoring(me, view.players.length, view.rules);
  const reserve =
    me.oripathy?.entrepreneur === "pioneer" && hasDilemma(me, 7, "A");
  const left = roundsLeft(view);
  const closing =
    left <= 1 && (view.phase === "cleanup" || view.phase === "harvest");
  // Early resources still fund construction and movement. A late exchange
  // should protect whole points, retaining a small preference for useful change.
  const weight = closing ? 0.95 : left <= 1 ? 0.7 : left === 2 ? 0.3 : 0.08;
  const delta = (r: Resource, amount: number) => {
    if (r === "score") return amount;
    const rate = rates.find((v) => v.resource === r)!;
    const before = rate.have + (pending[r] ?? 0);
    const after = Math.max(0, before + amount);
    const steps = (per: number) =>
      Math.floor(after / per) - Math.floor(before / per);
    return (
      (rate.per ? steps(rate.per) : 0) +
      (reserve && r === "prime" ? steps(4) : 0)
    );
  };
  const price = (r: Resource, n: number) =>
    (1 - weight) * value[r] * n + weight * value.score * delta(r, n);
  return { price, weight, rates, delta };
}
