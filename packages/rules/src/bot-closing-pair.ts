import {
  applyCommand,
  getLegalActions,
  influenceTargets,
  permitsInfluenceSite,
  regionStandings,
} from "./engine.ts";
import { roundsLeft } from "./bot-pace.ts";
import type { GameState, LegalAction, RegionStanding } from "./types.ts";

// This is a shortlist, not an award of points. Every pair must still play
// through both native menus, all reactions and the rest of its payment.
type Pair = {
  place: LegalAction;
  remove: string;
  same: boolean;
  gain: number;
  areas: string[];
};
export function independent(a: Pair, b: Pair) {
  return a.areas.every((r) => !b.areas.includes(r));
}
/** The regional estimate is only a shortlist. The real first move can
 * consume a marker, lock a slot or insert a reaction before removal. */
export function* playClosingPairs(s: GameState, id: string, pairs: Pair[]) {
  const placed = new Map<string, GameState>();
  for (const pair of pairs) {
    const after =
      placed.get(pair.place.id) ?? applyCommand(s, id, pair.place.command);
    placed.set(pair.place.id, after);
    if (
      after.decision?.kind !== "remove" ||
      after.decision.private ||
      after.decision.playerId !== id ||
      after.parallel ||
      after.randomState !== s.randomState
    )
      continue;
    const take = getLegalActions(after, id).find((a) => a.id === pair.remove);
    if (take) yield { pair, state: applyCommand(after, id, take.command) };
  }
}
export function closingPairs(
  s: GameState,
  id: string,
  actions: LegalAction[],
): Pair[] {
  const next = s.queue[0];
  if (
    s.decision?.kind !== "place" ||
    next?.kind !== "remove" ||
    next.actor !== id ||
    s.players.length !== 2 ||
    s.pieceKinds?.length
  )
    return [];
  const rival = s.players.find((p) => p.id !== id)!.id;
  const rows = regionStandings(s);
  const index = new Map<string, number>();
  rows.forEach((r, i) => r.sites.forEach((site) => index.set(site, i)));
  // Only one representative of each region. Seal a slot the defender
  // could otherwise reuse and prefer removing pieces they cannot replace.
  const places = new Map<number, LegalAction>(),
    takes = new Map<number, string>();
  for (const a of actions) {
    if (!a.target) continue;
    const i = index.get(a.target);
    if (i === undefined) continue;
    const old = places.get(i);
    if (
      !old ||
      (!permitsInfluenceSite(s, rival, old.target!) &&
        permitsInfluenceSite(s, rival, a.target))
    )
      places.set(i, a);
  }
  for (const slot of influenceTargets(s, id, "remove")) {
    const [site, n] = slot.split(":");
    if (s.sites[site].slots[Number(n)] !== rival) continue;
    const i = index.get(site);
    if (i === undefined) continue;
    const old = takes.get(i);
    if (
      !old ||
      (permitsInfluenceSite(s, rival, old.split(":")[0]) &&
        !permitsInfluenceSite(s, rival, site))
    )
      takes.set(i, slot);
  }
  if (!places.size || !takes.size) return [];
  // A delta affects only its region. Score all possible regions in three
  // passes instead of replaying the cartesian product of physical slots.
  const value = (r: RegionStanding) =>
    r.winner ? (r.winner === id ? 1 : -1) * r.points : 0;
  const place = rows.map((r) => ({ region: r.region, playerId: id, count: 1 }));
  const take = rows.map((r) => ({
    region: r.region,
    playerId: rival,
    count: -1,
  }));
  const gains = (d: typeof place) =>
    regionStandings(s, d).map((r, i) => value(r) - value(rows[i]));
  const add = gains(place),
    remove = gains(take),
    both = gains([...place, ...take]);
  const pairs: Pair[] = [];
  for (const [i, a] of places)
    for (const [j, b] of takes)
      pairs.push({
        place: a,
        remove: b,
        same: i === j,
        gain: i === j ? both[i] : add[i] + remove[j],
        areas: i === j ? [rows[i].region] : [rows[i].region, rows[j].region],
      });
  pairs.sort((a, b) => b.gain - a.gain);
  const best = pairs[0],
    other = pairs.find((p) => p.same !== best.same);
  // A single added marker can swing at most one region's points. Preserve
  // two independent larger swings even if the top pair straddles both.
  // Region pairs, not slots, bound this scan. Replay at most three lines.
  const single = Math.max(...rows.map((r) => r.points));
  const shortlist = [best];
  if (best.gain > single && roundsLeft(s) === 2) {
    for (const a of pairs) {
      if (a.gain <= single) break;
      const b = pairs.find((p) => p.gain > single && independent(a, p));
      if (!b) continue;
      if (a !== best) shortlist.push(a);
      shortlist.push(b);
      break;
    }
    // If a defender just broke one fork, price the smaller surviving
    // response too. Do not treat reducing its swing as eliminating it.
    if (shortlist.length === 1) {
      const fallback = pairs.find((p) => p.gain > 0 && independent(best, p));
      if (fallback) shortlist.push(fallback);
    }
  }
  if (
    other &&
    shortlist.length < 3 &&
    !shortlist.some((p) => p.same === other.same)
  )
    shortlist.push(other);
  if (shortlist.length >= 3) return shortlist;
  const alternate = pairs.find(
    (p) => !shortlist.includes(p) && p.gain === best.gain,
  );
  if (alternate) shortlist.push(alternate);
  return shortlist;
}
