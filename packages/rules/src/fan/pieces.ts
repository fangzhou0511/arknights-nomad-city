/**
 * Special influence: pieces a card puts on the map that are told apart from
 * ordinary influence. The slot still belongs to its player as usual; what the
 * piece is stands beside it in `state.pieces`. A neutral piece fills a slot
 * for nobody. A game whose cards bring none never gets past `pieceKinds`.
 */
import type { GameState, Player, Step } from "../types.ts";
import { context, fanModule } from "./index.ts";
import type { FanApi, FanPiece } from "./types.ts";

/** Enough of a table, or of what a player sees of it, to tell pieces apart. */
type Table = Pick<GameState, "pieces" | "pieceKinds" | "sites">;
export type PieceEvent = "placed" | "moved" | "removed";
const cut = (kind: string) => {
  const i = kind.lastIndexOf("/");
  return [kind.slice(0, i), kind.slice(i + 1)] as const;
};
const siteOf = (slot: string) => slot.slice(0, slot.lastIndexOf(":"));
/** What a kind is, by its name in `state.pieces`: "module/name". */
export function pieceKind(kind: string): FanPiece | undefined {
  const [module, name] = cut(kind);
  return fanModule(module)?.pieces?.[name];
}
export function pieceAt(
  s: Table,
  slot: string,
): { kind: string; by: string; piece: FanPiece } | undefined {
  const own = s.pieces?.[slot];
  const piece = own && pieceKind(own.kind);
  if (!piece) return;
  const owner =
    s.sites[siteOf(slot)]?.slots[+slot.slice(siteOf(slot).length + 1)];
  return piece.neutral || owner === own.by ? { ...own, piece } : undefined;
}
/** A piece that belongs to nobody fills this slot. */
export const neutralAt = (s: Table, slot: string) =>
  !!s.pieces?.[slot] && !!pieceAt(s, slot)?.piece.neutral;
/** What stands for nobody on a site and takes tolls for the bank. */
export const neutralsOn = (s: Table, site: string) =>
  Object.keys(s.pieces ?? {}).flatMap((slot) => {
    const at = siteOf(slot) === site ? pieceAt(s, slot) : undefined;
    return at?.piece.neutral ? [at.piece.label] : [];
  });
/** The slots a player's special pieces are in, of one kind or of all. */
export const piecesOf = (s: Table, id?: string, kind?: string) =>
  Object.keys(s.pieces ?? {}).filter((slot) => {
    const at = pieceAt(s, slot);
    return (
      at && (!kind || at.kind === kind) && (id === undefined || at.by === id)
    );
  });
export const piecesLeft = (s: Table, id: string, kind: string) =>
  Math.max(0, (pieceKind(kind)?.cap ?? 0) - piecesOf(s, id, kind).length);
/** Pieces of a supply of their own, so they use up no player markers. */
export const freePieces = (s: Table, id: string) =>
  piecesOf(s, id).filter((slot) => {
    const { piece } = pieceAt(s, slot)!;
    return !piece.marker && !piece.neutral;
  }).length;
/** Special pieces a player may use for any influence they place. */
export function offeredPieces(s: GameState, p: Player, stock: number) {
  const mine = (s.pieceKinds ?? []).filter((kind) => {
    const piece = pieceKind(kind);
    return !!piece && !piece.neutral && !!piece.offered?.(s, p);
  });
  return {
    kinds: mine.filter(
      (kind) =>
        piecesLeft(s, p.id, kind) > 0 &&
        (!pieceKind(kind)!.marker || stock > 0),
    ),
    /** The kinds that ordinary influence has to give way to. */
    only: mine.filter((kind) => pieceKind(kind)!.only?.(s, p)),
  };
}
/** Whether effects of `actor` have to leave the influence in a slot alone. */
export function pieceSafe(s: GameState, slot: string, actor: string) {
  const at = s.pieces?.[slot] && pieceAt(s, slot);
  return !!at && at.by !== actor && !!at.piece.safe?.(s, seat(s, at.by));
}
/** Whether the influence in a slot stays where it is. */
export function pieceFixed(s: GameState, slot: string) {
  const at = s.pieces?.[slot] && pieceAt(s, slot);
  return !!at && !!at.piece.fixed?.(s, seat(s, at.by));
}
const seat = (s: GameState, id: string) => s.players.find((p) => p.id === id)!;
/** Places a player harvests without tolls because of a piece there. */
export const tollFreeNodes = (s: GameState, id: string): string[] => [
  ...new Set(
    piecesOf(s, id).flatMap((slot) =>
      pieceAt(s, slot)!.piece.free?.(s, seat(s, id)) &&
      s.sites[siteOf(slot)].resource
        ? [siteOf(slot)]
        : [],
    ),
  ),
];
/** What the owner's card does about its piece. */
export function pieceSteps(
  s: GameState,
  at: { kind: string; by: string },
  event: PieceEvent,
  data: { slot: string; from?: string; actor: string | null },
  api: FanApi,
): Step[] {
  const [module] = cut(at.kind);
  return (
    pieceKind(at.kind)?.on?.(
      context(fanModule(module)!, s, at.by, api),
      event,
      {
        ...data,
        place: siteOf(data.slot),
      },
    ) ?? []
  );
}

// A bonus may ask who leads a region, which would ask for the bonus again.
let counting = false;
/** What special pieces add in a region, by player, and to what it is worth. */
export function pieceRegion(s: GameState, sites: ReadonlySet<string>) {
  const out = { players: new Map<string, PieceShare>(), points: 0 };
  if (!s.pieceKinds?.length) return out;
  const seen = new Set<string>();
  for (const slot of piecesOf(s)) {
    if (!sites.has(siteOf(slot))) continue;
    const { kind, by, piece } = pieceAt(s, slot)!;
    if (piece.neutral) continue;
    const share = out.players.get(by) ?? { more: 0, pieces: [], bonuses: [] };
    out.players.set(by, share);
    share.more += piece.weight - 1;
    share.pieces.push({ site: siteOf(slot), label: piece.label });
    const once = `${kind}|${by}`;
    if (counting || seen.has(once)) continue;
    seen.add(once);
    counting = true;
    try {
      const value = piece.regionBonus?.(s, seat(s, by)) ?? 0;
      if (value) share.bonuses.push({ name: `${piece.label}加成`, value });
      out.points += piece.regionPoints?.(s, seat(s, by)) ?? 0;
    } finally {
      counting = false;
    }
  }
  return out;
}
type PieceShare = {
  /** Influence beyond the one each piece counts for anyway. */
  more: number;
  pieces: { site: string; label: string }[];
  bonuses: { name: string; value: number }[];
};
