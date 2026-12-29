/** Bounded literal data only. A collection may contain flat records, never another collection. */
import { PackError, type Ast } from "./formula.ts";
import type { Variable } from "./variables.ts";

export type Scalar = "int" | "bool" | "text";
export type Column = { name: string; kind: Scalar };
export type Item = Scalar | { fields: Column[] };
export type Advanced =
  | { type: "text"; limit: number }
  | { type: "enum"; options: string[] }
  | { type: "list" | "dict"; item: Item; limit: number }
  | { type: "object"; fields: Column[] }
  | { type: "entity" | "site" }
  | { type: "timer"; max: number };

export const typeLabels: Record<Variable["type"], string> = {
  int: "整数",
  bool: "开关",
  text: "文本",
  enum: "枚举",
  list: "列表",
  dict: "字典",
  object: "对象",
  entity: "实体引用",
  site: "地图位置",
  timer: "计时器",
};
export const safeKey = (key: unknown): key is string =>
  typeof key === "string" &&
  /^[\p{L}\p{N}_-]{1,24}$/u.test(key) &&
  !Object.hasOwn(Object.prototype, key) &&
  key !== "prototype";
const plain = (value: unknown): value is Record<string, unknown> =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const lengthOK = (n: number, max: number) =>
  Number.isSafeInteger(n) && n > 0 && n <= max;
const scalar = (kind: unknown) =>
  kind === "int" || kind === "bool" || kind === "text";
const fieldsOK = (fields: Column[]) =>
  Array.isArray(fields) &&
  lengthOK(fields.length, 12) &&
  fields.every(
    (f) =>
      plain(f) &&
      Object.keys(f).length === 2 &&
      safeKey(f.name) &&
      scalar(f.kind),
  ) &&
  new Set(fields.map((f) => f.name)).size === fields.length;
const short = (s: unknown, limit: number) =>
  typeof s === "string" &&
  s.length <= limit &&
  !/[\u0000-\u001f\u007f]/.test(s);

export function variableFields(type: string) {
  switch (type) {
    case "int":
      return ["min", "max"];
    case "text":
      return ["limit"];
    case "enum":
      return ["options"];
    case "list":
    case "dict":
      return ["limit", "item"];
    case "object":
      return ["fields"];
    case "timer":
      return ["max"];
    default:
      return [];
  }
}
export function schemaError(v: Variable) {
  switch (v.type) {
    case "int":
    case "bool":
    case "site":
      return "";
    case "entity":
      return v.shared ? "实体引用只属于当前卡，不能跨卡共享" : "";
    case "timer":
      return v.life === "game" && lengthOK(v.max, 999)
        ? ""
        : "计时器保留整局，上限是 1～999 回合";
    case "text":
      return lengthOK(v.limit, 160) ? "" : "文本长度上限为 1～160";
    case "enum":
      return Array.isArray(v.options) &&
        lengthOK(v.options.length, 16) &&
        v.options.every((s) => short(s, 24) && !!s.trim() && s === s.trim()) &&
        new Set(v.options).size === v.options.length
        ? ""
        : "请填 1～16 个不同的选项，每项 1～24 字，首尾不留空格";
    case "list":
    case "dict":
      if (!lengthOK(v.limit, 32)) return "容量请填 1～32";
      if (typeof v.item === "string")
        return scalar(v.item) ? "" : "请选择整数、开关、文本或对象";
      if (
        !plain(v.item) ||
        Object.keys(v.item).length !== 1 ||
        !fieldsOK(v.item.fields)
      )
        return "请选择整数、开关、文本或有效的对象结构";
      return "";
    case "object":
      return fieldsOK(v.fields)
        ? ""
        : "请定义 1～12 个不同字段，字段名用 1～24 位文字、数字、短横线或下划线，不能用保留字";
    default:
      return "未知变量类型";
  }
}
function itemError(item: Item, value: unknown): string {
  if (item === "int") return Number.isSafeInteger(value) ? "" : "需要安全整数";
  if (item === "bool")
    return typeof value === "boolean" ? "" : "需要 true 或 false";
  if (item === "text")
    return short(value, 160) ? "" : "需要 160 字内的单行文本";
  if (!plain(value) || Object.keys(value).length !== item.fields.length)
    return "对象字段必须与定义一致";
  for (const f of item.fields) {
    if (!Object.hasOwn(value, f.name)) return "缺少字段「" + f.name + "」";
    const error = itemError(f.kind, value[f.name]);
    if (error) return "字段「" + f.name + "」" + error;
  }
  return "";
}
export function dataError(v: Advanced, value: unknown): string {
  switch (v.type) {
    case "timer":
      return Number.isSafeInteger(value) &&
        Number(value) >= 0 &&
        Number(value) <= v.max
        ? ""
        : "回合数应为 0～" + v.max + " 的整数";
    case "text":
      return short(value, v.limit) ? "" : "请填 " + v.limit + " 字内的单行文本";
    case "enum":
      return typeof value === "string" && v.options.includes(value)
        ? ""
        : "只能选择已定义的枚举项";
    case "object":
      return itemError(v, value);
    case "entity":
    case "site":
      return short(value, 160) ? "" : "请填实例或地点编号，清空用 ''";
    case "list":
    case "dict": {
      if (v.type === "list" ? !Array.isArray(value) : !plain(value))
        return v.type === "list" ? "需要列表" : "需要字典";
      const entries = Object.entries(value as object);
      if (
        entries.length > v.limit ||
        (Array.isArray(value) && entries.length !== value.length)
      )
        return "项目数不能超过 " + v.limit + "，列表不能有空缺";
      for (const [key, entry] of entries) {
        if (!safeKey(key)) return "键名无效或属于保留字";
        const error = itemError(v.item, entry);
        if (error) return "第「" + key + "」项" + error;
      }
      return "";
    }
  }
}
/** Inspect literals without running any functions or interpreting the author's dynamic expressions. */
export function literalValue(ast: Ast): unknown {
  switch (ast[0]) {
    case "lit":
      return ast[1];
    case "un":
      if (
        ast[1] === "-" &&
        ast[2][0] === "lit" &&
        typeof ast[2][1] === "number"
      )
        return -ast[2][1];
      return undefined;
    case "list": {
      const xs = ast[1].map(literalValue);
      return xs.includes(undefined) ? undefined : xs;
    }
    case "rec": {
      const entries = ast[1].map(
        ([name, child]) => [name, literalValue(child)] as const,
      );
      return entries.some(([, v]) => v === undefined)
        ? undefined
        : Object.fromEntries(entries);
    }
    default:
      return undefined;
  }
}
export function writeError(
  v: Variable,
  op: string,
  input: unknown,
  key: unknown,
) {
  if (op === "add" || op === "sub")
    return Number.isSafeInteger(input) ? "" : "增减变量需要整数";
  if (op === "put" || op === "append") {
    if (v.type === "list" || v.type === "dict") return itemError(v.item, input);
    if (v.type === "object") {
      const field = v.fields.find((f) => f.name === key);
      if (field) return itemError(field.kind, input);
    }
  }
  return "";
}
export function variableOps(v: Variable) {
  const ops = ["set", "reset"];
  switch (v.type) {
    case "int":
    case "timer":
      return [...ops, "add", "sub"];
    case "list":
      return [...ops, "append", "put", "remove"];
    case "dict":
      return [...ops, "put", "remove"];
    case "object":
      return [...ops, "put"];
    default:
      return ops;
  }
}
export function keyError(v: Variable, key: unknown) {
  if (v.type === "list")
    return Number.isSafeInteger(key) &&
      Number(key) >= 0 &&
      Number(key) < v.limit
      ? ""
      : "列表下标从 0 开始，且须小于容量";
  if (!safeKey(key)) return "请填有效键名，文字请加引号";
  if (v.type === "object" && !v.fields.some((f) => f.name === key))
    return "对象没有这个字段";
  return "";
}
export function changeVariable(
  v: Variable,
  op: string,
  old: unknown,
  input: unknown,
  key: unknown,
) {
  if (!variableOps(v).includes(op)) throw new PackError("变量类型不支持此操作");
  if (op === "set" || op === "reset") return input;
  if (op === "add" || op === "sub") {
    if (
      typeof old !== "number" ||
      typeof input !== "number" ||
      !Number.isSafeInteger(input)
    )
      throw new PackError("增减变量需要整数");
    return op === "add" ? old + input : old - input;
  }
  if (op === "append" && Array.isArray(old)) return [...old, input];
  const error = keyError(v, key);
  if (error) throw new PackError(error);
  if (Array.isArray(old)) {
    if (Number(key) >= old.length)
      throw new PackError("列表下标越界，新增项目请用追加");
    const next = [...old];
    if (op === "remove") next.splice(Number(key), 1);
    else next[Number(key)] = input;
    return next;
  }
  if (!plain(old)) throw new PackError("需要字典或对象");
  const next = { ...old };
  if (op === "remove") {
    if (!Object.hasOwn(old, String(key)))
      throw new PackError("找不到要删除的键");
    delete next[String(key)];
  } else next[String(key)] = input;
  return next;
}

/** All values reaching storage have already passed the shape and size checks. */
export function copyValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyValue);
  if (plain(value))
    return Object.fromEntries(
      Object.keys(value).map((key) => [key, copyValue(value[key])]),
    );
  return value;
}
export function variableText(value: unknown) {
  if (typeof value === "boolean") return value ? "是" : "否";
  if (value === "") return "（空）";
  return value && typeof value === "object"
    ? JSON.stringify(value)
    : String(value);
}
