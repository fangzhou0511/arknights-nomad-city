import { ROLE_BY_ID } from "./data.ts";
import {
  influenceTargets,
  permitsInfluenceSite,
  regionStandings,
} from "./engine.ts";
import { attachedExpert, FAN_MODULES } from "./fan/index.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import { facilityThreat } from "./bot-facility-threat.ts";
import type { GameState, PlayerView, RegionStanding } from "./types.ts";

// A public, attached role can give its owner the same effect immediately.
// A separate use of a skill from hand or discard does not copy it. Only
// recognize a single unrestricted placement, never inspect a pending queue.
function follower(v: PlayerView) {
  const play = v.players[v.active].played?.at(-1);
  if (
    !play ||
    !["strategy", "tactic"].includes(play.mode) ||
    v.cause?.actor !== v.me ||
    v.cause?.side !== play.mode
  )
    return;
  const role = ROLE_BY_ID[play.role],
    owner = attachedExpert(play.role);
  if (
    !role ||
    !owner ||
    !v.cause.text.startsWith(role.name + " · ") ||
    !/^放置\s*(?:1|一)\s*个(?:自己的)?影响力[。.]?$/.test(role[v.cause.side]) ||
    !FAN_MODULES.some((m) => m.expert === owner && m.steps?.copy)
  )
    return;
  return v.players.find(
    (p) =>
      p.id !== v.me &&
      p.oripathy?.entrepreneur === owner.id &&
      p.availableMarkers > 0,
  );
}

/** Unlike a later construction, this reply costs no main action. Compare
 * the best available reply on the whole map, not one attack per region.
 * A reinforcement matters only if the next-best target is less valuable. */
export function instantReply(v: PlayerView, base: number[]) {
  if (v.decision?.kind !== "place") return false;
  const rival = follower(v);
  if (!rival) return false;
  const rows = v.regionStandings ?? regionStandings(v);
  const plus = (...ids: string[]) =>
    regionStandings(
      v,
      rows.flatMap(({ region }) =>
        ids.map((playerId) => ({ playerId, region, count: 1 })),
      ),
    );
  const ours = plus(v.me),
    theirs = plus(rival.id),
    both = plus(v.me, rival.id);
  const margin = (r: RegionStanding) =>
    r.winner === v.me ? r.points : r.winner === rival.id ? -r.points : 0;
  const vacant = new Set<string>();
  const index = new Map<string, number>();
  const count = rows.map((r, i) => {
    const before = vacant.size;
    for (const site of r.sites) {
      index.set(site, i);
      if (!permitsInfluenceSite(v, rival.id, site)) continue;
      v.sites[site].slots.forEach((owner, j) => {
        const slot = site + ":" + j;
        if (!owner && !v.oripathy?.security.includes(slot)) vacant.add(slot);
      });
    }
    return vacant.size - before;
  });
  if (!vacant.size) return false;
  const prior = rows.map((r, i) =>
    count[i] ? Math.max(0, margin(r) - margin(theirs[i])) : 0,
  );
  const best = Math.max(...prior);
  const other = rows.map((_, i) =>
    Math.max(0, ...prior.filter((_, j) => j !== i)),
  );
  for (const [i, a] of v.actions.entries()) {
    const j = a.target ? index.get(a.target) : undefined;
    if (j === undefined || base[i] <= -50) continue;
    const room = count[j] - Number(vacant.has(a.command.optionId ?? a.id));
    const response = room ? margin(ours[j]) - margin(both[j]) : 0;
    base[i] +=
      DEFAULT_WEIGHTS.site_region_gain * (best - Math.max(other[j], response));
  }
  return true;
}

/** Resolve an equal-payoff choice between a new lead and denying an
 * existing lead. Compare just the changed region. A free deployment and
 * a paid entry are alternatives; two routes give flexibility, not two
 * separate point swings. No credit for an unplayed or hidden card. */
export function replyRoutes(before: GameState, after: GameState, me: string) {
  const rival = after.players.find((p) => p.id !== me)!;
  const old = regionStandings(before);
  const changed = regionStandings(after).filter((r, i) =>
    r.players.some((p, j) => p.total !== old[i].players[j].total),
  );
  if (changed.length !== 1) return;
  const row = changed[0],
    prior = old.find((r) => r.region === row.region)!;
  const added = prior.winner === null && row.winner === me;
  const removed = prior.winner === rival.id && row.winner === null;
  if (!added && !removed) return;
  for (const [i, p] of row.players.entries()) {
    const delta = added
      ? Number(p.playerId === me)
      : -Number(p.playerId === rival.id);
    if (
      p.influence - prior.players[i].influence !== delta ||
      p.total - prior.players[i].total !== delta
    )
      return;
  }
  const open = influenceTargets(after, rival.id, "place").some((slot) =>
    row.sites.includes(slot.slice(0, slot.lastIndexOf(":"))),
  );
  const response = open
    ? regionStandings(after, [
        { region: row.region, playerId: rival.id, count: 1 },
      ]).find((r) => r.region === row.region)
    : undefined;
  const direct =
    response && (added ? response.winner !== me : response.winner === rival.id);
  const paid = added ? (facilityThreat(after, me)?.(row) ?? 0) : 0;
  return { added, risk: (direct ? 1 : 0) + paid };
}
