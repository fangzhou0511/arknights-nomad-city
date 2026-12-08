import { regionCounts } from "./bot-choices.ts";
import { regionStandings, type RegionPosition } from "./engine.ts";
import type { PlayerView } from "./types.ts";

/**
 * Foresight for a crowded map. As the game goes on, regions settle into
 * standoffs where one more piece of one's own no longer flips anything and
 * free slots run out; only taking a rival's influence off the map changes the
 * region scores then. Measured in all-bot games: by round 8 a seat has about
 * 0.3 regions one piece behind with no free slot left, worth 3–4 points each,
 * and another 0.3–0.5 one behind where a replacement flips in one action
 * what placing needs two for. A seat without a way to remove influence plans
 * for this from mid-game: it keeps and recruits roles that remove, and
 * raises companies whose effects remove.
 *
 * Only with the expansion: in the base game the removal roles are the only
 * source, and their other sides (Texas' cash, Liskarm's two placements)
 * are worth more there. Against the previous standard bot (180 games per
 * mode, 2–4 players): Oripathy 0.461, expansion 0.453; base 0.532 before
 * it was left out.
 */

/** Roles that can take a rival's influence off the map, and on which side. */
export const REMOVAL_ROLES: Record<string, "strategy" | "tactic"> = {
  liskarm: "tactic",
  texas: "tactic",
  w: "tactic",
  silverash: "tactic",
  mountain: "strategy",
  "o-hellagur": "strategy",
};

/** Companies whose low levels remove or replace influence. */
export const REMOVAL_COMPANIES = ["blacksteel", "stonehoove", "rim"];

/**
 * Regions where this seat is level or one piece behind, a rival holds the
 * lead, and no free slot is left for this seat: only removing or replacing
 * a rival piece changes them.
 */
export function flipTargets(view: PlayerView) {
  if (!view.expansion) return 0;
  const regions = new Set(
    [...view.board.nodes, ...view.board.roads].map((s) => s.region),
  );
  let targets = 0;
  for (const region of regions) {
    if (hasFreeSlot(view, region)) continue;
    const { counts, security } = regionCounts(view, region);
    const mine = counts.get(view.me) ?? 0;
    const best = Math.max(
      security,
      ...[...counts].filter(([id]) => id !== view.me).map(([, n]) => n),
    );
    if (best > 0 && mine - best >= -1 && mine - best <= 0) targets++;
  }
  return targets;
}

function hasFreeSlot(view: PlayerView, region: string) {
  const security = view.oripathy?.security ?? [];
  return [...view.board.nodes, ...view.board.roads].some((s) => {
    if (s.region !== region) return false;
    const site = view.sites[s.id];
    const node = view.board.nodes.find((n) => n.id === s.id);
    if (
      site.publicRoad ||
      (node &&
        (!site.resource ||
          view.players.some((p) => p.id !== view.me && p.city === s.id)))
    )
      return false;
    return site.slots.some(
      (owner, i) => owner === null && !security.includes(`${s.id}:${i}`),
    );
  });
}

/**
 * How much this seat should invest in removal now, 0 to 1: the share of
 * regions with no free slot left for it, doubled so that a third of the map
 * filling up already counts fully, and halved for each removal source it
 * already has (a removal role in hand, a level in a removal company).
 */
export function removalNeed(view: PlayerView) {
  const me = view.players.find((p) => p.id === view.me);
  if (!me || !view.expansion) return 0;
  const regions = [
    ...new Set([...view.board.nodes, ...view.board.roads].map((s) => s.region)),
  ];
  const full = regions.filter((r) => !hasFreeSlot(view, r)).length;
  const crowd = Math.min(1, (2 * full) / Math.max(1, regions.length));
  const roles = [...me.hand, ...(me.selected ? [me.selected] : [])].filter(
    (id) => id in REMOVAL_ROLES,
  ).length;
  const companies = REMOVAL_COMPANIES.filter(
    (c) => (me.enterprise[c] ?? 0) > 0,
  ).length;
  return crowd / 2 ** Math.min(2, roles + companies);
}

function regionAward(position: RegionPosition, region: string) {
  const result = regionStandings(position).find((r) => r.region === region);
  return new Map(result?.winner ? [[result.winner, result.points]] : []);
}

/**
 * Region points that taking the piece in a slot off the map (and, when
 * replacing, putting this seat's own there) moves: what this seat gains,
 * plus what its rivals lose shared out among them, as the rank sees it.
 * Removing one of its own pieces gives the (negative) cost the same way.
 */
export function removalSwing(
  view: PlayerView,
  site: string | undefined,
  slot: number,
  replace: boolean,
) {
  if (!site) return 0;
  const owner = view.sites[site]?.slots[slot];
  const region = [...view.board.nodes, ...view.board.roads].find(
    (s) => s.id === site,
  )?.region;
  const key = `${site}:${slot}`;
  if (!region || (!owner && !view.oripathy?.security.includes(key))) return 0;
  const before = regionAward(view, region);
  const after: RegionPosition = {
    ...view,
    sites: {
      ...view.sites,
      [site]: {
        ...view.sites[site],
        slots: view.sites[site].slots.map((id, i) =>
          i === slot ? (replace && owner !== view.me ? view.me : null) : id,
        ),
      },
    },
    players: view.players.map((p) => ({
      ...p,
      oripathy: p.oripathy
        ? {
            ...p.oripathy,
            gangSlots: p.oripathy.gangSlots.filter((v) => v !== key),
          }
        : p.oripathy,
    })),
    oripathy: view.oripathy
      ? {
          ...view.oripathy,
          security: view.oripathy.security.filter((v) => v !== key),
        }
      : view.oripathy,
  };
  const next = regionAward(after, region);
  const rivals = view.players.filter((p) => p.id !== view.me);
  const mine = (next.get(view.me) ?? 0) - (before.get(view.me) ?? 0);
  const theirs = rivals.reduce(
    (n, p) => n + (before.get(p.id) ?? 0) - (next.get(p.id) ?? 0),
    0,
  );
  return mine + theirs / Math.max(1, rivals.length);
}
