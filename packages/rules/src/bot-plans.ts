import { redZoneOpensAt } from "./data.ts";
import { regionCounts } from "./bot-choices.ts";
import { outlook } from "./bot-map.ts";
import type { BotPersona, PersonaCurves } from "./bot-personas.ts";
import type { LegalAction, PlayerView } from "./types.ts";

/**
 * Strategic plans: where on the map a bot plays, independent of its style.
 * Each bot draws one in secret, weighted by its persona, so two bots with the
 * same style still take different routes through a game.
 *
 * - prime: the core rush. Stage the city next to the red zone, explore it as
 *   soon as it opens, park on a prime vein and claim prime nodes. Abandoned
 *   for the perimeter if the city has no foothold soon after it opens.
 * - perimeter: region control outside the core, adding influence where one
 *   or two more pieces take the lead, saving markers for the final rounds.
 * - squatter: the city stays put; influence goes to sites other cities have
 *   just left, and markers are saved for large placements later.
 */
export const BOT_PLANS = ["prime", "perimeter", "squatter"] as const;
export type BotPlan = (typeof BOT_PLANS)[number];
export const PLAN_INFO: Record<BotPlan, { name: string; motto: string }> = {
  prime: { name: "矿脉冲刺", motto: "抢进核心区，把城市停上至纯源石矿脉" },
  perimeter: { name: "外围区控", motto: "避开核心区，在外围区块逐个取得领先" },
  squatter: { name: "坐地捡漏", motto: "城市不动，抢占对手城市离开后的位置" },
};

export type PlanState = {
  plan: BotPlan;
  /** Other players' city positions at this seat's previous decision. */
  cities: Record<string, string | null>;
  /** Sites other cities have left, with the round they left. */
  vacated: Record<string, number>;
  /** Set when the prime rush was given up, so it is announced once. */
  abandoned?: boolean;
};

/** Plan odds per persona; balanced bots keep the standard, plan-free play. */
const PLAN_ODDS: Record<BotPersona, Record<BotPlan, number>> = {
  balanced: { prime: 0, perimeter: 0, squatter: 0 },
  aggressive: { prime: 0.5, perimeter: 0.35, squatter: 0.15 },
  conservative: { prime: 0.2, perimeter: 0.35, squatter: 0.45 },
  builder: { prime: 0.25, perimeter: 0.3, squatter: 0.45 },
  company: { prime: 0.35, perimeter: 0.35, squatter: 0.3 },
};

function cityMap(view: PlayerView) {
  return Object.fromEntries(
    view.players.filter((p) => p.id !== view.me).map((p) => [p.id, p.city]),
  );
}

/** Draws a plan for this seat, or none for balanced bots. */
export function startPlan(
  view: PlayerView,
  persona: BotPersona,
  roll: number,
): PlanState | undefined {
  const base = PLAN_ODDS[persona];
  const total = BOT_PLANS.reduce((n, p) => n + base[p], 0);
  if (!total) return undefined;
  // The core rush pays off most with four players (three veins, red zone
  // from round 4) and least with two (two veins, red zone only from round 6).
  const rush = { 2: 0.3, 3: 0.8, 4: 1.25 }[view.players.length] ?? 1;
  const weights = BOT_PLANS.map((p) =>
    p === "prime" ? base[p] * rush : base[p],
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (const [i, plan] of BOT_PLANS.entries()) {
    acc += weights[i] / sum;
    if (roll < acc) return { plan, cities: cityMap(view), vacated: {} };
  }
  return {
    plan: BOT_PLANS[BOT_PLANS.length - 1],
    cities: cityMap(view),
    vacated: {},
  };
}

const red = (view: PlayerView, node: string | null | undefined) =>
  !!node && view.board.nodes.find((n) => n.id === node)?.tier === "red";
const isPrime = (view: PlayerView, node: string | null | undefined) =>
  !!node && view.sites[node]?.resource === "prime";
function neighbours(view: PlayerView, node: string) {
  return view.board.roads
    .filter((r) => r.nodes.includes(node))
    .flatMap((r) => r.nodes)
    .filter((n) => n !== node);
}
/** 1 on a revealed vein, the hidden-vein odds on an unexplored red site. */
const veinChance = (view: PlayerView, node: string) =>
  isPrime(view, node)
    ? 1
    : red(view, node) && !view.sites[node]?.resource
      ? outlook(view, "red").primeChance
      : 0;
const nextToRed = (view: PlayerView, node: string | null) =>
  !!node &&
  (red(view, node) || neighbours(view, node).some((n) => red(view, n)));
const redOpen = (view: PlayerView) =>
  view.round >= redZoneOpensAt(view.players.length);
const regionOf = (view: PlayerView, site: string) =>
  [...view.board.nodes, ...view.board.roads].find((s) => s.id === site)?.region;

/**
 * Tracks vacated city sites and, for the prime rush, checks whether the core
 * is still within reach. Returns a remark when the plan changes.
 */
export function reviewPlanState(
  view: PlayerView,
  state: PlanState,
): { state: PlanState; remark?: string } {
  const cities = cityMap(view);
  const vacated = { ...state.vacated };
  for (const [id, was] of Object.entries(state.cities))
    if (was && cities[id] !== was) vacated[was] = view.round;
  for (const site of Object.keys(vacated))
    if (Object.values(cities).includes(site) || view.round - vacated[site] > 2)
      delete vacated[site];
  let next: PlanState = { ...state, cities, vacated };
  if (state.plan === "prime") {
    const me = view.players.find((p) => p.id === view.me)!;
    // Veins still worth racing for: revealed ones without another city on
    // them, or hidden ones under unexplored red sites.
    const takenByOthers = (node: string) =>
      view.players.some((p) => p.id !== view.me && p.city === node);
    const veinsLeft =
      view.board.nodes.some(
        (n) => isPrime(view, n.id) && !takenByOthers(n.id),
      ) ||
      (outlook(view, "red").primeChance > 0 &&
        view.board.nodes.some(
          (n) =>
            n.tier === "red" &&
            !view.sites[n.id]?.resource &&
            !takenByOthers(n.id),
        ));
    if (!veinsLeft && !isPrime(view, me.city)) {
      next = { ...next, plan: "perimeter", abandoned: true };
      return { state: next, remark: "矿脉都被占了，转去外围打区控" };
    }
  }
  if (state.plan === "prime" && redOpen(view)) {
    const opened = redZoneOpensAt(view.players.length);
    const me = view.players.find((p) => p.id === view.me)!;
    // Still in the race while the city sits next to an open red site.
    const openRed = view.board.nodes.some(
      (n) =>
        n.tier === "red" &&
        !view.players.some((p) => p.city === n.id) &&
        me.city !== null &&
        neighbours(view, me.city).includes(n.id),
    );
    const foothold =
      red(view, me.city) ||
      openRed ||
      Object.entries(view.sites).some(
        ([site, s]) => isPrime(view, site) && s.slots.includes(view.me),
      );
    if (view.round >= opened + 2 && !foothold) {
      next = { ...next, plan: "perimeter", abandoned: true };
      return { state: next, remark: "矿脉抢不过了，转去外围打区控" };
    }
  }
  return { state: next };
}

/**
 * Turning points the plan moves on the main-action curves: the prime rush
 * makes city moves urgent until the city reaches the core, the squatter keeps
 * its city still and holds markers early, the perimeter deploys late.
 */
export function planCurves(
  view: PlayerView,
  state: PlanState | undefined,
): PersonaCurves {
  if (!state) return {};
  const me = view.players.find((p) => p.id === view.me)!;
  switch (state.plan) {
    case "prime":
      if (redOpen(view))
        return red(view, me.city) ? {} : { city: -3, cityRank: 25 };
      return view.round >= 2 && !nextToRed(view, me.city)
        ? { city: -2, cityRank: 12 }
        : {};
    case "squatter":
      return {
        // Below ending the turn (-100): the city moves only if nothing else can.
        cityRank: -150,
        deployRank: Object.keys(state.vacated).length ? 8 : 0,
      };
    case "perimeter":
      return view.round >= 5 ? { deployRank: 4 } : {};
  }
}

/** Extra score for map targets that serve the plan; used like a persona bonus. */
export function planBonus(
  state: PlanState | undefined,
  view: PlayerView,
  action: LegalAction,
  kind: string,
): number {
  if (!state || !action.target) return 0;
  const site = action.target;
  const node = view.board.nodes.find((n) => n.id === site);
  switch (state.plan) {
    case "prime":
      if (["city", "starting-city", "initial-node"].includes(kind))
        return (
          12 * veinChance(view, site) +
          (red(view, site) ? 6 : 0) +
          (nextToRed(view, site) ? 3 : 0)
        );
      // Exploring red sites pays while veins may still be hidden there.
      if (kind === "explore")
        return red(view, site) ? 2 + 10 * veinChance(view, site) : 0;
      if (["place", "shift-to", "o:normal-place"].includes(kind))
        return (isPrime(view, site) ? 8 : 0) + (red(view, site) ? 2 : 0);
      return 0;
    case "perimeter": {
      if (["place", "shift-to", "o:normal-place"].includes(kind)) {
        if (node && node.tier === "red") return -3;
        const { counts, security } = regionCounts(view, regionOf(view, site));
        const mine = counts.get(view.me) ?? 0;
        const strongest = Math.max(
          security,
          ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
        );
        const gap = strongest - mine;
        return gap >= -1 && gap <= 1 ? 4 : gap < -1 ? -2 : 0;
      }
      if (["city", "starting-city", "initial-node"].includes(kind)) {
        if (node?.tier === "red") return -4;
        // A parked city counts as two influence in its region.
        const { counts } = regionCounts(view, regionOf(view, site));
        const mine = counts.get(view.me) ?? 0;
        const strongest = Math.max(
          0,
          ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
        );
        return strongest - mine >= 0 && strongest - mine <= 2 ? 3 : 0;
      }
      return 0;
    }
    case "squatter":
      if (["place", "shift-to", "o:normal-place"].includes(kind))
        return state.vacated[site] !== undefined ? 7 : 0;
      return 0;
  }
}
