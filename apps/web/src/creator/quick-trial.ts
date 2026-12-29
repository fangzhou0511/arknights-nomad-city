/** A bounded scratchpad for an effect list. It never asks the game engine to run a command. */
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import {
  BLOCKS,
  blank,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import {
  GOOD_MAX,
  type ModuleDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import {
  formula,
  type Scope,
} from "../../../../packages/rules/src/mods/formula.ts";
import { valueError } from "../../../../packages/rules/src/mods/variables.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { at, namesAt, goodsIn } from "./model.ts";
import {
  examplePlayers as seats,
  exampleValue,
  type Example,
} from "./logic-preview.ts";

export type SampleInputs = Record<string, number | boolean>;
type Line = { where: string; label: string; detail: string; skip: boolean };
type Reading = {
  label: string;
  before: number | boolean;
  after: number | boolean;
};
export const displayTrialValue = (v: number | boolean) =>
  typeof v === "boolean" ? (v ? "开" : "关") : String(v);
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
export function difference(row: Reading) {
  const { before, after } = row;
  return (
    displayTrialValue(before) +
    " → " +
    displayTrialValue(after) +
    (typeof before === "number" && typeof after === "number"
      ? "（" + signed(after - before) + "）"
      : "")
  );
}
const stop = Symbol("stop"),
  leave = Symbol("break");
export function quickTrial(
  pack: CardPack,
  def: ModuleDef,
  path: string,
  values: SampleInputs,
) {
  const inputs = new Map<string, Example>(),
    changed = new Map<string, Reading>(),
    lines: Line[] = [];
  const now = new Map<string, number | boolean>();
  const scope: Scope = Object.create(null),
    fuel = { left: 4800 };
  let message = "",
    reason = "",
    where = "",
    label = "",
    steps = 0;
  let names: string[] = [];
  function ask<T extends number | boolean>(
    key: string,
    title: string,
    fallback: T,
  ): T {
    if (now.has(key)) return now.get(key) as T;
    const v = Object.hasOwn(values, key) ? values[key] : fallback;
    inputs.set(key, {
      label: title,
      value: typeof v === typeof fallback ? v : fallback,
    });
    if (typeof v !== typeof fallback)
      throw Error(title + " 的输入类型已变化，请恢复默认");
    if (typeof v === "number" && !Number.isSafeInteger(v))
      throw Error(title + " 请填整数");
    if (
      typeof v === "number" &&
      v < 0 &&
      seats.some((p) =>
        RESOURCES.some((r) => r !== "score" && key === p + "." + r),
      )
    )
      throw Error(title + " 不能为负数");
    if (key === "round" && Number(v) < 1) throw Error("当前回合至少为 1");
    return v as T;
  }
  function put(key: string, value: number | boolean) {
    const { label, value: before } = inputs.get(key)!;
    if (typeof value === "number" && !Number.isSafeInteger(value))
      throw Error(label + " 超出试算范围");
    const old = now.get(key) ?? before;
    now.set(key, value);
    changed.set(key, { label, before, after: value });
    return (
      label + " " + displayTrialValue(old) + " → " + displayTrialValue(value)
    );
  }
  const lookup = (id: string) => {
    const matches = goodsIn(pack).filter((g) => g?.id === id);
    if (matches.length !== 1) throw Error("资源「" + id + "」缺失或有多份定义");
    return matches[0];
  };
  function good(id: string, player: string): number {
    if (!seats.includes(player)) throw Error("不认识这个玩家");
    const g = lookup(id),
      n = ask<number>(
        "good." + id + "." + player,
        player + " · " + g.name,
        g.start ?? 0,
      );
    if (n < ("min" in g ? Number(g.min) : 0) || n > (g.max ?? GOOD_MAX))
      throw Error(g.name + " 超出设定范围");
    return n;
  }
  const val = (v: unknown, locals = scope): any =>
    typeof v === "string"
      ? exampleValue(formula(v), def, names, ask, { scope: locals, fuel, good })
      : v;
  const num = (v: unknown, n = 0) => {
    if (blank(v)) return n;
    const r = Math.floor(Number(val(v)));
    if (!Number.isSafeInteger(r)) throw Error("数量不是可试算的整数");
    return r;
  };
  function people(v: unknown): string[] {
    const chosen = blank(v) ? seats[0] : val(v);
    const ids = Array.isArray(chosen) ? chosen : [chosen];
    if (
      ids.some((id) => !seats.includes(id)) ||
      new Set(ids).size !== ids.length
    )
      throw Error("请在完整试玩确认目标玩家");
    return ids;
  }
  function add(detail: string, skip = false) {
    lines.push({ where, label, detail, skip });
  }
  function halt(detail: string): never {
    add(detail, true);
    reason = detail;
    throw stop;
  }
  function run(list: Block[] | undefined, location: string, depth = 0) {
    if (depth > 16 || ++steps > 200) throw Error("循环或嵌套超过局部试算范围");
    if (list === undefined) return;
    if (!Array.isArray(list)) throw Error("这里需要整段积木");
    for (const [i, b] of list.entries()) {
      where = location + "." + i;
      label = Object.hasOwn(BLOCKS, b.do) ? BLOCKS[b.do].label : String(b.do);
      if (++steps > 200) throw Error("步骤过多");
      if (b.off) {
        add("已停用", true);
        continue;
      }
      if (!blank(b.when)) {
        const active = !!val(b.when);
        add(
          "前置「" + String(b.when) + "」" + (active ? "成立" : "不成立，跳过"),
          !active,
        );
        if (!active) continue;
      }
      switch (b.do) {
        case "if": {
          if (blank(b.if)) throw Error("尚未填写条件");
          const yes = !!val(b.if);
          const every = yes ? num(b.every, 1) : 1;
          if (every > 1) {
            const key = "hit." + where,
              title = "累计次数 · " + (i + 1);
            const before = ask<number>(key, title, 0);
            if (before < 0 || before >= every)
              throw Error("累计次数请填 0 至 " + (every - 1));
            const hit = before + 1 >= every;
            add(
              put(key, hit ? 0 : before + 1) +
                " / " +
                every +
                (hit ? "，触发" : "，次数不足"),
              !hit,
            );
            if (!hit) break;
          }
          const side = yes ? "then" : "else";
          add(
            "「" +
              String(b.if) +
              "」" +
              (yes
                ? "成立"
                : b.else?.length
                  ? "不成立，执行否则"
                  : "不成立，跳过"),
            !yes,
          );
          run(b[side], where + "." + side, depth + 1);
          break;
        }
        case "repeat":
        case "each": {
          const items =
            b.do === "each"
              ? val(b.in)
              : Array.from(
                  { length: Math.min(200, Math.max(0, num(b.times))) },
                  (_, j) => j + 1,
                );
          if (!Array.isArray(items)) throw Error("请填写列表");
          const name = String(b.as || "time"),
            bodyPath = where + ".body";
          add("循环 " + items.length + " 次", !items.length);
          try {
            for (const [j, item] of items.entries()) {
              scope[name] = item;
              scope[name + "No"] = j;
              run(b.body, bodyPath, depth + 1);
            }
          } catch (e) {
            if (e !== leave) throw e;
          }
          break;
        }
        case "break":
          add("跳出重复");
          throw leave;
        case "stop":
          halt("效果到此为止");
        case "call": {
          const name = String(b.name),
            old = scope.param;
          if (!Object.hasOwn(def.parts ?? {}, name))
            throw Error("未找到段落「" + name + "」");
          if (!blank(b.argument)) {
            const arg = val(b.argument);
            if (!Number.isSafeInteger(arg)) throw Error("段落参数应为整数");
            scope.param = arg;
          }
          add("执行「" + name + "」");
          run(def.parts![name], "parts." + name, depth + 1);
          if (!blank(b.argument)) {
            if (old === undefined) delete scope.param;
            else scope.param = old;
          }
          break;
        }
        case "set": {
          const v = val(b.to);
          if (typeof v === "function") throw Error("不能保存算法");
          scope[String(b.name)] = v;
          add(
            String(b.name) +
              " = " +
              (v && typeof v === "object" ? "已记录" : String(v).slice(0, 100)),
          );
          break;
        }
        case "gain":
        case "pay": {
          if (b.harvest) throw Error("计为采集会触发其他效果");
          const raw = typeof b.res === "string" ? val(b.res) : b.res;
          if (
            !raw ||
            typeof raw !== "object" ||
            Array.isArray(raw) ||
            Object.keys(raw).some((k) => !Object.hasOwn(RESOURCE_NAMES, k))
          )
            throw Error("需要可识别的资源");
          const gain = b.do === "gain",
            ids = people(b.who);
          const events = gain
            ? ["gained", "anyGained", "rivalGained"]
            : ["paid", "anyPaid", "rivalPaid"];
          for (const card of pack.cards) {
            const rule =
              (gain || !b.plain) &&
              card.reactions?.find((r) => r.event === b.do);
            if (rule)
              throw Error(
                "「" +
                  card.name +
                  "」的结算前规则「" +
                  rule.name +
                  "」可能改动结果",
              );
            if (card.expert?.scoreChange && raw.score)
              throw Error("「" + card.name + "」可能转换得分");
            if (
              events.some((event) =>
                card.expert?.on?.[event]?.some((row) => !row.off),
              )
            )
              throw Error(
                "「" + card.name + "」可能监听本次" + (gain ? "收益" : "支付"),
              );
          }
          const changes: { key: string; after: number }[] = [];
          for (const r of RESOURCES) {
            if (!Object.hasOwn(raw, r)) continue;
            const n = typeof b.res === "string" ? Number(raw[r]) : num(raw[r]);
            if (!Number.isSafeInteger(n) || n < 0)
              throw Error("数量应为非负整数");
            for (const id of ids) {
              const key = id + "." + r,
                title = id + " · " + RESOURCE_NAMES[r],
                seat = seats.indexOf(id);
              const have = ask<number>(
                key,
                title,
                r === "cash" ? 5 - seat * 2 : seat + 1,
              );
              if (!gain && r !== "score" && n > have)
                halt(title + " 不足，还差 " + (n - have) + "，停止后续效果");
              changes.push({ key, after: have + (gain ? n : -n) });
            }
          }
          add(
            changes.map(({ key, after }) => put(key, after)).join("，") ||
              "无变化",
          );
          break;
        }
        case "gainGood":
        case "payGood": {
          const id = String(b.good),
            g = lookup(id),
            n = num(b.count, 1);
          const gain = b.do === "gainGood",
            multiplier = "yield" in g ? Number(g.yield ?? 100) : 100;
          const changes = people(b.who).map((p) => {
            const have = good(id, p);
            if (!gain && have < n)
              halt(
                p +
                  " · " +
                  g.name +
                  " 不足，还差 " +
                  (n - have) +
                  "，停止后续效果",
              );
            const after =
              n <= 0
                ? have
                : gain
                  ? Math.min(
                      g.max ?? GOOD_MAX,
                      have + Math.floor((n * multiplier) / 100),
                    )
                  : have - n;
            if ("min" in g && after < Number(g.min))
              throw Error("需要核对自定义资源下限");
            return { key: "good." + id + "." + p, after };
          });
          add(
            changes.map(({ key, after }) => put(key, after)).join("，") ||
              "无目标",
          );
          break;
        }
        case "variable":
        case "note": {
          const z = def.zones?.[b.name],
            v = z?.variable;
          if (
            !z ||
            !!v !== (b.do === "variable") ||
            v?.shared ||
            (v && v.type !== "int" && v.type !== "bool") ||
            (typeof z.start !== "number" && typeof z.start !== "boolean")
          )
            throw Error("仅支持本卡的整数和开关记录，其他类型请在完整试玩核对");
          const who = v?.scope === "table" ? [seats[0]] : people(b.who);
          const changes = who.map((p) => {
            const key = "note." + b.name + "." + p;
            const old = ask(
              key,
              p + " · " + (z.label || b.name),
              z.start as number | boolean,
            );
            const input =
              v && b.op === "reset" ? z.start : val(b.to, { ...scope, old });
            let after = input;
            if (v && (b.op === "add" || b.op === "sub")) {
              if (typeof old !== "number" || !Number.isSafeInteger(input))
                throw Error("增减变量需要整数");
              after = old + (b.op === "add" ? input : -input);
            }
            if (v) {
              const error = valueError(v, old) || valueError(v, after);
              if (error) throw Error(error);
            }
            if (typeof after !== typeof old)
              throw Error("记录类型变化请在完整试玩核对");
            return { key, after };
          });
          add(
            changes.map(({ key, after }) => put(key, after)).join("，") ||
              "无目标",
          );
          break;
        }
        default:
          throw Error("暂不模拟这类积木");
      }
    }
  }
  try {
    names = namesAt(def, path);
    const blocks = at(def, path);
    if (!Array.isArray(blocks) || !blocks.length) throw Error("请先添加积木");
    run(blocks, path);
  } catch (e) {
    if (e !== stop && e !== leave)
      message =
        (label ? "「" + label + "」" : "") +
        (e instanceof Error ? e.message : "需要完整试玩");
  }
  const rows = [...changed.values()];
  const summary =
    [...rows.map((v) => v.label + " " + difference(v)), reason]
      .filter(Boolean)
      .join("，") || "没有数值变化";
  return { inputs, lines, rows, summary, message };
}
