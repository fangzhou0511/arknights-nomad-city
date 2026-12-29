import {
  FACILITY_BY_ID,
  FACILITY_EFFECT_TEXT,
  PATTERN_BY_ID,
  ROLE_BY_ID,
  redZoneOpensAt,
} from "./data.ts";
import { regionCounts } from "./bot-choices.ts";
import { teamRegionDelta } from "./bot-teams.ts";
import { permitsInfluenceSite, regionStandings } from "./engine.ts";
import { rulesFor } from "./scenario.ts";
import { pace, roundsLeft, shortDuel } from "./bot-pace.ts";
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
  /**
   * Set when markers ran short for the perimeter plan: from then on it only
   * places where one piece wins a region.
   */
  tight?: boolean;
};

/**
 * Entrepreneurs whose abilities hold the player's own markers on their card
 * (Agnes' commands, Thiago's reputation, the pioneer's stored markers), so
 * fewer reach the map. Measured: about 6–8 markers left by round 7 against
 * 10–13 for the others.
 */
const MARKER_HUNGRY = ["agnes", "thiago", "pioneer"];

/** Plan odds per persona; balanced bots keep the standard, plan-free play. */
const PLAN_ODDS: Record<BotPersona, Record<BotPlan, number>> = {
  balanced: { prime: 0, perimeter: 0, squatter: 0 },
  aggressive: { prime: 0.5, perimeter: 0.35, squatter: 0.15 },
  conservative: { prime: 0.2, perimeter: 0.35, squatter: 0.45 },
  // The builder holds its home region and chases resources, not regions.
  builder: { prime: 0.45, perimeter: 0.1, squatter: 0.45 },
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
  // In the base game the aggressive seat rushing the veins half the time
  // measured 0.54 against 0.59 with the base odds below (hard, 120 games).
  const base =
    persona === "aggressive" && !view.expansion
      ? { prime: 0.15, perimeter: 0.6, squatter: 0.25 }
      : PLAN_ODDS[persona];
  const total = BOT_PLANS.reduce((n, p) => n + base[p], 0);
  if (!total) return undefined;
  // The core rush pays off most with four players (three veins, red zone
  // from round 4) and least with two (two veins, red zone only from round 6,
  // where rushing measured well below the other plans).
  const rush = { 2: 0.1, 3: 0.8, 4: 1.25 }[view.players.length] ?? 1;
  // Plans that spend many markers suit entrepreneurs that keep few on hand.
  const entrepreneur = view.players.find((p) => p.id === view.me)?.oripathy
    ?.entrepreneur;
  const hungry = !!entrepreneur && MARKER_HUNGRY.includes(entrepreneur);
  const weights = BOT_PLANS.map((p) =>
    p === "prime"
      ? base[p] * rush * (hungry ? 1.3 : 1)
      : p === "perimeter"
        ? base[p] * (hungry ? 0.6 : 1)
        : base[p] * (hungry ? 0.8 : 1),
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
/** Scenarios may put veins outside the red tier. */
function veinChance(view: PlayerView, node: string) {
  if (view.sites[node]?.resource) return Number(isPrime(view, node));
  const tier = view.board.nodes.find((n) => n.id === node)?.tier;
  return tier && (tier === "red" || view.script)
    ? outlook(view, tier).primeChance
    : 0;
}
const otherVeins = (view: PlayerView) =>
  view.script
    ? ["yellow", "green"].filter((tier) => outlook(view, tier).primeChance > 0)
    : [];
const cityAt = (view: PlayerView, node: string) =>
  view.players.some((p) => p.city === node);

/** Road steps from each site to the nearest red site. */
export function coreDistance(view: PlayerView): Map<string, number> {
  const dist = new Map<string, number>();
  let frontier = view.board.nodes
    .filter((n) => n.tier === "red")
    .map((n) => n.id);
  for (const id of frontier) dist.set(id, 0);
  for (let d = 1; frontier.length; d++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const n of neighbours(view, id))
        if (!dist.has(n)) {
          dist.set(n, d);
          next.push(n);
        }
    frontier = next;
  }
  return dist;
}

/**
 * Doorways worth blocking: the one site a rival city must pass through to
 * reach its only free vein two steps away. Parking there first keeps the
 * rival out of the core; rivals with another route or another vein are left
 * alone, since a block there would only cost this seat a move.
 */
export function blockSpots(view: PlayerView): Set<string> {
  const spots = new Set<string>();
  const veins = view.board.nodes
    .filter((n) => isPrime(view, n.id) && !cityAt(view, n.id))
    .map((n) => n.id);
  for (const rival of view.players) {
    if (rival.id === view.me || !rival.city || isPrime(view, rival.city))
      continue;
    const around = neighbours(view, rival.city);
    // A rival next to a free vein, or with two veins in reach, cannot be held.
    if (veins.some((v) => around.includes(v))) continue;
    const routes = veins.map((vein) => ({
      vein,
      steps: neighbours(view, vein).filter(
        (step) => around.includes(step) && !cityAt(view, step),
      ),
    }));
    const reachable = routes.filter((r) => r.steps.length);
    if (reachable.length !== 1) continue;
    // Only a single doorway can be shut.
    if (reachable[0].steps.length === 1) spots.add(reachable[0].steps[0]);
  }
  return spots;
}

const nextToRed = (view: PlayerView, node: string | null) =>
  !!node &&
  (red(view, node) || neighbours(view, node).some((n) => red(view, n)));
const redOpen = (view: PlayerView) =>
  view.round >= redZoneOpensAt(view.players.length, view.rules);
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
  // Placement plans tighten when, at the pace markers have gone so far, they
  // would clearly run out before the end. Markers parked on patterns or on an
  // entrepreneur card count as gone, since they are off the map. The opening
  // rounds spend fast (first placements, commands, reputation), so judging
  // starts in round 4 and needs a shortfall of a fifth: from round 3 it fired
  // in almost every Oripathy game. The squatter never tightens: its points come
  // from vacated sites, and tightening measured worse for it (0.560 → 0.572).
  if (state.plan === "perimeter" && !state.tight && view.round >= 4) {
    const me = view.players.find((p) => p.id === view.me)!;
    const spent = Math.max(0, me.tokenLimit - me.availableMarkers);
    const pace = spent / (view.round - 1);
    const left = roundsLeft(view);
    if (me.availableMarkers < pace * left * 0.8) {
      next = { ...next, tight: true };
      return { state: next, remark: "影响力吃紧，只守最有把握的区块" };
    }
  }
  if (state.plan === "prime") {
    const me = view.players.find((p) => p.id === view.me)!;
    // Veins still worth racing for: revealed ones without another city on
    // them, or hidden ones in tiers with possible veins.
    const takenByOthers = (node: string) =>
      view.players.some((p) => p.id !== view.me && p.city === node);
    const tiers = ["red", ...otherVeins(view)];
    const veinsLeft =
      view.board.nodes.some(
        (n) => isPrime(view, n.id) && !takenByOthers(n.id),
      ) ||
      tiers.some(
        (tier) =>
          outlook(view, tier).primeChance > 0 &&
          view.board.nodes.some(
            (n) =>
              n.tier === tier &&
              !view.sites[n.id]?.resource &&
              !takenByOthers(n.id),
          ),
      );
    if (!veinsLeft && !isPrime(view, me.city)) {
      next = { ...next, plan: "perimeter", abandoned: true };
      return { state: next, remark: "矿脉都被占了，转去外围打区控" };
    }
  }
  if (state.plan === "prime" && redOpen(view)) {
    const opened = redZoneOpensAt(view.players.length, view.rules);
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
    if (view.round >= opened + 2 && !foothold && !otherVeins(view).length) {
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
    case "prime": {
      const hiddenRed = view.board.nodes.some(
        (n) => n.tier === "red" && !view.sites[n.id]?.resource,
      );
      const scout = redOpen(view) && hiddenRed ? { exploreRank: 15 } : {};
      // Parked on a vein: stay, harvest it every round and scout the core.
      if (isPrime(view, me.city)) return { cityRank: -150, ...scout };
      if (redOpen(view)) {
        const step =
          me.city !== null &&
          neighbours(view, me.city).some(
            (n) =>
              (isPrime(view, n) && !cityAt(view, n)) || blockSpots(view).has(n),
          );
        if (red(view, me.city))
          return { ...(step ? { city: -3, cityRank: 25 } : {}), ...scout };
        return { city: -3, cityRank: 25 };
      }
      // Before it opens, walk the city to the edge of the core.
      return (coreDistance(view).get(me.city ?? "") ?? 9) >= 2
        ? { city: -3, cityRank: 20 }
        : {};
    }
    case "squatter":
      return {
        // Below ending the turn (-100): the city moves only if nothing else can.
        cityRank: -150,
        deployRank: Object.keys(state.vacated).length ? 8 : 0,
      };
    case "perimeter":
      return pace(view) >= 5 && !state.tight ? { deployRank: 4 } : {};
  }
}

/** Extra score for map targets that serve the plan; used like a persona bonus. */
export function planBonus(
  state: PlanState | undefined,
  view: PlayerView,
  action: LegalAction,
  kind: string,
  tactical = true,
): number {
  if (!state) return 0;
  // On a vein, roles that harvest again turn it into points every round.
  if (
    state.plan === "prime" &&
    ["select-role", "operative-draw"].includes(kind) &&
    isPrime(view, view.players.find((p) => p.id === view.me)!.city)
  ) {
    const role = ROLE_BY_ID[action.command.optionId ?? action.id];
    return role && /采集/.test(role.strategy + role.tactic) ? 3 : 0;
  }
  // Cards and abilities: weigh the printed effect against the plan.
  const affinity = effectAffinity(
    view,
    state,
    choiceText(action, kind, action.command.optionId ?? action.id),
  );
  if (!action.target) return affinity;
  const site = action.target;
  const node = view.board.nodes.find((n) => n.id === site);
  switch (state.plan) {
    case "prime":
      if (["city", "starting-city", "initial-node"].includes(kind)) {
        const me = view.players.find((p) => p.id === view.me)!;
        const dist = coreDistance(view);
        const there = dist.get(site) ?? 9;
        const closer = me.city ? (dist.get(me.city) ?? 9) - there : -there;
        // Take a free vein before a rival city next to it can.
        const contested =
          isPrime(view, site) &&
          view.players.some(
            (p) =>
              p.id !== view.me &&
              p.city &&
              neighbours(view, p.city).includes(site),
          );
        return (
          12 * veinChance(view, site) +
          (red(view, site) ? 6 : 0) +
          4 * closer +
          (contested ? 8 : 0) +
          (blockSpots(view).has(site) && !isPrime(view, me.city) ? 12 : 0)
        );
      }
      // Exploring sites pays while veins may still be hidden there.
      if (kind === "explore")
        return (red(view, site) ? 2 : 0) + 10 * veinChance(view, site);
      if (["place", "shift-to", "o:normal-place"].includes(kind))
        return (isPrime(view, site) ? 8 : 0) + (red(view, site) ? 2 : 0);
      return 0;
    case "perimeter": {
      if (["place", "shift-to", "o:normal-place"].includes(kind)) {
        const gain = regionGain(view, regionOf(view, site), 1, tactical);
        // Short of markers: only a piece that wins a region is worth it.
        if (state.tight) return gain >= 3 ? 6 : -3;
        return Math.min(6, 1.5 * gain) - (node?.tier === "red" ? 2 : 0);
      }
      // A parked city counts as two influence in its region.
      if (["city", "starting-city", "initial-node"].includes(kind))
        return node?.tier === "red"
          ? -4
          : Math.min(
              6,
              1.5 * regionGain(view, regionOf(view, site), 2, tactical),
            );
      return 0;
    }
    case "squatter":
      if (["place", "shift-to", "o:normal-place"].includes(kind))
        return (
          (state.vacated[site] !== undefined ? 7 : 0) +
          Math.min(4, regionGain(view, regionOf(view, site), 1, tactical))
        );
      return 0;
  }
}

/**
 * Spending budget a plan adds: the prime rush hoards ore, the fuel for city
 * moves (3 ore each), until its city sits on a vein.
 */
export function planBudget(
  view: PlayerView,
  state: PlanState | null | undefined,
): Partial<Record<"ore", number>> {
  if (state?.plan !== "prime") return {};
  const me = view.players.find((p) => p.id === view.me)!;
  return isPrime(view, me.city) ? {} : { ore: 1.5 };
}

/** What an effect text offers, read from the printed card text. */
/**
 * End-of-game region points this seat gains by adding `extra` influence to a
 * region: the region's value (4 in the core regions E and F, 3 elsewhere) if
 * that turns a deficit or tie into a lead, and 40% of it for padding a lead
 * of one that a single enemy piece would erase. On a team table, count
 * the points of the actual representatives, including shared awards.
 */
export function regionGain(
  view: PlayerView,
  region: string | undefined,
  extra: number,
  tactical = true,
) {
  if (!region) return 0;
  const before = regionStandings(view).find((r) => r.region === region)!;
  const after = regionStandings(view, [
    { region, playerId: view.me, count: extra },
  ]).find((r) => r.region === region)!;
  if (!before || !after) return 0;
  if (tactical && view.script) {
    const gain = teamRegionDelta(view, before, after);
    if (gain !== undefined) return gain;
  }
  const gain =
    (after.winner === view.me || (tactical && after.shared?.includes(view.me))
      ? after.points
      : 0) -
    (before.winner === view.me || (tactical && before.shared?.includes(view.me))
      ? before.points
      : 0);
  // A tie can deny a whole region even when we earn nothing ourselves.
  // Use the map's real tie rule and count the opponent's loss once.
  if (
    tactical &&
    before.winner &&
    before.winner !== view.me &&
    shortDuel(view) &&
    after.winner !== before.winner &&
    !after.shared?.includes(before.winner)
  )
    return gain + before.points;
  if (gain > 0) return gain;
  const { counts } = regionCounts(view, region);
  const mine = counts.get(view.me) ?? 0;
  const strongest = Math.max(
    0,
    ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
  );
  const lead = mine - strongest;
  if (before.winner === view.me && lead === 1 && extra > 0)
    return before.points * 0.4;
  return 0;
}

/** Incremental safety of an actual placement, relative to regionGain.
 * Roads constrain city moves, never ordinary deployments. A closed region
 * can still be attacked by removal or replacement, so keep the bonus bounded. */
export function placementSafety(
  view: PlayerView,
  region: string | undefined,
  target: string,
) {
  if (
    !region ||
    view.players[view.active]?.id !== view.me ||
    view.decision?.kind !== "place" ||
    view.phase !== "actions" ||
    !shortDuel(view) ||
    pace(view) < 3 ||
    roundsLeft(view) < 2 ||
    (view.rules?.ties ?? "none") !== "none"
  )
    return 0;
  const row = view.regionStandings?.find((r) => r.region === region);
  const rival = view.players.find((p) => p.id !== view.me)!;
  // A neutral region already earns its full capture value in siteValue.
  if (!row?.points || !row.sites.includes(target) || !rival.availableMarkers)
    return 0;
  const lead =
    row.players.find((p) => p.playerId === view.me)!.total -
    row.players.find((p) => p.playerId === rival.id)!.total;
  if (lead < -1 || lead > 1) return 0;
  const rules = rulesFor(view.rules, view.players.length);
  const turns = rules.laps - view.lap + Number(view.first !== rival.seat);
  if (turns <= 0) return 0;
  let open = 0;
  for (const site of row.sites)
    if (permitsInfluenceSite(view, rival.id, site))
      open += view.sites[site].slots.filter((o) => o === null).length;
  if (!open) return 0;
  const remaining = open - Number(permitsInfluenceSite(view, rival.id, target));
  // An adjacent city can contest even without an empty slot. This is
  // a public risk estimate, not a prediction of the rival's skill choices.
  const city = rival.city;
  const adjacent =
    city &&
    !row.sites.includes(city) &&
    rival.wallet.ore >= rules.cityCost &&
    view.board.roads.some(
      (road) =>
        road.nodes.includes(city) &&
        road.nodes.some(
          (id) =>
            row.sites.includes(id) &&
            !view.players.some((p) => p.city === id) &&
            view.board.nodes.some(
              (n) =>
                n.id === id &&
                (n.tier !== "red" || view.round >= rules.redZone),
            ),
        ),
    );
  const risk = adjacent ? 0.5 : 1;
  const replies = Math.min(remaining, turns, rival.availableMarkers);
  if (!remaining) return row.points * 0.45 * risk;
  // Keep full credit for denying points. Pad a contested lead only
  // when a second ordinary placement cannot erase it this turn.
  if (
    lead === 1 &&
    replies === 1 &&
    row.players.some((p) => p.playerId === rival.id && p.total > 0)
  )
    return row.points * 0.35 * risk;
  return 0;
}

export function effectTags(text: string) {
  return {
    move: /城市移动|移动城市/.test(text),
    harvest: /采集/.test(text),
    place: /放置.{0,8}影响力|部署/.test(text),
    multi:
      /最多 ?3 ?个|(两|三|2|3)[次个][^，。；]{0,6}影响力|每个[^，。；]{0,10}放置/.test(
        text,
      ),
    explore: /探索/.test(text),
    prime: /至纯源石/.test(text),
  };
}

/**
 * How much a plan wants an effect right now: the rush wants city moves and
 * exploration until it parks on a vein, then harvests and prime; the
 * perimeter wants placements; the squatter wants several placements at once
 * and no city moves. Capped so it only tips choices between similar cards.
 */
export function effectAffinity(
  view: PlayerView,
  state: PlanState | null | undefined,
  text: string,
): number {
  if (!state || !text) return 0;
  const t = effectTags(text);
  const me = view.players.find((p) => p.id === view.me)!;
  let score = 0;
  switch (state.plan) {
    case "prime": {
      const parked = isPrime(view, me.city);
      if (t.move) score += parked ? -2 : 4;
      if (t.explore) score += outlook(view, "red").hidden ? 2 : 0;
      if (t.harvest) score += parked ? 4 : 1;
      if (t.prime) score += 3;
      break;
    }
    case "perimeter":
      if (t.place) score += 3;
      if (t.multi) score += 1;
      if (t.move) score += 1;
      break;
    case "squatter":
      if (t.place) score += 2;
      if (t.multi) score += 3;
      if (t.move) score -= 3;
      break;
  }
  return Math.max(-3, Math.min(3, score / 2));
}

/** Printed text behind a facility or pattern choice; empty for anything else. */
export function choiceText(
  action: LegalAction,
  kind: string,
  id: string,
): string {
  const command = action.command;
  if (command.type === "declare" || kind === "pattern")
    return (
      PATTERN_BY_ID[command.patternId ?? ""]?.description ??
      PATTERN_BY_ID[id]?.description ??
      ""
    );
  if (command.type === "special")
    return PATTERN_BY_ID[command.patternId ?? ""]?.description ?? action.label;
  if (kind === "build") {
    const card = FACILITY_BY_ID[id.split("@")[0]];
    return card ? (FACILITY_EFFECT_TEXT[card.effect] ?? "") : "";
  }
  // Roles, enterprises and abilities were measured to play worse when the
  // plan's taste overrode their finely spaced values, so they stay neutral.
  return "";
}
