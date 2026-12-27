import { roundsLeft } from "./bot-pace.ts";
import { teamRegionDelta } from "./bot-teams.ts";
import {
  permitsInfluenceSite,
  regionStandings,
  resourceScoring,
} from "./engine.ts";
import { rulesFor } from "./scenario.ts";
import { partners } from "./fan/script.ts";
import { hasDilemma } from "./oripathy-experts.ts";
import type { PlayerView, RegionStanding, Wallet } from "./types.ts";

const siteOf = (slot: string) => slot.slice(0, slot.lastIndexOf(":"));
const slotIndex = (slot: string) =>
  Number(slot.slice(slot.lastIndexOf(":") + 1));
type Move = NonNullable<PlayerView["influenceMoves"]>[number];

/** Both prompts use the same public, legal pairs. In particular, vacating
 * a winning region has a cost even if the destination looks good alone. */
export function rankShifts(view: PlayerView, value: Wallet) {
  const moves = view.influenceMoves;
  if (!moves?.length) return;
  const source = view.decision?.kind === "shift-from";
  const before = view.regionStandings ?? regionStandings(view);
  const regions = new Map(
    before.flatMap((r) => r.sites.map((s) => [s, r.region] as const)),
  );
  const allies = new Set([view.me, ...partners(view, view.me)]);
  const opposition = Math.max(1, view.players.length - allies.size);
  const remaining =
    roundsLeft(view) -
    Number(view.phase === "cleanup" || view.phase === "harvest");
  const harvests = remaining * (view.rules?.harvests ?? 1);
  const cache = new Map<string, number>();
  const previous = view.log.at(source ? -1 : -2);
  const optional = view.actions.some((a) => a.command.optionId === "skip");
  // One legal opposing deployment may turn a two-marker cushion into
  // lost control. Only charge the change in their best single reply.
  const rival = view.players[1 - view.active];
  const defend =
    remaining === 1 &&
    view.phase === "actions" &&
    !view.script &&
    view.players.length === 2 &&
    view.players[view.active].id === view.me &&
    !view.pieceKinds?.length &&
    !view.companyStocks &&
    (view.rules?.ties ?? "none") === "none" &&
    rival.availableMarkers > 0 &&
    (view.lap < rulesFor(view.rules, 2).laps || view.active === view.first);
  const open = new Set<string>();
  if (defend)
    for (const id of Object.keys(view.sites))
      if (permitsInfluenceSite(view, rival.id, id)) open.add(id);
  function exposure(rows: RegionStanding[], sites: PlayerView["sites"]) {
    let worst = 0;
    for (const row of rows) {
      const diff =
        row.players[view.active].total - row.players[1 - view.active].total;
      if (diff < 0 || diff > 1 || row.points <= worst) continue;
      if (
        row.sites.some(
          (id) =>
            open.has(id) &&
            sites[id].slots.some(
              (p, i) =>
                p === null && !view.oripathy?.security.includes(id + ":" + i),
            ),
        )
      )
        worst = row.points;
    }
    return worst;
  }
  const exposed = defend ? exposure(before, view.sites) : 0;

  function mapDelta(move: Move, to: string) {
    const from = move.from;
    const a = siteOf(from),
      b = siteOf(to);
    const owner = view.players.find((p) => p.id === move.owner)!;
    const gang = owner.oripathy?.gangSlots.includes(from);
    // Ordinary pieces of the same owner crossing the same two regions
    // have identical control effects. Keep exact slots for special pieces.
    const key = view.pieceKinds?.length
      ? JSON.stringify([from, to])
      : JSON.stringify([
          owner.id,
          gang,
          regions.get(a),
          regions.get(b),
          open.has(a),
          open.has(b),
        ]);
    const known = cache.get(key);
    if (known !== undefined) return known;
    const players = !gang
      ? view.players
      : view.players.map((p) =>
          p !== owner
            ? p
            : {
                ...p,
                oripathy: {
                  ...p.oripathy!,
                  gangSlots: p.oripathy!.gangSlots.map((s) =>
                    s === from ? to : s,
                  ),
                },
              },
        );
    const pieces = view.pieces?.[from]
      ? { ...view.pieces, [to]: view.pieces[from] }
      : view.pieces;
    if (pieces && pieces !== view.pieces) delete pieces[from];
    const start = view.sites[a],
      end = view.sites[b];
    const sites = {
      ...view.sites,
      [a]: {
        ...start,
        slots: start.slots.map((id, i) => (i === slotIndex(from) ? null : id)),
      },
      [b]: {
        ...end,
        slots: end.slots.map((id, i) => (i === slotIndex(to) ? owner.id : id)),
      },
    };
    const after = regionStandings({ ...view, sites, players, pieces });
    const points = (row: RegionStanding, team: boolean) => {
      let total = 0;
      for (const id of row.winner ? [row.winner] : (row.shared ?? [])) {
        const p = view.players.find((p) => p.id === id)!;
        const bonus =
          p.oripathy?.entrepreneur === "pioneer" && hasDilemma(p, 7, "B")
            ? 2
            : p.oripathy?.entrepreneur === "agnes" && hasDilemma(p, 7, "A")
              ? 1
              : 0;
        total +=
          ((team ? 0 : row.points) + bonus) *
          (allies.has(id) ? 1 : -1 / opposition);
      }
      return total;
    };
    let delta = defend ? (exposed - exposure(after, sites)) / 2 : 0;
    for (const [i, old] of before.entries()) {
      const next = after[i];
      if (
        old.winner === next.winner &&
        old.points === next.points &&
        !old.shared &&
        !next.shared
      )
        continue;
      const team = teamRegionDelta(view, old, next);
      delta +=
        (team ?? 0) +
        points(next, team !== undefined) -
        points(old, team !== undefined);
    }
    if (gang && hasDilemma(owner, 7, "B")) {
      const count = (slots: string[]) =>
        new Set(slots.map((s) => regions.get(siteOf(s)))).size;
      delta +=
        (count(players.find((p) => p.id === owner.id)!.oripathy!.gangSlots) -
          count(owner.oripathy!.gangSlots)) *
        (allies.has(owner.id) ? 1 : -1 / opposition);
    }
    cache.set(key, delta);
    return delta;
  }

  const scores = new Map<string, number>();
  for (const move of moves) {
    const a = siteOf(move.from);
    const p = view.players.find((p) => p.id === move.owner);
    if (!p) continue;
    const rates = resourceScoring(p, view.players.length, view.rules);
    // The city, another marker or a security contract can keep access.
    const income = (node: string) => {
      const site = view.sites[node],
        r = site.resource;
      if (
        harvests <= 0 ||
        !r ||
        p.city === node ||
        site.slots.some(
          (id, i) => id === p.id && (node !== a || i !== slotIndex(move.from)),
        ) ||
        (view.oripathy?.contracts.includes(p.id) &&
          view.oripathy.security.some((s) => s.startsWith(node + ":")))
      )
        return 0;
      if (remaining === 1 && r !== "score") {
        const rate = rates.find((v) => v.resource === r)!;
        return rate.per
          ? (Math.floor((rate.have + site.amount * harvests) / rate.per) -
              rate.points) *
              value.score
          : 0;
      }
      return site.amount * value[r] * Math.min(2, harvests);
    };
    const lost = income(a);
    for (const to of move.destinations) {
      const b = siteOf(to);
      const reverse =
        previous?.actor === view.me &&
        previous.round === view.round &&
        previous.text === "将影响力从 " + b + " 移动至 " + a;
      const map = a === b ? 0 : mapDelta(move, to);
      const resources = (income(b) - lost) * (allies.has(p.id) ? 1 : -1);
      let score = map * value.score + resources - (reverse ? 0.5 : 0);
      if (optional && score <= 0) score -= 3;
      const id = source ? move.from : to;
      scores.set(id, Math.max(scores.get(id) ?? -Infinity, score));
    }
  }
  if (!scores.size) return;
  return view.actions
    .map((action, index) => {
      const id = action.command.optionId ?? action.id;
      return {
        action,
        index,
        score: id === "skip" ? 0 : (scores.get(id) ?? -100),
      };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);
}
