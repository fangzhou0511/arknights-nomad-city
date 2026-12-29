import { regionStandings } from "../../../../packages/rules/src/engine.ts";
import {
  pieceAt,
  pieceKind,
} from "../../../../packages/rules/src/fan/pieces.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

export const siteOf = (slot: string) => slot.slice(0, slot.lastIndexOf(":"));
const ownerAt = (game: PlayerView, slot: string) =>
  game.sites[siteOf(slot)]?.slots[
    Number(slot.slice(slot.lastIndexOf(":") + 1))
  ];

/** One player's count in one region, before and after what is about to happen. */
export type RegionChange = {
  region: string;
  playerId: string;
  before: number;
  after: number;
  /** The other count a player who still has to pick a marker could reach. */
  or?: number;
};

/**
 * What the region table would read once these slots change hands. It asks the
 * same count the table shows, so cities, contracts and gang bonuses agree.
 */
function standingsAfter(
  game: PlayerView,
  edits: { slot: string; owner: string | null }[],
  moved?: { from: string; to: string },
  /** My piece on this slot will be a gang piece. */
  gang?: string,
  /** My piece on the edited slot will be of this kind of a card pack. */
  special?: string,
): RegionChange[] {
  const sites = { ...game.sites };
  for (const { slot, owner } of edits) {
    const id = siteOf(slot),
      slots = [...sites[id].slots];
    slots[Number(slot.slice(id.length + 1))] = owner;
    sites[id] = { ...sites[id], slots };
  }
  const gone = new Set(edits.map((e) => e.slot));
  const pieces = Object.fromEntries([
    ...Object.entries(game.pieces ?? {}).flatMap(([slot, piece]) =>
      slot === moved?.from
        ? [[moved.to, piece] as const]
        : gone.has(slot)
          ? []
          : [[slot, piece] as const],
    ),
    ...(special
      ? edits.map((e) => [e.slot, { kind: special, by: game.me }] as const)
      : []),
  ]);
  const next = regionStandings({
    ...game,
    sites,
    ...(game.pieces || special ? { pieces } : {}),
    oripathy: game.oripathy && {
      ...game.oripathy,
      security: game.oripathy.security.filter((slot) => !gone.has(slot)),
    },
    players: game.players.map((p) =>
      p.oripathy
        ? {
            ...p,
            oripathy: {
              ...p.oripathy,
              gangSlots: [
                ...p.oripathy.gangSlots.flatMap((slot) =>
                  slot === moved?.from
                    ? [moved.to]
                    : gone.has(slot)
                      ? []
                      : [slot],
                ),
                ...(gang && p.id === game.me ? [gang] : []),
              ],
            },
          }
        : p,
    ),
  });
  const touched = new Set(
    [...game.board.nodes, ...game.board.roads]
      .filter((site) => edits.some((e) => siteOf(e.slot) === site.id))
      .map((site) => site.region),
  );
  const before = game.regionStandings ?? regionStandings(game);
  return next
    .filter((r) => touched.has(r.region))
    .flatMap((r) =>
      r.players.map((p) => ({
        region: r.region,
        playerId: p.playerId,
        before:
          before
            .find((b) => b.region === r.region)
            ?.players.find((b) => b.playerId === p.playerId)?.total ?? 0,
        after: p.total,
      })),
    );
}
/** Only the counts that change, mine first. */
const worthSaying = (game: PlayerView, list: RegionChange[]) =>
  list
    .filter((c) => c.before !== c.after || c.or !== undefined)
    .sort(
      (a, b) => Number(b.playerId === game.me) - Number(a.playerId === game.me),
    );
const changes = (...args: Parameters<typeof standingsAfter>) =>
  worthSaying(args[0], standingsAfter(...args));

/**
 * Why a replaced piece would leave its place empty: the same conditions that
 * close a place to my influence. Empty when my piece can go there.
 */
function refusal(game: PlayerView, slot: string) {
  const id = siteOf(slot),
    site = game.sites[id];
  const at = [...game.board.nodes, ...game.board.roads].find(
    (n) => n.id === id,
  );
  const lock = game.oripathy?.lock;
  if (lock && at?.region === lock.region) return "本地区暂时不能放置";
  const host = game.players.find((p) => p.id !== game.me && p.city === id);
  if (host) return `${host.name}的城市停在这里`;
  if (
    site.publicRoad ||
    (game.board.nodes.includes(at as never) && !site.resource)
  )
    return "这里不能放置";
  const me = game.players.find((p) => p.id === game.me)!,
    returns = ownerAt(game, slot) === game.me;
  if (
    me.oripathy?.entrepreneur !== "paul" &&
    !game.placing &&
    me.availableMarkers + Number(returns) <= 0
  )
    return "你的标记用完了";
  return "";
}

/**
 * My piece goes on this slot, in place of whatever stands there. Paul picks a
 * normal or a gang marker afterwards, and a gang piece may count for more.
 */
export function placedChange(game: PlayerView, slot: string, normal = false) {
  const me = game.players.find((p) => p.id === game.me)!,
    paul = me.oripathy?.entrepreneur === "paul" ? me.oripathy : null;
  const edit = [{ slot, owner: game.me as string | null }];
  if (game.placing && !normal) {
    const all = game.placing.map(({ label }) =>
      standingsAfter(
        game,
        edit,
        undefined,
        undefined,
        game.pieceKinds?.find((kind) => pieceKind(kind)?.label === label),
      ),
    );
    return worthSaying(
      game,
      all[0].map((c, i) => {
        const other = all.find((v) => v[i].after !== c.after)?.[i].after;
        return other === undefined ? c : { ...c, or: other };
      }),
    );
  }
  if (!paul || normal) return changes(game, edit);
  // The piece being replaced goes back to the supply first.
  const gangBack = paul.gangSlots.includes(slot),
    normalBack = !gangBack && ownerAt(game, slot) === game.me;
  const gangs = 4 - paul.gangSlots.length + Number(gangBack);
  const normals = paul.dilemmas.some((d) => d.round === 3)
    ? 0
    : me.availableMarkers + Number(normalBack);
  if (normals <= 0 && gangs <= 0) return changes(game, [{ slot, owner: null }]);
  const plain = standingsAfter(game, edit),
    asGang = standingsAfter(game, edit, undefined, slot);
  if (normals <= 0) return worthSaying(game, asGang);
  if (gangs <= 0) return worthSaying(game, plain);
  return worthSaying(
    game,
    plain.map((c, i) =>
      asGang[i].after === c.after ? c : { ...c, or: asGang[i].after },
    ),
  );
}

export const movedChange = (
  game: PlayerView,
  move: { from: string; to: string; owner: string },
) =>
  changes(
    game,
    [
      { slot: move.from, owner: null },
      { slot: move.to, owner: move.owner },
    ],
    move,
  );

/** One piece, or one empty place, that a tapped site offers. */
export type SlotPick = {
  action: LegalAction;
  /** 「测试玩家」, 「测试玩家 的帮派」, or empty for a free place. */
  piece: string;
  playerId: string | null;
  /** Null when the region count does not depend on it yet. */
  changes: RegionChange[] | null;
  /** Something the player would not expect from the button. */
  warning: string;
};

/** Keep the actual legal slot behind each tappable site. Missing move data
 * leaves the two-step picker available on older views. */
export function tapShift(
  game: PlayerView,
  picks: SlotPick[] | undefined,
  selected: LegalAction | null,
  preview?: { from: string; to: string } | null,
) {
  const moves = game.influenceMoves;
  if (game.decision?.kind !== "shift-from" || !moves?.length) return;
  if (
    !preview &&
    (!picks?.length ||
      picks.some(
        (p) =>
          !moves.some(
            (m) =>
              m.from === p.action.command.optionId && m.destinations.length,
          ),
      ))
  )
    return;
  const from = preview?.from ?? selected?.command.optionId;
  const move = moves.find((m) => m.from === from);
  const sites = new Map<string, string>();
  for (const slot of move?.destinations ?? []) {
    const id = siteOf(slot);
    if (!sites.has(id) || slot === preview?.to) sites.set(id, slot);
  }
  return { move, sites, to: preview?.to };
}

const VERBS = { remove: "移除", replace: "替换", from: "移动", to: "移到" };

/**
 * The map choices that pick a slot on a site: removing, replacing and moving
 * influence. Slots that differ only in their number are one choice, so a
 * player never has to say which of two equal places they mean.
 */
export function slotPicks(game: PlayerView, site: string) {
  const decision = game.decision;
  if (!decision || decision.playerId !== game.me || decision.kind === "place")
    return null;
  const here = game.actions.filter((a) => a.target === site);
  if (
    !here.length ||
    here.some((a) => siteOf(a.command.optionId ?? "") !== site)
  )
    return null;
  const { kind, title } = decision;
  const verb =
    kind === "shift-to"
      ? VERBS.to
      : kind === "shift-from"
        ? VERBS.from
        : kind === "remove" || title.includes("移除")
          ? VERBS.remove
          : kind === "replace" || title.startsWith("替换")
            ? VERBS.replace
            : "";
  const picks: SlotPick[] = [];
  for (const action of here) {
    const slot = action.command.optionId!,
      owner = ownerAt(game, slot) ?? null,
      secured = !!game.oripathy?.security.includes(slot),
      gang = game.players.some((p) => p.oripathy?.gangSlots.includes(slot)),
      special = pieceAt(game, slot)?.piece;
    const name = game.players.find((p) => p.id === owner)?.name;
    const piece = secured
      ? "岩蹄安保"
      : name
        ? `${name}${gang ? " 的帮派" : special ? ` 的${special.label}` : ""}`
        : (special?.label ?? "");
    if (
      picks.some(
        (p) => p.piece === piece && p.playerId === (name ? owner : null),
      )
    )
      continue;
    const source = game.influenceMoves?.[0];
    const refused = verb === VERBS.replace ? refusal(game, slot) : "";
    picks.push({
      action,
      piece,
      playerId: name ? owner : null,
      warning: refused && `${refused}，只拆掉，不会换上你的`,
      changes:
        refused || verb === VERBS.remove || verb === VERBS.from
          ? changes(game, [{ slot, owner: null }])
          : verb === VERBS.replace
            ? placedChange(game, slot)
            : verb === VERBS.to && source
              ? movedChange(game, { ...source, to: slot })
              : !owner && !secured && title === "放置一个普通影响力"
                ? placedChange(game, slot, true)
                : null,
    });
  }
  return { verb, picks };
}
