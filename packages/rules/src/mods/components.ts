import type { Field, Block } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import { formula } from "./formula.ts";
import {
  argTypes,
  checkInputs,
  typedValue,
  type ArgType,
  type Input,
  type Say,
} from "./inputs.ts";
import { safeKey, literalValue } from "./variable-data.ts";

export type LogicComponent = {
  summary: string;
  version: number;
  args?: Input[];
  output?: { type: ArgType; value: Field };
};
const plain = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
export function checkComponents(
  def: ModuleDef,
  base: string,
  fields: Set<string>,
  field: (v: unknown, at: string) => void,
  say: Say,
) {
  if (def.components === undefined) return;
  if (!plain(def.components) || Object.keys(def.components).length > 32)
    return say(base + ".components", "每张卡最多 32 个逻辑组件");
  const edges = new Map<string, Set<string>>();
  for (const [name, c] of Object.entries(def.components)) {
    const at = base + ".components." + name;
    if (!safeKey(name) || !Object.hasOwn(def.parts ?? {}, name))
      say(at, "请从本卡段落建立组件，名称不能使用保留字");
    if (
      !plain(c) ||
      Object.keys(c).some(
        (k) => !["summary", "version", "args", "output"].includes(k),
      ) ||
      typeof c.summary !== "string" ||
      !c.summary.trim() ||
      c.summary.length > 80 ||
      !Number.isSafeInteger(c.version) ||
      c.version < 1 ||
      c.version > 9999
    ) {
      say(at, "请填写 1～80 字的摘要和 1～9999 的版本号");
      continue;
    }
    checkInputs(c.args, at + ".args", say);
    if (Array.isArray(c.args))
      for (const arg of c.args) if (safeKey(arg?.name)) fields.add(arg.name);
    const out = c.output;
    if (out !== undefined) {
      if (
        !plain(out) ||
        Object.keys(out).some((k) => !["type", "value"].includes(k)) ||
        typeof out.type !== "string" ||
        !Object.hasOwn(argTypes, out.type) ||
        out.value == null ||
        !String(out.value).trim()
      )
        say(at + ".output", "请填写输出类型和结果式");
      else {
        field(out.value, at + ".output.value");
        try {
          const known =
            typeof out.value === "string"
              ? literalValue(formula(out.value))
              : out.value;
          if (
            known !== undefined &&
            !["site", "entity", "player"].includes(out.type) &&
            !typedValue(out.type, known)
          )
            say(at + ".output.value", "输出常量与声明类型不符");
        } catch {
          /* Already reported by field. */
        }
      }
    }
  }
  // Include ordinary calls in a component cycle, without invalidating legacy-only chains.
  const scan = (v: unknown, out: Set<string>, depth = 0) => {
    if (!v || typeof v !== "object" || depth > 60) return;
    const b = v as Block;
    if (b.do === "invoke" || b.do === "call") out.add(b.name);
    for (const item of Object.values(v)) scan(item, out, depth + 1);
  };
  for (const [name, blocks] of Object.entries(def.parts ?? {})) {
    const out = new Set<string>();
    scan(blocks, out);
    edges.set(name, out);
  }
  for (const name of Object.keys(def.components)) {
    const pending = [name],
      seen = new Set<string>();
    while (pending.length) {
      const part = pending.pop()!;
      if (seen.has(part)) continue;
      seen.add(part);
      const deps = edges.get(part);
      if (deps?.has(name)) {
        say(
          base + ".components." + name,
          "组件存在循环调用，经由「" + part + "」返回自身",
        );
        break;
      }
      if (deps) for (const next of deps) pending.push(next);
    }
  }
}
export function checkArguments(
  args: Input[] = [],
  raw: unknown,
  at: string,
  say: Say,
) {
  if (!Array.isArray(args) || args.some((a) => !a)) return;
  const tree = typeof raw === "string" && raw.trim() ? formula(raw) : undefined;
  if (!tree) {
    if (raw != null && raw !== "") say(at, "参数请传入对象式");
    else if (args.some((a) => a.initial === undefined))
      say(at, "请传入必填参数");
    return;
  }
  if (tree[0] !== "rec") {
    if (literalValue(tree) !== undefined) say(at, "参数请传入对象式");
    return;
  }
  const keys = new Set<string>();
  for (const [key, node] of tree[1]) {
    const a = args.find((v) => v.name === key);
    if (!a || keys.has(key)) say(at, "未知或重复的参数「" + key + "」");
    else {
      const v = literalValue(node);
      if (
        v !== undefined &&
        !["site", "entity", "player"].includes(a.type) &&
        !typedValue(a.type, v)
      )
        say(at, "参数「" + key + "」的值与声明类型不符");
    }
    keys.add(key);
  }
  for (const a of args)
    if (!keys.has(a.name) && a.initial === undefined)
      say(at, "缺少参数「" + a.name + "」");
}
