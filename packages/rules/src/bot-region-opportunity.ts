import { pace, roundsLeft } from "./bot-pace.ts";
import { DEFAULT_REGION_POINTS, OFFICIAL_NUMBERS } from "./data.ts";
import { expectedFind } from "./bot-map.ts";
import { publicTotals } from "./bot-teams.ts";
import { resourceValues } from "./bot-resources.ts";
import { regionStandings } from "./engine.ts";
import { FAN_MODULES } from "./fan/index.ts";
import type { PlayerView, RegionStanding, Wallet } from "./types.ts";

const siteOf = (slot: string) => slot.slice(0, slot.lastIndexOf(":"));
const earned = (row: RegionStanding, id: string) =>
  row.winner === id || row.shared?.includes(id) ? row.points : 0;

/** A contested region may be secure, one counter away from falling, or too
 * costly to recover. Compare spending the piece with leaving it in reserve.
 * Count the slots the two sides can actually reach on the revealed board. */
function contest(
  view: PlayerView,
  row: RegionStanding,
  rivals: ReturnType<typeof publicTotals>,
  leader: number,
  horizon: number,
) {
  const mine = row.players.find((p) => p.playerId === view.me)!;
  const stock = view.players.find((p) => p.id === view.me)!.availableMarkers;
  const points =
    view.rules?.regionPoints?.[row.region] ??
    OFFICIAL_NUMBERS.regionPoints[row.region] ??
    DEFAULT_REGION_POINTS;
  const others = row.players.filter((p) => p.playerId !== view.me);
  const strongest = Math.max(...others.map((p) => p.total));
  if (
    !strongest ||
    !points ||
    row.region === view.oripathy?.lock?.region ||
    Math.abs(mine.total - strongest) > horizon + 1
  )
    return;
  const openings = new Map(view.players.map((p) => [p.id, 0]));
  const security = view.oripathy?.security ?? [];
  for (const site of row.sites) {
    const s = view.sites[site];
    if (
      s.publicRoad ||
      (!s.resource && view.board.nodes.some((n) => n.id === site))
    )
      continue;
    const empty = s.slots.filter(
      (owner, i) => !owner && !security.includes(site + ":" + i),
    ).length;
    if (!empty) continue;
    const city = view.players.find((p) => p.city === site);
    for (const [id, n] of openings)
      if (!city || city.id === id) openings.set(id, n + empty);
  }
  const threats = others
    .filter((p) => p.total > 0)
    .map((p) => {
      const opponent = view.players.find((v) => v.id === p.playerId)!;
      const gap = leader - rivals.find((v) => v.playerId === p.playerId)!.total;
      return {
        total: p.total,
        stock: opponent.availableMarkers,
        open: openings.get(p.playerId)!,
        weight: (1 / rivals.length + Math.max(0, 1 - gap / points)) / 2,
      };
    });
  // One rival may commit another counter per round. A response can restore
  // control only if we still have a slot, a marker and an action for it.
  function outlook(change: number, spend: number) {
    let sum = 0;
    for (let turn = 1; turn <= horizon; turn++) {
      let worst = Infinity;
      for (const t of threats) {
        const replies = Math.max(0, Math.min(turn, t.stock, t.open - change));
        const rival = Math.max(strongest, t.total + replies);
        const room = Math.min(
          turn,
          stock - spend,
          openings.get(view.me)! - change - replies,
        );
        const lead = mine.total + change - rival;
        let best = lead > 0 ? points : lead === 0 ? 0 : -points * t.weight;
        for (let n = 1; n <= room; n++) {
          if (lead + n < 0) continue;
          // Spending one main action on each extra piece forgoes another
          // scoring opportunity. Do not assume a comeback is free.
          best = Math.max(best, (lead + n > 0 ? points : 0) - n);
        }
        worst = Math.min(worst, best);
      }
      sum += worst;
    }
    return sum / horizon;
  }
  const base = outlook(0, 0);
  return {
    place: outlook(1, 1) - base,
    enter: outlook(1, 0) - base,
    leave: outlook(-1, 0) - base,
  };
}

/** Native expert turns: compare the actual region swing with spending
 * the main action elsewhere. No inference from the skill text or hand. */
export function adjustRegions(
  view: PlayerView,
  base: number[],
  value: Wallet,
  normal = false,
) {
  const kind = view.decision?.kind;
  const from = kind === "shift-from",
    to = kind === "shift-to";
  const left = roundsLeft(view);
  const middle = left > 3;
  if (
    view.script ||
    view.pieceKinds?.length ||
    view.companyStocks ||
    (middle && (pace(view) < 3 || (view.rules?.ties ?? "none") !== "none")) ||
    left <= 0 ||
    view.phase === "finished" ||
    (kind && !from && !to && kind !== "place") ||
    (!kind && !view.influencePlacements?.length && !view.influenceMoves?.length)
  )
    return;
  const me = view.players.find((p) => p.id === view.me);
  const expert = me?.oripathy?.entrepreneur;
  if (
    !me ||
    !expert ||
    !FAN_MODULES.some(
      (m) => m.expert?.id === expert && !m.id.startsWith("mod-"),
    )
  )
    return;
  const rows = view.regionStandings ?? regionStandings(view);
  const region = new Map(
    rows.flatMap((r, i) => r.sites.map((s) => [s, i] as const)),
  );
  const rivals = publicTotals(view).filter((p) => p.playerId !== view.me);
  if (!rivals.length) return;
  const leader = Math.max(...rivals.map((p) => p.total));
  const forecasts = middle
    ? rows.map((r) => contest(view, r, rivals, leader, Math.min(3, left - 2)))
    : undefined;
  if (forecasts && !forecasts.some(Boolean)) return;
  // A region depends only on its own counters. Two engine passes cover
  // all legal pairs, regardless of the number of slots on the map.
  const changed = (count: number) =>
    regionStandings(
      view,
      rows.map((r) => ({
        region: r.region,
        playerId: view.me,
        count,
      })),
    );
  const plus = changed(1);
  const moves = view.influenceMoves;
  const minus = moves?.length ? changed(-1) : [];
  const cached = new Map<number, number>();
  function swing(dest: string, source?: string) {
    const i = region.get(dest),
      j = source === undefined ? undefined : region.get(source);
    if (i === undefined || i === j) return 0;
    const key = i + ((j ?? -1) + 1) * rows.length;
    const prior = cached.get(key);
    if (prior !== undefined) return prior;
    const delta = (id: string) =>
      earned(plus[i], id) -
      earned(rows[i], id) +
      (j === undefined ? 0 : earned(minus[j], id) - earned(rows[j], id));
    // Denying the leading opponent is worth more than denying a distant
    // rival. Preserve half of the usual field average for ties and uncertainty.
    const field =
      rivals.reduce((sum, r) => sum + delta(r.playerId), 0) / rivals.length;
    const lead =
      Math.max(...rivals.map((r) => r.total + delta(r.playerId))) - leader;
    let edge = delta(view.me) - (field + lead) / 2;
    if (forecasts) {
      const dest = forecasts[i];
      if (j === undefined && dest) edge = (edge + dest.place) / 2;
      else if (j !== undefined) {
        // Do not assume an unopposed source is free to abandon.
        const lost = earned(minus[j], view.me) - earned(rows[j], view.me);
        const gained = earned(plus[i], view.me) - earned(rows[i], view.me);
        edge =
          (edge + (dest?.enter ?? gained) + (forecasts[j]?.leave ?? lost)) / 2;
      }
    }
    const net = (edge * value.score) / Math.sqrt(left);
    cached.set(key, net);
    return net;
  }
  const harvests =
    (left - Number(view.phase === "cleanup" || view.phase === "harvest")) *
    (view.rules?.harvests ?? 1);
  const prices = resourceValues(view, value);
  const access = [new Map<string, number>(), new Map<string, number>()];
  function income(site: string, leaving = false) {
    const cache = access[Number(leaving)];
    const known = cache.get(site);
    if (known !== undefined) return known;
    const spot = view.sites[site];
    if (
      !spot?.resource ||
      harvests <= 0 ||
      me!.city === site ||
      spot.slots.filter((id) => id === view.me).length > Number(leaving) ||
      (view.oripathy?.contracts.includes(view.me) &&
        view.oripathy.security.some((s) => siteOf(s) === site))
    )
      return 0;
    const r = spot.resource;
    const gain =
      left === 1
        ? prices.delta(r, spot.amount * harvests) * value.score
        : prices.price(r, spot.amount);
    cache.set(site, gain);
    return gain;
  }
  if (kind === "place") {
    for (const [i, a] of view.actions.entries()) {
      if (!a.target || !region.has(a.target)) continue;
      // Without rollout verification, keep the site's current income and
      // score. Only tip close choices in an actual contest.
      if (normal && forecasts) {
        const edge = forecasts[region.get(a.target)!]?.place ?? 0;
        base[i] += Math.max(-2, Math.min(2, edge));
        continue;
      }
      const net = swing(a.target) + income(a.target);
      base[i] = middle ? (base[i] + net) / 2 : net + 0.1 * base[i];
    }
    // The loss to opponents is already included above.
    return true;
  }
  const main = (action: string) =>
    view.actions.findIndex(
      (a) => a.command.type === "main" && a.command.action === action,
    );
  const deploy = main("deploy");
  // Exploring can contest exactly the same region. Credit only a
  // deployment's advantage over a legal discovery, after tolls.
  let explore = 0;
  if (main("explore") >= 0 && me.availableMarkers > 0) {
    const finds = new Map<string, number>();
    for (const { target, label } of view.explorationTargets ?? []) {
      const node = view.board.nodes.find((n) => n.id === target);
      if (
        !node ||
        node.region === view.oripathy?.lock?.region ||
        !view.sites[target]?.slots.includes(null) ||
        view.players.some((p) => p.id !== me.id && p.city === target)
      )
        continue;
      if (!finds.has(node.tier))
        finds.set(node.tier, expectedFind(view, node.tier, value));
      const toll = Number(/路费 (\d+)/.exec(label)?.[1] ?? 0);
      explore = Math.max(
        explore,
        swing(target) +
          finds.get(node.tier)! * Math.min(2, harvests) +
          prices.price("cash", -toll),
      );
    }
  }
  // Site priorities are a tie-breaker in the main-action ranking.
  // Don't award the full region twice when search will also score it.
  const promote = (index: number, worth: number, control: number) => {
    if (worth <= explore || worth <= 0) return;
    if (middle) {
      // Before the closing rounds only break close calls. A lucrative
      // harvest alone must not turn into an extra deployment priority.
      const advantage = Math.min(control, worth - explore) / value.score;
      if (advantage > 1) base[index] += Math.min(2, advantage - 1);
      return;
    }
    base[index] = Math.max(
      base[index],
      Math.min(40, 32 + (worth - explore) / value.score),
    );
  };
  let bestDeploy = -Infinity;
  let deployControl = 0;
  if (deploy >= 0 && view.influencePlacements?.length) {
    for (const { target } of view.influencePlacements) {
      const control = swing(target),
        net = control + income(target);
      if (net > bestDeploy) {
        bestDeploy = net;
        deployControl = forecasts?.[region.get(target)!] ? control : 0;
      }
    }
    promote(deploy, bestDeploy, deployControl);
  }
  // Leave movement of opponents and nonstandard counters to rankShifts,
  // which follows individual owners and transfers their special properties.
  if (
    !moves?.length ||
    moves.some((m) => m.owner !== view.me) ||
    rows.some((r) => r.players.some((p) => p.playerId === view.me && p.other))
  )
    return;
  const scores = new Map<string, number>();
  const previous = view.log.at(from ? -1 : -2);
  let best = -Infinity;
  let shiftControl = 0;
  for (const move of moves) {
    const a = siteOf(move.from);
    for (const target of move.destinations) {
      const b = siteOf(target);
      const reverse =
        previous?.actor === view.me &&
        previous.round === view.round &&
        previous.text === "将影响力从 " + b + " 移动至 " + a;
      const control = swing(b, a);
      const net =
        control +
        (a === b ? 0 : income(b) - income(a, true)) -
        (reverse ? 0.5 : 0);
      const key = from ? move.from : target;
      scores.set(key, Math.max(scores.get(key) ?? -Infinity, net));
      if (net > best) {
        best = net;
        shiftControl = forecasts?.[region.get(b)!] ? control : 0;
      }
    }
  }
  if (from || to) {
    for (const [i, action] of view.actions.entries()) {
      const score = scores.get(action.command.optionId ?? action.id);
      if (score !== undefined) base[i] = score <= 0 && from ? score - 3 : score;
    }
    return;
  }
  const shift = main("shift");
  if (shift < 0 || !Number.isFinite(best)) return;
  // Charge the main action once. A second move is optional; value it only
  // after the first move, on the new public position.
  if (best <= 0 && !middle) base[shift] = Math.min(0, base[shift]);
  else if (best > bestDeploy) promote(shift, best, shiftControl);
}
