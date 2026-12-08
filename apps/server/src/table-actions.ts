import { randomBytes } from "node:crypto";
import { RuleError } from "../../../packages/rules/src/engine.ts";
import { RULES_VERSION } from "../../../packages/rules/src/data.ts";
import { ORIPATHY_RULES_VERSION } from "../../../packages/rules/src/oripathy-data.ts";
import {
  MAX_SAVES,
  type Room,
  type RoomStore,
  type SaveSlot,
  type TableVote,
} from "./store.ts";

/**
 * Saving, ending and loading a game at the table. Saves are snapshots kept
 * with the room, shared by everyone in it. Ending the game or loading a save
 * changes it for everybody, so only the host asks, and the other players
 * online agree first; with nobody else online it happens at once.
 *
 * None of these depend on the board, so they are taken at any revision: a
 * bot moving the game along never turns a save away.
 */
export const TABLE_ACTIONS = [
  "save-game",
  "delete-save",
  "end-game",
  "load-save",
  "table-vote",
];
export const VOTE_MS = 60_000;

type Context = {
  store: RoomStore;
  online: (roomId: string, playerId: string) => boolean;
  now: () => number;
};
type Message = Record<string, unknown>;

const seatName = (room: Room, id: string) =>
  room.seats.find((s) => s.id === id)?.name ?? "企业家";
/** The vote still open, if any; one past its time no longer counts. */
export function activeVote(room: Room, now: number): TableVote | null {
  return room.vote && room.vote.expires > now ? room.vote : null;
}
function othersOnline(room: Room, playerId: string, ctx: Context) {
  return room.seats
    .filter((s) => !s.bot && s.id !== playerId && ctx.online(room.id, s.id))
    .map((s) => s.id);
}
function saveLabel(slot: { round: number }) {
  return `第 ${slot.round} 回合的存档`;
}
function snapshot(room: Room, playerId: string, now: number): SaveSlot {
  const game = room.game!;
  return {
    id: randomBytes(8).toString("hex"),
    round: game.round,
    phase: game.phase,
    createdAt: new Date(now).toISOString(),
    by: seatName(room, playerId),
    bySeat: playerId,
    scores: game.players.map((p) => ({
      name: seatName(room, p.id),
      score: p.wallet.score,
    })),
    game: structuredClone(game),
    // Anything a seat keeps besides its identity, such as a bot's memory.
    seats: Object.fromEntries(
      room.seats.map(
        ({ id, name: _n, tokenHash: _t, ready: _r, bot: _b, ...rest }) => [
          id,
          structuredClone(rest),
        ],
      ),
    ),
  };
}
function end(room: Room, by: string, now: number) {
  room.ended = { at: new Date(now).toISOString(), by };
  room.vote = null;
}
function load(room: Room, slot: SaveSlot) {
  room.game = structuredClone(slot.game);
  room.seats = room.seats.map((seat) => {
    const { id, name, tokenHash, ready, bot } = seat;
    return {
      id,
      name,
      tokenHash,
      ready,
      ...(bot ? { bot } : {}),
      ...(slot.seats[id] ?? {}),
    };
  });
  room.ended = null;
  room.vote = null;
}
function carryOut(room: Room, vote: TableVote, ctx: Context) {
  if (vote.kind === "end") end(room, seatName(room, vote.by), ctx.now());
  else {
    const slot = ctx.store.getSave(room.id, vote.saveId!);
    if (!slot) throw new RuleError("这个存档已被删除");
    load(room, slot);
  }
}
/** Asks the others, or acts at once when nobody else is here to ask. */
function propose(
  room: Room,
  playerId: string,
  vote: Omit<TableVote, "id" | "by" | "voters" | "approved" | "expires">,
  ctx: Context,
) {
  if (activeVote(room, ctx.now()))
    throw new RuleError("还有一项请求在等待其他玩家确认");
  const next: TableVote = {
    ...vote,
    id: randomBytes(8).toString("hex"),
    by: playerId,
    voters: othersOnline(room, playerId, ctx),
    approved: [],
    expires: ctx.now() + VOTE_MS,
  };
  room.vote = null;
  room.voteResult = null;
  if (next.voters.length) room.vote = next;
  else carryOut(room, next, ctx);
}

/**
 * Applies one table action to the room. Returns the database writes that
 * must commit together with the room, if any.
 */
export function tableAction(
  room: Room,
  playerId: string,
  message: Message,
  ctx: Context,
): (() => void) | undefined {
  const seat = room.seats.find((s) => s.id === playerId && !s.bot);
  if (!seat) throw new RuleError("已离开此席位");
  const host = room.hostId === playerId;
  const now = ctx.now();
  if (room.vote && !activeVote(room, now)) room.vote = null;
  switch (message.type) {
    case "save-game": {
      if (!room.game) throw new RuleError("对局尚未开始，没有可保存的进度");
      if (ctx.store.saves(room.id).length >= MAX_SAVES)
        throw new RuleError(
          `存档位已满（${MAX_SAVES} 个），请先删除一个旧存档`,
        );
      const slot = snapshot(room, playerId, now);
      return () => ctx.store.addSave(room.id, slot);
    }
    case "delete-save": {
      const id = String(message.saveId ?? "");
      const slot = ctx.store.saves(room.id).find((s) => s.id === id);
      if (!slot) throw new RuleError("这个存档已不存在");
      if (!host && slot.bySeat !== playerId)
        throw new RuleError("只有房主或保存这个存档的玩家可以删除");
      if (room.vote?.saveId === id)
        throw new RuleError("这个存档正在等待读取确认");
      return () => ctx.store.deleteSave(room.id, id);
    }
    case "end-game": {
      if (!host) throw new RuleError("只有房主可以结束游戏");
      if (!room.game) throw new RuleError("对局尚未开始");
      if (room.ended) throw new RuleError("本局已经结束");
      if (room.game.phase === "finished") throw new RuleError("本局已经结算");
      propose(room, playerId, { kind: "end", label: "结束本局" }, ctx);
      return;
    }
    case "load-save": {
      if (!host) throw new RuleError("只有房主可以读取存档");
      const id = String(message.saveId ?? "");
      const slot = ctx.store.getSave(room.id, id);
      if (!slot) throw new RuleError("这个存档已不存在");
      if (
        ![RULES_VERSION, ORIPATHY_RULES_VERSION].includes(
          slot.game.rulesVersion,
        )
      )
        throw new RuleError("这个存档使用其他规则版本，无法在此读取");
      // An ended game has nothing in play to protect: load it at once.
      if (room.ended || !room.game) {
        load(room, slot);
        return;
      }
      propose(
        room,
        playerId,
        { kind: "load", saveId: id, label: `读取${saveLabel(slot)}` },
        ctx,
      );
      return;
    }
    case "table-vote": {
      const vote = activeVote(room, now);
      if (!vote || vote.id !== message.voteId)
        throw new RuleError("这项请求已经结束");
      if (!vote.voters.includes(playerId))
        throw new RuleError("这项请求不需要你确认");
      if (message.approve !== true) {
        room.vote = null;
        room.voteResult = {
          id: vote.id,
          text: `${seat.name} 没有同意${vote.label}`,
        };
        return;
      }
      if (!vote.approved.includes(playerId)) vote.approved.push(playerId);
      if (vote.voters.every((id) => vote.approved.includes(id)))
        carryOut(room, vote, ctx);
      return;
    }
  }
  throw new RuleError("未知房间操作");
}
