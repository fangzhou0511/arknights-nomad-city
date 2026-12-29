import { BASIC, RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import {
  evaluate,
  type Ast,
  type Library,
  type Scope,
  type Fuel,
} from "../../../../packages/rules/src/mods/formula.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { GIVEN_WORDS } from "./words.ts";

export type Example = { label: string; value: number | boolean };
export const examplePlayers = ["我", "玩家乙", "玩家丙"];
const players = examplePlayers;
const areas = ["A", "B", "C"];
const roles = ["角色甲", "角色乙", "角色丙"];
const facilities = ["红色设施", "黄色设施", "蓝色设施"];
const sample = (a: unknown) => {
  if (!Array.isArray(a)) throw Error("这里需要一组数据");
  return a;
};
function show(v: unknown): string {
  if (typeof v === "boolean") return v ? "是" : "否";
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string") return v.slice(0, 100);
  if (v === null) return "无";
  if (Array.isArray(v))
    return v.length
      ? v.slice(0, 15).map(show).join("、") + (v.length > 15 ? "…" : "")
      : "空列表";
  throw Error("请在试玩台查看这种结果");
}
/** This is a small set of invented public facts, never the real game or an evaluation of JS. */
export function preview(
  ast: Ast,
  def: ModuleDef,
  names: string[],
  values: Record<string, number | boolean>,
) {
  const inputs = new Map<string, Example>();
  function ask<T extends number | boolean>(
    key: string,
    label: string,
    fallback: T,
  ): T {
    const value = Object.hasOwn(values, key) ? values[key] : fallback;
    inputs.set(key, { label, value });
    return value as T;
  }
  try {
    const value = exampleValue(ast, def, names, ask);
    return { inputs, result: show(value), error: "" };
  } catch (error) {
    return {
      inputs,
      result: "",
      error: error instanceof Error ? error.message : "需要在试玩台确认",
    };
  }
}

/** A sequence of blocks can share the same sample, locals and evaluation budget. */
export function exampleValue(
  ast: Ast,
  def: ModuleDef,
  names: string[],
  ask: <T extends number | boolean>(
    key: string,
    label: string,
    fallback: T,
  ) => T,
  context?: {
    scope: Scope;
    fuel: Fuel;
    good: (id: string, player: string) => number;
  },
) {
  const cannot = (key: string): never => {
    throw Error("示例局没有「" + key + "」的数据，请在试玩台核对");
  };
  const resource = (id: string, k: string, n: number) =>
    ask(
      id + "." + k,
      id + " · " + RESOURCE_NAMES[k as keyof typeof RESOURCE_NAMES],
      k === "cash" ? 5 - n * 2 : n + 1,
    );
  const facts: Record<string, unknown> = {
    players,
    others: players.slice(1),
    me: players[0],
    playerCount: players.length,
    startPlayer: players[0],
    activePlayer: players[0],
    self: roles[0],
    regions: areas,
    market: facilities,
  };
  const env = { fuel: context?.fuel ?? { left: 1500 } };
  const library: Library<typeof env> = {
    value(_, k) {
      if (Object.hasOwn(def.formulas ?? {}, k)) return cannot(k);
      if (Object.hasOwn(facts, k)) return facts[k];
      if (k === "round") return ask("round", "当前回合", 3);
      if (
        k === "param" ||
        (names.includes(k) &&
          [
            "old",
            "die",
            "lap",
            "count",
            "spent",
            "marks",
            "time",
            "level",
            "markers",
            "price",
            "n",
            "xNo",
          ].includes(k))
      )
        return ask(
          k,
          k === "param" ? "段落传入整数" : (GIVEN_WORDS[k] ?? k),
          1,
        );
      return cannot(k);
    },
    get(_, v, k) {
      if (Array.isArray(v) && (k === "count" || k === "length"))
        return v.length;
      const p = players.indexOf(v);
      if (p >= 0) {
        if (Object.hasOwn(RESOURCE_NAMES, k)) return resource(v, k, p);
        switch (k) {
          case "basicTotal":
            return BASIC.reduce((n, r) => n + resource(v, r, p), 0);
          case "stock":
            return ask(v + ".stock", v + " · 剩余标记", 6 - p);
          case "team":
            return (p % 2) + 1;
          case "roleUsed":
            return ask(v + ".used", v + " · 本轮用过角色", p > 0);
          case "hand":
            return roles.slice(p);
          case "field":
            return [roles[1]];
          case "discard":
            return [roles[2]];
          case "facilities": {
            if (!context) return facilities.slice(p);
            const count = ask(
              v + ".facilities",
              v + " · 设施数",
              facilities.length - p,
            );
            if (!Number.isSafeInteger(count) || count < 0 || count > 100)
              throw Error("设施数请填 0 至 100 的整数");
            return Array.from(
              { length: count },
              (_, i) => facilities[(p + i) % facilities.length],
            );
          }
        }
      }
      const area = areas.indexOf(v);
      if (area >= 0) {
        if (k === "regionSites")
          return Array.from({ length: area + 2 }, (_, i) => v + i);
        if (k === "leaders") return players.slice(0, area + 1);
        if (k === "controller") return area === 0 ? players[0] : null;
      }
      const card = roles.indexOf(v);
      if (card >= 0) {
        if (k === "isStarting") return card === 0;
        if (k === "canRetire") return card !== 0;
      }
      const building = facilities.indexOf(v);
      if (building >= 0) {
        if (k === "points") return [1, 3, 6][building];
        if (k === "cashCost") return [3, 5, 8][building];
        if (k === "unique") return building === 2;
        if (k === "hasEntry") return building === 1;
        if (k === "color") return ["red", "yellow", "blue"][building];
      }
      return cannot(k);
    },
    call(_, k, args) {
      const [a, b] = args;
      if (Object.hasOwn(def.formulas ?? {}, k)) return cannot(k);
      switch (k) {
        case "count":
          return sample(a).length;
        case "filter":
          return sample(a).filter((x) => b(x));
        case "map":
          return sample(a).map((x) => b(x));
        case "flat":
          return sample(a).flatMap((x) => sample(b(x)));
        case "any":
          return b ? sample(a).some((x) => b(x)) : sample(a).length > 0;
        case "all":
          return sample(a).every((x) => b(x));
        case "sum":
          return sample(a).reduce((n, x) => n + Number(b ? b(x) : x), 0);
        case "min":
          return Math.min(...args.flat().map(Number));
        case "max":
          return Math.max(...args.flat().map(Number));
        case "held":
        case "canPay": {
          const id = b ?? players[0],
            p = players.indexOf(id);
          if (p < 0) return cannot(k);
          if (k === "held")
            return Object.hasOwn(RESOURCE_NAMES, a)
              ? resource(id, a, p)
              : cannot(k);
          if (!a || typeof a !== "object" || Array.isArray(a)) return cannot(k);
          return Object.entries(a).every(([key, n]) => {
            if (!Object.hasOwn(RESOURCE_NAMES, key) || !Number.isFinite(n))
              return cannot(k);
            return key === "score" || resource(id, key, p) >= Number(n);
          });
        }
        case "some":
          if (!Object.hasOwn(RESOURCE_NAMES, a) || !Number.isFinite(b))
            return cannot(k);
          return { [a]: b };
        case "first":
          return sample(a)[0] ?? null;
        case "tally":
          return sample(a).filter((x) => x === b).length;
        case "unique":
          return [...new Set(sample(a))];
        case "inPlay":
          return a === roles[1];
        case "usedThisRound":
          return ask("role." + a, "这张留场牌本回合用过", false);
        case "influence": {
          if (!b) return ["位置1", "位置2"];
          if (a !== players[0] || !Array.isArray(b)) return cannot(k);
          return b.slice(1);
        }
        case "stacks": {
          const d = def.statuses?.find((x) => x.name === a);
          if (!d || (d.host && d.host !== "player") || args.length > 2)
            return cannot(k);
          return ask(
            "status." + a + "." + (b ?? "我"),
            (b ?? "我") + " · " + a + " 层数",
            1,
          );
        }
        case "deckCount":
        case "deckHeld": {
          const deck = def.decks?.find((d) => d.id === a);
          const card = deck?.cards.find((c) => c.id === b);
          if (!deck || (k === "deckHeld" && !card)) return cannot(k);
          return ask(
            k + "." + a + "." + (b ?? ""),
            (card?.name ?? deck.name) + " · 持有张数",
            1,
          );
        }
        case "goods":
          if (context) return context.good(String(a), b ?? players[0]);
          return ask(
            "good." + a + "." + (b ?? "我"),
            (b ?? "我") + " · 自定资源 " + a,
            2,
          );
        case "level":
          return ask("level." + a, "合作等级 " + a, 1);
        case "note": {
          if (!Object.hasOwn(def.zones ?? {}, a)) return cannot(a);
          const z = def.zones![a],
            label = z.label || a,
            owner =
              z.variable?.scope === "table" ? players[0] : (b ?? players[0]);
          if (z.variable && !["int", "bool"].includes(z.variable.type)) return cannot(label);
          if (context && (!players.includes(owner) || z.variable?.shared))
            return cannot(label);
          if (typeof z.start === "number" || typeof z.start === "boolean")
            return ask(
              "note." + a + "." + owner,
              owner + " · " + label,
              z.start,
            );
          return cannot(label);
        }
        default:
          return cannot(k);
      }
    },
  };
  return evaluate(ast, context?.scope ?? {}, env, library);
}
