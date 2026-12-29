/** A typed note stays in the module's existing player state. */
import type { GameState, Player } from "../types.ts";
import {
  copyValue,
  dataError,
  schemaError,
  type Advanced,
} from "./variable-data.ts";
import type { ZoneDef } from "./library.ts";

export type Variable = {
  /** Shared only by opt-in cards of one exact pack. */
  shared?: boolean;
  /** Remaining rounds decrease at the start of each round. */
  countdown?: boolean;
  meter?: boolean;
  scope: "player" | "table";
  life: "game" | "round" | "phase";
} & ({ type: "int"; min: number; max: number } | { type: "bool" } | Advanced);

const integer = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v);
type State = Pick<GameState, "round" | "phase" | "stage"> &
  Partial<Pick<GameState, "modEntities" | "board">>;
export function valueError(
  v: Variable,
  value: unknown,
  s?: State,
  module?: string,
) {
  if (v.type !== "bool" && v.type !== "int") {
    const problem = schemaError(v) || dataError(v, value);
    if (problem) return problem;
    if (
      value &&
      s &&
      v.type === "entity" &&
      !s.modEntities?.some((e) => e.module === module && e.id === value)
    )
      return "实体已经离场或不属于本卡";
    if (
      value &&
      s &&
      v.type === "site" &&
      !s.board?.nodes.some((n) => n.id === value) &&
      !s.board?.roads.some((r) => r.id === value)
    )
      return "请选择本局资源点或航道";
    return JSON.stringify(value).length <= 2000
      ? ""
      : "值序列化后不能超过 2000 个字符";
  }
  if (v.type === "bool")
    return typeof value === "boolean" ? "" : "开关只能填 true 或 false";
  if (!integer(value)) return "变量值必须是整数";
  if (value < v.min || value > v.max)
    return "变量超出范围 " + v.min + " 到 " + v.max;
  return "";
}
/** Presentation text can differ, but shared readers need the same rules. */
export function sharedSpec(zone: ZoneDef) {
  const v = zone.variable;
  if (!v?.shared) return undefined;
  return JSON.stringify(
    [
      v.type,
      v.scope,
      v.life,
      zone.start,
      v.type === "int" ? v.min : null,
      v.type === "int" ? v.max : null,
      !!v.countdown,
      !!v.meter,
      zone.see ?? "all",
      v.type === "object"
        ? v.fields
        : v.type === "enum"
          ? v.options
          : v.type === "list" || v.type === "dict"
            ? [v.item, v.limit]
            : v.type === "text"
              ? v.limit
              : v.type === "timer"
                ? v.max
                : null,
    ],
    (_, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((k) => [k, item[k]]),
          )
        : item,
  );
}
export function variableError(z: ZoneDef) {
  const v = z.variable;
  if (!v || typeof v !== "object" || Array.isArray(v)) return "变量定义不完整";
  const schema = schemaError(v);
  if (schema) return schema;
  if ((v.type === "site" || v.type === "entity") && z.start !== "")
    return "局内引用初值请留空，在开局后赋值";
  if (v.type === "int" && (!integer(v.min) || !integer(v.max) || v.min > v.max))
    return "变量的上下限应为整数，下限不能大于上限";
  for (const flag of [v.shared, v.countdown, v.meter])
    if (flag !== undefined && typeof flag !== "boolean")
      return "变量选项需要开关值";
  if (v.shared && z.see === "self") return "跨卡变量必须公开";
  if (
    v.countdown &&
    (v.type !== "int" || v.min !== 0 || v.life !== "game" || z.start !== 0)
  )
    return "倒计时请用整局整数，初值和下限均为零";
  if (v.meter && (v.type !== "int" || v.min >= v.max))
    return "进度条需要不同的整数上下限";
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
/** The first enabled declaration owns the value regardless of play order. */
export function variableHome(
  s: Pick<GameState, "modLinks">,
  module: string,
  id: string,
  v: Variable,
) {
  if (!v.shared) return module;
  const prefix = /^mod-[a-f0-9]{16}-/.exec(module)?.[0];
  return (
    (prefix &&
      s.modLinks?.find((m) => m.id.startsWith(prefix) && m.shared.includes(id))
        ?.id) ||
    module
  );
}
type Time = Pick<GameState, "round" | "phase" | "stage">;
const stamp = (s: Time, v: Variable) =>
  v.life === "round"
    ? String(s.round)
    : JSON.stringify([s.round, s.phase, s.stage?.name]);
export function storedValue(s: Time, v: Variable, value: unknown) {
  if (v.countdown || v.type === "timer") return { round: s.round, value };
  value = copyValue(value);
  return v.life === "game" ? value : { stamp: stamp(s, v), value };
}
export function readVariable(
  s: State | undefined,
  z: ZoneDef,
  kept: unknown,
  module?: string,
) {
  const v = z.variable!;
  const cell = kept as
    { round?: unknown; stamp?: unknown; value?: unknown } | undefined;
  if (v.countdown || v.type === "timer") {
    if (typeof kept === "number" && !valueError(v, kept)) return kept;
    const valid =
      integer(cell?.round) &&
      integer(cell?.value) &&
      !valueError(v, cell?.value);
    const round = valid ? Number(cell?.round) : 1;
    return Math.max(
      0,
      Number(valid ? cell?.value : z.start) -
        Math.max(0, (s?.round ?? round) - round),
    );
  }
  const value =
    v.life === "game"
      ? kept
      : !s || cell?.stamp === stamp(s, v)
        ? cell?.value
        : undefined;
  return copyValue(
    value === undefined || valueError(v, value, s, module) ? z.start : value,
  );
}
