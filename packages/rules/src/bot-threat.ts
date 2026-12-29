import { roundsLeft } from "./bot-pace.ts";
import { regionStandings, resourceScoring } from "./engine.ts";
import { partners } from "./fan/script.ts";
import { hasDilemma } from "./oripathy-experts.ts";
import type { PlayerView, Resource } from "./types.ts";

/** A small extra preference on top of removalSwing, using public information.
 * The displayed score alone omits both contested regions and stored goods. */
export function removalThreat(
  view: PlayerView,
  target: string,
  index: number,
  replace: boolean,
  value: Record<Resource, number>,
) {
  const site = view.sites[target];
  const owner = site?.slots[index];
  if (!owner || owner === view.me) return 0;
  const allies = partners(view, view.me);
  const rivals = view.players.filter(
    (p) => p.id !== view.me && !allies.includes(p.id),
  );
  const victim = rivals.find((p) => p.id === owner);
  if (!victim) return 0;
  const regions = view.regionStandings ?? regionStandings(view);
  const totals = rivals.map(
    (p) =>
      p.wallet.score +
      regions.reduce(
        (total, r) =>
          total +
          (r.winner === p.id || r.shared?.includes(p.id) ? r.points : 0),
        0,
      ) +
      resourceScoring(p, view.players.length, view.rules).reduce(
        (total, r) => total + r.points,
        0,
      ),
  );
  // A one-point lead should not turn every rival into a low priority.
  const gap = Math.max(...totals) - totals[rivals.indexOf(victim)];
  const pressure =
    Math.min(1, (Math.max(...totals) - Math.min(...totals)) / 6) *
    Math.max(0, 1 - gap / 6);
  const key = target + ":" + index;
  const gangs = victim.oripathy?.gangSlots ?? [];
  const gang = gangs.includes(key);
  const region = regions.find((r) => r.sites.includes(target));
  // The 7B point for gang presence is separate from the region's own award.
  const order =
    gang &&
    hasDilemma(victim, 7, "B") &&
    region &&
    !gangs.some(
      (s) => s !== key && region.sites.includes(s.slice(0, s.lastIndexOf(":"))),
    );
  const bonus = (order ? 2 : 0) + pressure;

  const pending = view.phase === "select" || view.phase === "actions";
  const harvests =
    (roundsLeft(view) - (pending ? 0 : 1)) * (view.rules?.harvests ?? 1);
  if (
    harvests <= 0 ||
    !site.resource ||
    victim.city === target ||
    site.slots.some((p, i) => p === owner && i !== index) ||
    (view.oripathy?.contracts.includes(owner) &&
      view.oripathy.security.some((s) => s.startsWith(target + ":")))
  )
    return bonus;

  // Replacing the last opening forces a second move to regain access.
  // Otherwise allow for redeployment, most of all near the owner's city.
  const blocked =
    (replace && !site.slots.includes(null)) ||
    view.players.some((p) => p.city === target) ||
    (view.oripathy?.lock?.region === region?.region && !!region);
  const close =
    victim.city &&
    view.board.roads.some(
      (r) => r.nodes.includes(target) && r.nodes.includes(victim.city!),
    );
  const recovery = blocked ? 1 : close ? 0.55 : 0.75;
  const refill =
    gang &&
    hasDilemma(victim, 1) &&
    victim.availableMarkers > 0 &&
    victim.city &&
    view.sites[victim.city].slots.includes(null);
  // Discount distant harvests. Keep the whole preference below one ordinary
  // region flip even for multiple harvests per round or custom rich sites.
  const yieldLost = site.amount * value[site.resource] * (1 - 0.5 ** harvests);
  return Math.min(
    7,
    bonus +
      yieldLost * recovery * (refill ? 0.7 : 1) * (0.75 + pressure * 0.25),
  );
}
