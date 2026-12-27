import { regionStandings, resourceScoring } from "./engine.ts";
import { roundsLeft } from "./bot-pace.ts";
import { canRefill } from "./bot-replace-target.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
  RegionStanding,
} from "./types.ts";

type Board = Pick<GameState, "oripathy" | "sites">;
type Seat = Pick<GameState["players"][number], "city" | "id">;
type Pressure = { rival: string; site: string; loss: number; income: number };
const award = (r: RegionStanding, id: string) =>
  r.winner === id || r.shared?.includes(id) ? r.points : 0;

function access(s: Board, p: Seat, site: string, except = -1) {
  return (
    p.city === site ||
    s.sites[site].slots.some((owner, i) => owner === p.id && i !== except) ||
    (s.oripathy?.contracts.includes(p.id) &&
      s.oripathy.security.some((slot) => slot.startsWith(site + ":")))
  );
}

/** Compare public score components with the nearest rival. Wallet points
 * by themselves do not justify attacking an unrelated region. */
export function counterTargets(view: PlayerView) {
  const kind = view.decision?.kind;
  if (
    !kind ||
    view.script ||
    view.pieceKinds?.length ||
    view.parallel ||
    !["actions", "cleanup"].includes(view.phase) ||
    !["place", "o:normal-place", "remove", "replace"].includes(kind) ||
    view.actions.length < 2
  )
    return;
  const remove = kind === "remove" || kind === "replace";
  const areas = view.regionStandings ?? regionStandings(view);
  const harvests =
    (roundsLeft(view) - Number(view.phase === "cleanup")) *
    (view.rules?.harvests ?? 1);
  const profiles = view.players.map((p) => {
    const rates = resourceScoring(p, view.players.length, view.rules);
    const control = areas.reduce((sum, r) => sum + award(r, p.id), 0);
    const score =
      p.wallet.score + control + rates.reduce((sum, r) => sum + r.points, 0);
    const yields = new Map<string, number>();
    let income = 0;
    if (remove && harvests > 0 && p.city)
      for (const { id } of view.board.nodes) {
        const site = view.sites[id];
        if (!site.resource || !site.amount || !access(view, p, id)) continue;
        const per = rates.find((r) => r.resource === site.resource)?.per;
        if (!per) continue;
        const points = site.amount / per;
        yields.set(id, points);
        income += points;
      }
    return { id: p.id, p, score, control, income, yields };
  });
  const mine = profiles.find((p) => p.id === view.me)!;
  const rival = profiles
    .filter((p) => p !== mine)
    .sort(
      (a, b) =>
        b.score - a.score || b.income - a.income || b.control - a.control,
    )[0];
  if (!rival || (rival.control <= mine.control && rival.income <= mine.income))
    return;
  const bySite = new Map(
    areas.flatMap((r) => r.sites.map((site) => [site, r] as const)),
  );
  const cache = new Map<string, number>();
  const targets = new Map<string, Pressure>();
  for (const a of view.actions) {
    const site = a.target;
    if (!site) continue;
    const old = bySite.get(site);
    if (!old) continue;
    const i = Number(a.id.split(":").at(-1));
    if (remove && view.sites[site].slots[i] !== rival.id) continue;
    let loss = 0;
    if (rival.control > mine.control && award(old, rival.id) > 0) {
      // Two targets in the same region may differ in whether the removed
      // marker can actually be replaced, for example under a rival city.
      const add = !remove || (kind === "replace" && canRefill(view, site));
      const key = old.region + ":" + Number(add);
      if (!cache.has(key)) {
        const region = old.region;
        const changes = [];
        if (remove) changes.push({ region, playerId: rival.id, count: -1 });
        if (add) changes.push({ region, playerId: view.me, count: 1 });
        const next = regionStandings(view, changes).find(
          (r) => r.region === region,
        )!;
        cache.set(
          key,
          Math.max(0, award(old, rival.id) - award(next, rival.id)),
        );
      }
      loss = cache.get(key)!;
    }
    // Only the last route to a productive node matters. Future access
    // can be recovered; do not price gross output as guaranteed points.
    const income =
      remove && rival.income > mine.income && !access(view, rival.p, site, i)
        ? Math.min(1, rival.yields.get(site) ?? 0, rival.income - mine.income) *
          (1 - 0.5 ** harvests)
        : 0;
    if (loss || income)
      targets.set(a.id, { site, rival: rival.id, loss, income });
  }
  if (targets.size) return targets;
}

/** Rollout scoring already includes actual control swings. Only count
 * future income if the completed branch still cuts the rival off. */
export function deniedIncome(s: GameState, pressure?: Pressure) {
  if (!pressure?.income || s.phase !== "actions") return 0;
  const p = s.players.find((p) => p.id === pressure.rival)!;
  return access(s, p, pressure.site) ? 0 : pressure.income;
}

export function counterChoices(
  view: PlayerView,
  ranked: { action: LegalAction; score: number; index: number }[],
) {
  const targets = counterTargets(view);
  if (!targets) return;
  for (const row of ranked) {
    const target = targets.get(row.action.id);
    if (!target || row.score <= -50) continue;
    row.score += Math.min(
      DEFAULT_WEIGHTS.res_score,
      target.loss * DEFAULT_WEIGHTS.site_region_gain +
        target.income * DEFAULT_WEIGHTS.res_score,
    );
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
}
