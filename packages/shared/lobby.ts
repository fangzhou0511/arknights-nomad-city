import { seatsOf } from "../rules/src/scenario.ts";
import type { SeatCount } from "../rules/src/types.ts";

export type PlayerCount = SeatCount | null;
export const SEAT_WORDS = ["二", "三", "四", "五", "六"];
/** Player counts in words: 「2–4」 when nothing is missing between them. */
export const seatWords = (seats: readonly number[]) =>
  seats.length > 1 && seats.at(-1)! - seats[0] === seats.length - 1
    ? `${seats[0]}–${seats.at(-1)}`
    : seats.join("、");
export type GameMode = "base" | "enterprise" | "oripathy" | "expert";
export type LobbyFilters = { mode: GameMode; players: PlayerCount };
export const MODE_NAMES: Record<GameMode, string> = {
  base: "铸基者 · 基础版",
  enterprise: "铸基者 + 企业扩展",
  oripathy: "感染者 · 常规玩法",
  expert: "感染者 · 企业家抉择",
};
export function modeFor(v: {
  expansion?: boolean;
  oripathy?: boolean;
  expert?: boolean;
}): GameMode {
  return v.oripathy
    ? v.expert
      ? "expert"
      : "oripathy"
    : v.expansion
      ? "enterprise"
      : "base";
}
export function modeOptions(mode: GameMode) {
  return {
    expansion: mode !== "base",
    oripathy: mode === "oripathy" || mode === "expert",
    expert: mode === "expert",
  };
}
/** How many may sit down: what the host asked for, or all the map has room for. */
export function capacity(room: {
  targetPlayers?: PlayerCount;
  fanCards?: string[];
}): number {
  return room.targetPlayers ?? Math.max(2, ...seatsOf(room.fanCards));
}
export type PublicRoom = {
  modded?: boolean;
  /** Name of the changed rules this table plays by. */
  scenario?: string;
  id: string;
  hostName: string;
  seated: number;
  ready: number;
  targetPlayers: PlayerCount;
  capacity: number;
  mode: GameMode;
  createdAt: string;
};
export type MatchStatus =
  | {
      state: "waiting";
      filters: LobbyFilters;
      queued: number;
      since: number;
      expiresAt: number;
    }
  | { state: "matched"; roomId: string; playerId: string; name: string }
  | { state: "cancelled" | "expired" };
