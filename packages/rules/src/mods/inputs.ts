import type { GameState } from "../types.ts";
import { PackError } from "./formula.ts";
import { safeKey } from "./variable-data.ts";

export const argTypes = {
  int: "整数",
  bool: "开关",
  text: "文本",
  player: "玩家",
  site: "位置",
  entity: "实体",
  data: "列表或对象",
};
export type ArgType = keyof typeof argTypes;
export type Input = {
  name: string;
  type: ArgType;
  initial?: string | number | boolean;
};
export type Say = (at: string, why: string) => void;

function validData(v: unknown, depth = 0): boolean {
  if (typeof v === "number") return Number.isSafeInteger(v);
  if (typeof v === "boolean") return true;
  if (typeof v === "string") return v.length <= 160;
  if (depth >= 3 || !v || typeof v !== "object") return false;
  if (Array.isArray(v))
    return v.length <= 32 && v.every((x) => validData(x, depth + 1));
  return (
    Object.getPrototypeOf(v) === Object.prototype &&
    Object.keys(v).length <= 32 &&
    Object.entries(v).every(
      ([key, value]) => safeKey(key) && validData(value, depth + 1),
    )
  );
}
export function typedValue(
  type: ArgType,
  v: unknown,
  s?: GameState,
  module?: string,
) {
  switch (type) {
    case "int":
      return Number.isSafeInteger(v);
    case "text":
      return typeof v === "string" && v.length <= 160;
    case "bool":
      return typeof v === "boolean";
    case "player":
      return typeof v === "string" && !!s?.players.some((p) => p.id === v);
    case "site":
      return typeof v === "string" && !!s && Object.hasOwn(s.sites, v);
    case "entity":
      return (
        typeof v === "string" &&
        !!s?.modEntities?.some(
          (e) => e.id === v && (!module || e.module === module),
        )
      );
    case "data":
      return (
        !!v &&
        typeof v === "object" &&
        validData(v) &&
        JSON.stringify(v).length <= 2000
      );
    default:
      return false;
  }
}
export function checkInputs(inputs: Input[] | undefined, at: string, say: Say) {
  if (inputs === undefined) return;
  if (!Array.isArray(inputs) || inputs.length > 8)
    return say(at, "每次最多传入 8 个参数");
  const seen = new Set<string>();
  for (const [i, arg] of inputs.entries()) {
    if (
      !arg ||
      !safeKey(arg.name) ||
      !/^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/.test(arg.name) ||
      seen.has(arg.name) ||
      typeof arg.type !== "string" ||
      !Object.hasOwn(argTypes, arg.type) ||
      Object.keys(arg).some((k) => !["name", "type", "initial"].includes(k)) ||
      (arg.initial !== undefined &&
        (!["int", "text", "bool"].includes(arg.type) ||
          !typedValue(arg.type, arg.initial)))
    )
      say(
        at + "." + i,
        "参数名用中英文、数字或下划线，不能以数字开头或使用保留字。请核对重名、类型和默认值",
      );
    else seen.add(arg.name);
  }
}
export function bindInputs(
  args: Input[] = [],
  payload: unknown = {},
  s: GameState,
  module?: string,
) {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    Object.keys(payload).some((k) => !args.some((v) => v.name === k))
  )
    throw new PackError("传参请用已声明字段组成的对象");
  const input = payload as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const arg of args) {
    const v = Object.hasOwn(input, arg.name) ? input[arg.name] : arg.initial;
    if (!typedValue(arg.type, v, s, module))
      throw new PackError("参数「" + arg.name + "」需要" + argTypes[arg.type]);
    result[arg.name] = v;
  }
  if (JSON.stringify(result).length > 2000) throw new PackError("参数内容过长");
  return JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
}
