import { regionStandings } from "../../../../packages/rules/src/engine.ts";
import { pieceKind } from "../../../../packages/rules/src/fan/pieces.ts";
import { teamOf, teamsOf } from "../../../../packages/rules/src/fan/script.ts";
import { hasDilemma } from "../../../../packages/rules/src/oripathy-experts.ts";
import type {
  InfluencePlacement,
  PlayerView,
  RegionStanding,
} from "../../../../packages/rules/src/types.ts";

type Marker = { label: string; gang?: boolean; kind?: string };

/** Use only the public stock. A name shared by multiple custom pieces cannot
 * identify a kind, so leave the estimate open until a marker is chosen. */
function markers(game: PlayerView): Marker[] {
  const me = game.players.find((p) => p.id === game.me);
  if (!me) return [];
  if (game.placing) {
    const choices: Marker[] = [];
    for (const { label, left } of game.placing) {
      if (left <= 0) continue;
      const kinds =
        game.pieceKinds?.filter((id) => pieceKind(id)?.label === label) ?? [];
      if (label === "普通影响力" && !kinds.length)
        choices.push({ label: "普通" });
      else if (kinds.length === 1 && label !== "普通影响力")
        choices.push({ label, kind: kinds[0] });
      else return [];
    }
    return choices;
  }
  if (me.oripathy?.entrepreneur !== "paul") return [{ label: "普通" }];
  return [
    ...(!hasDilemma(me, 3) && me.availableMarkers > 0
      ? [{ label: "普通" }]
      : []),
    ...(me.oripathy.gangSlots.length < 4
      ? [{ label: "帮派", gang: true }]
      : []),
  ];
}

// Place only this piece. Never run the turn, draw cards or fire subsequent
// effects. The scoring engine handles ties, extra region points and contracts.
function projected(
  game: PlayerView,
  { target, optionId }: InfluencePlacement,
  marker: Marker,
) {
  const site = game.sites[target],
    slots = [...site.slots];
  const index = Number(optionId.slice(target.length + 1));
  if (!marker.kind || !pieceKind(marker.kind)?.neutral) slots[index] = game.me;
  return regionStandings({
    ...game,
    sites: { ...game.sites, [target]: { ...site, slots } },
    pieces: marker.kind
      ? { ...game.pieces, [optionId]: { kind: marker.kind, by: game.me } }
      : game.pieces,
    players: marker.gang
      ? game.players.map((p) =>
          p.id === game.me && p.oripathy
            ? {
                ...p,
                oripathy: {
                  ...p.oripathy,
                  gangSlots: [...p.oripathy.gangSlots, optionId],
                },
              }
            : p,
        )
      : game.players,
  });
}

function standing(game: PlayerView, r: RegionStanding) {
  // A team that pools influence is represented by one member in the ranking.
  const teams = teamsOf(game)?.regions;
  const side = (id: string) => (teams ? teamOf(game, id) : id);
  const us = side(game.me);
  const totals = new Map<ReturnType<typeof side>, number>();
  for (const p of r.players) {
    const key = side(p.playerId);
    totals.set(key, (totals.get(key) ?? 0) + p.total);
  }
  const own = totals.get(us) ?? 0;
  totals.delete(us);
  const other = Math.max(0, ...totals.values());
  const recipients = (r.winner ? [r.winner] : (r.shared ?? [])).map(side);
  const scores = recipients.includes(us);
  const opponents = recipients.filter((id) => id !== us).length;
  return {
    own,
    gap: own - other,
    status:
      own > other
        ? "领先" + (own - other)
        : own < other
          ? "落后" + (other - own)
          : own
            ? "平手"
            : "无人",
    points: scores ? r.points : 0,
    opponents,
    opponentPoints: opponents ? r.points : 0,
    tie:
      r.leaders.length < 2
        ? ""
        : r.shared?.length
          ? "共享"
          : !r.winner
            ? "无人得分"
            : scores
              ? teams
                ? "我队胜"
                : "我胜"
              : "对手胜",
  };
}

function forecast(game: PlayerView, choice: InfluencePlacement) {
  const current = (game.regionStandings ?? regionStandings(game)).find((r) =>
    r.sites.includes(choice.target),
  );
  const kinds = markers(game);
  if (!current || !kinds.length) return;
  const before = standing(game, current);
  const options = kinds.map((marker) => {
    const next = projected(game, choice, marker).find(
      (r) => r.region === current.region,
    )!;
    const after = standing(game, next);
    const swing =
      before.gap < 0 && after.gap === 0 && after.own > 0
        ? "追平"
        : before.gap <= 0 && after.gap > 0 && before.status !== "无人"
          ? "反超"
          : undefined;
    return { label: marker.label, after, swing };
  });
  const first = options[0];
  const same = options.every(
    (o) =>
      o.after.own === first.after.own &&
      o.after.status === first.after.status &&
      o.after.points === first.after.points &&
      o.after.opponentPoints === first.after.opponentPoints &&
      o.after.tie === first.after.tie,
  );
  return {
    region: current.region,
    team: !!teamsOf(game)?.regions,
    before,
    options: same ? [first] : options,
    swing: options.every((o) => o.swing === first.swing)
      ? first.swing
      : undefined,
  };
}

// Board panning, selection and confirmation share the same immutable view.
// Recompute only on a new view, not on every pointer movement.
const cache = new WeakMap<
  PlayerView,
  Map<string, ReturnType<typeof forecast>>
>();
export function deploymentOutlook(
  game: PlayerView,
  choice: InfluencePlacement,
) {
  let known = cache.get(game);
  if (!known) {
    known = new Map();
    cache.set(game, known);
  }
  if (!known.has(choice.optionId))
    known.set(choice.optionId, forecast(game, choice));
  return known.get(choice.optionId);
}
