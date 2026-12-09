import { FACILITY_BY_ID, PATTERN_BY_ID } from "./data.ts";
import { regionCounts, regionOf } from "./bot-choices.ts";
import { regionStandings } from "./engine.ts";
import { uniqueConflict } from "./unique.ts";
import type { PlayerView, Resource } from "./types.ts";

/**
 * Map and city readings the personas use to tell their styles apart (see
 * personaBonus in bot-personas.ts). Public information only.
 */

const me = (view: PlayerView) => view.players.find((p) => p.id === view.me)!;

/** Roads from the city to a node, ignoring tolls; 9 when unreachable. */
export function hopsFromCity(view: PlayerView, target: string | undefined) {
  const start = me(view).city;
  if (!start || !target) return 9;
  const seen = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const node = queue.shift()!;
    if (node === target) return seen.get(node)!;
    for (const road of view.board.roads)
      if (road.nodes.includes(node))
        for (const next of road.nodes)
          if (!seen.has(next)) {
            seen.set(next, seen.get(node)! + 1);
            queue.push(next);
          }
  }
  return 9;
}

/** Opponent influence a city move along this road to this node would remove. */
export function moveStrike(view: PlayerView, road: string, node: string) {
  return [road, node].reduce(
    (n, site) =>
      n +
      (view.sites[site]?.slots.filter((o) => o && o !== view.me).length ?? 0),
    0,
  );
}

/** The most opponent influence one city move can remove right now. */
export function bestStrike(view: PlayerView) {
  const city = me(view).city;
  if (!city) return 0;
  let best = 0;
  for (const road of view.board.roads) {
    if (!road.nodes.includes(city)) continue;
    for (const node of road.nodes)
      if (
        node !== city &&
        !view.players.some((p) => p.id !== view.me && p.city === node)
      )
        best = Math.max(best, moveStrike(view, road.id, node));
  }
  return best;
}

/** This seat's influence and the strongest rival's in a site's region. */
export function regionStanding(view: PlayerView, target: string | undefined) {
  if (!target) return { mine: 0, strongest: 0 };
  const { counts, security } = regionCounts(view, regionOf(view, target));
  const mine = counts.get(view.me) ?? 0;
  const strongest = Math.max(
    security,
    ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
  );
  return { mine, strongest };
}

/** This seat's lead over the strongest rival in a site's region (negative: behind). */
export function regionMargin(view: PlayerView, target: string | undefined) {
  const { mine, strongest } = regionStanding(view, target);
  return mine - strongest;
}

/** Whether the site lies in the region of this seat's city. */
export function inHomeRegion(view: PlayerView, target: string | undefined) {
  const city = me(view).city;
  return !!city && !!target && regionOf(view, city) === regionOf(view, target);
}

/** A road that touches this seat's city: influence there frees its harvest. */
export function cityRoad(view: PlayerView, target: string | undefined) {
  const city = me(view).city;
  return (
    !!city &&
    view.board.roads.some((r) => r.id === target && r.nodes.includes(city))
  );
}

const BASIC: Resource[] = ["rock", "ore", "iron", "prime"];

/** Facilities on offer worth points that this seat may still build. */
export function valuableOffers(view: PlayerView) {
  const built = me(view).built;
  return view.market
    .map((instance) => FACILITY_BY_ID[instance.split("@")[0]])
    .filter(
      (card) => !!card && card.points >= 1 && !uniqueConflict(built, card.id),
    );
}

/**
 * What the builder is short of for the facilities on offer worth points:
 * per resource, the largest shortfall among those cards, weighted up by the
 * card's points (1 point counts half, 2 points three quarters, 3 points in
 * full), since high-value cards are few and often unique.
 */
export function buildNeeds(
  view: PlayerView,
): Partial<Record<Resource, number>> {
  const wallet = me(view).wallet;
  const needs: Partial<Record<Resource, number>> = {};
  for (const card of valuableOffers(view)) {
    const weight = 0.25 + card.points * 0.25;
    for (const r of BASIC) {
      const short = ((card.cost[r] ?? 0) - wallet[r]) * weight;
      if (short > 0) needs[r] = Math.max(needs[r] ?? 0, short);
    }
  }
  return needs;
}

/** Roads from the city to a site; a road counts by its nearer end. */
export function siteHops(view: PlayerView, site: string | undefined) {
  const road = view.board.roads.find((r) => r.id === site);
  return road
    ? Math.min(...road.nodes.map((n) => hopsFromCity(view, n)))
    : hopsFromCity(view, site);
}

/** Final points of the site's region, and whether it is made only of roads. */
export function regionWorth(view: PlayerView, site: string | undefined) {
  const region = site ? regionOf(view, site) : undefined;
  const points =
    regionStandings(view).find((r) => r.region === region)?.points ?? 0;
  const roadsOnly = !view.board.nodes.some((n) => n.region === region);
  return { points, roadsOnly };
}

/** Patterns that put money in hand, which pays early tolls. */
export const CASH_PATTERNS = ["commercial"];

/** Which basic resource a facility's entry effect produces. */
export const PRODUCES: Record<string, Resource[]> = {
  rock7: ["rock"],
  ore6: ["ore"],
  iron4: ["iron"],
  basic5: ["rock", "ore", "iron"],
};

/** The builder's region focus ends once the city panel is (nearly) full. */
export function panelFull(view: PlayerView) {
  return Object.keys(me(view).built).length >= 10;
}

/** Patterns that put influence on the map. */
export const INFLUENCE_PATTERNS = [
  "military",
  "mobilize",
  "composite",
  "outpost",
];
/** Patterns that raise enterprises. */
export const ENTERPRISE_PATTERNS = ["enterprise-park", "o-offices"];

/** Whether an enterprise pattern is out this game. */
export function enterprisePatternsOut(view: PlayerView) {
  return view.patterns.some((id) => ENTERPRISE_PATTERNS.includes(id));
}

export function patternLevel(id: string | undefined) {
  return PATTERN_BY_ID[id ?? ""]?.level ?? 1;
}

/** Final resource score steps (see resourceScoring in the engine). */
const SCORE_STEP: Partial<Record<Resource, number>> = {
  rock: 9,
  ore: 8,
  iron: 6,
  prime: 1,
};
/** Final resource points lost by paying a cost such as "3 源岩、1 异铁". */
export function scoreStepsLost(view: PlayerView, label: string) {
  const names: Record<string, Resource> = {
    源岩: "rock",
    源石: "ore",
    异铁: "iron",
    至纯源石: "prime",
  };
  const wallet = me(view).wallet;
  let lost = 0;
  for (const m of label.matchAll(/(\d+) (至纯源石|源岩|源石|异铁)/g)) {
    const r = names[m[2]];
    const step = SCORE_STEP[r];
    if (!step) continue;
    const have = wallet[r];
    lost +=
      Math.floor(have / step) -
      Math.floor(Math.max(0, have - Number(m[1])) / step);
  }
  return lost;
}

/** Roles that send supply facilities away so new ones are drawn. */
export const MARKET_CYCLERS = ["texas", "eunectes", "o-flow-b"];

/** Whether the seat has no piece on the site and a rival does, with room left. */
export function sharedSite(view: PlayerView, site: string) {
  const slots = view.sites[site]?.slots ?? [];
  return (
    !slots.includes(view.me) &&
    slots.some((s) => s && s !== view.me) &&
    slots.some((s) => !s)
  );
}

/** Whether gaining this much reaches the next final-score step. */
export function reachesScoreStep(
  view: PlayerView,
  resource: Resource,
  amount: number,
) {
  const step = SCORE_STEP[resource];
  if (!step) return false;
  const have = me(view).wallet[resource];
  return Math.floor((have + amount) / step) > Math.floor(have / step);
}
