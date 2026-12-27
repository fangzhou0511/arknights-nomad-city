/** A typed note stays in the module's existing player state. */
import type { GameState, Player } from "../types.ts";
import type { ZoneDef } from "./library.ts";

export type Variable = {
  scope: "player" | "table";
  life: "game" | "round" | "phase";
} & ({ type: "int"; min: number; max: number } | { type: "bool" });

const integer = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v);
export function valueError(v: Variable, value: unknown) {
  if (v.type === "bool")
    return typeof value === "boolean" ? "" : "开关只能填 true 或 false";
  if (!integer(value)) return "变量值必须是整数";
  if (value < v.min || value > v.max)
    return "变量超出范围 " + v.min + " 到 " + v.max;
  return "";
}
export function variableError(z: ZoneDef) {
  const v = z.variable;
  if (!v || typeof v !== "object" || Array.isArray(v)) return "变量定义不完整";
  if (v.type !== "int" && v.type !== "bool") return "变量只能是整数或开关";
  if (v.type === "int" && (!integer(v.min) || !integer(v.max) || v.min > v.max))
    return "变量的上下限应为整数，下限不能大于上限";
  if (v.scope !== "player" && v.scope !== "table")
    return "请选择每人一份或全桌共用";
  if (!["game", "round", "phase"].includes(v.life)) return "请选择变量保留多久";
  if (z.see !== undefined && z.see !== "all" && z.see !== "self")
    return "请选择变量可见范围";
  if (z.see === "self" && v.scope === "table") return "全桌共用的变量必须公开";
  if (
    z.markers !== undefined ||
    z.facilities !== undefined ||
    z.round !== undefined
  )
    return "变量请用 life 选择保留多久，不能兼作标记或设施";
  return valueError(v, z.start);
}
export function holder(s: GameState, p: Player, v: Variable) {
  return v.scope === "table" ? s.players[0] : p;
}
type Time = Pick<GameState, "round" | "phase" | "stage">;
const stamp = (s: Time, v: Variable) =>
  v.life === "round"
    ? String(s.round)
    : JSON.stringify([s.round, s.phase, s.stage?.name]);
export function storedValue(s: Time, v: Variable, value: unknown) {
  return v.life === "game" ? value : { stamp: stamp(s, v), value };
}
export function readVariable(s: Time | undefined, z: ZoneDef, kept: unknown) {
  const v = z.variable!;
  if (kept === undefined) return z.start;
  if (v.life === "game") return kept;
  const cell = kept as { stamp: string; value: unknown };
  return !s || cell.stamp === stamp(s, v) ? cell.value : z.start;
}
