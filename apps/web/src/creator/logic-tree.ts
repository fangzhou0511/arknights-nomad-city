import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  type Ast,
  formula,
} from "../../../../packages/rules/src/mods/formula.ts";
import { print } from "./words.ts";

export type Group = { name: string; items: { text: string; label: string }[] };
export type Mode = "condition" | "number" | "list" | "who" | "sites";
export const math = {
  "+": "加",
  "-": "减",
  "*": "乘",
  "/": "除（向下取整）",
  "%": "取余",
  min: "较小值",
  max: "较大值",
  percent: "百分比（向下取整）",
  floor: "向下取整",
  ceil: "向上取整",
  round: "四舍五入（半数向上）",
};
export type Operation = keyof typeof math;
export const unary = (op: Operation) => ["floor", "ceil", "round"].includes(op);
export const comparisons: Record<string, string> = {
  ">=": "至少 ≥",
  "<=": "至多 ≤",
  "==": "等于 =",
  "!=": "不等于 ≠",
  ">": "多于 >",
  "<": "少于 <",
};

const player: [string, string][] = [
  ...RESOURCES.map((r): [string, string] => ["v." + r, RESOURCE_NAMES[r]]),
  ["count(v.hand)", "手牌数"],
  ["count(v.facilities)", "设施数"],
  ["v.stock", "剩余标记"],
  ["v.team", "队伍编号"],
  ["v.roleUsed", "本轮用过角色"],
];
const role: [string, string][] = [
  ["v.isStarting", "初始角色"],
  ["v.canRetire", "能退役"],
  ["inPlay(v)", "留场中"],
];
const facility: [string, string][] = [
  ["v.points", "设施分数"],
  ["v.cashCost", "金券造价"],
  ["v.unique", "唯一设施"],
  ["v.hasEntry", "有入场效果"],
  ["v.color", "设施颜色"],
];
const region: [string, string][] = [
  ["count(influence(me, v.regionSites))", "我的影响力数"],
  ["count(v.regionSites)", "位置数"],
  ["count(v.leaders)", "并列领先人数"],
  ["v.controller == me", "由我控制"],
];
export const sources: [string, string, [string, string][]][] = [
  ["players", "所有玩家", player],
  ["others", "所有对手", player],
  ["regions", "区块", region],
  ["me.hand", "我的手牌", role],
  ["me.discard", "我的弃牌", role],
  ["me.field", "留场角色", role],
  ["me.facilities", "我的设施", facility],
  ["market", "供应区设施", facility],
];
export const flags = [
  "v.roleUsed",
  "v.isStarting",
  "v.canRetire",
  "inPlay(v)",
  "v.hasEntry",
  "v.unique",
  "v.controller == me",
];
export const colours: Record<string, string> = {
  "'red'": "红色",
  "'yellow'": "黄色",
  "'blue'": "蓝色",
  "'wild'": "彩色",
};
export type Filter = {
  source: string;
  metric: string;
  op: string;
  target: string;
};
export function firstMetric(
  source: string,
  metric = sources.find(([s]) => s === source)![2][0][0],
): Filter {
  return {
    source,
    metric,
    op: flags.includes(metric) || metric === "v.color" ? "==" : ">=",
    target: flags.includes(metric)
      ? "true"
      : metric === "v.color"
        ? "'red'"
        : "1",
  };
}
export type Term =
  | { kind: "text"; text: string }
  | { kind: "filter"; rule: Filter; result: "list" | "count" | "any" | "sites" }
  | { kind: "math"; op: Operation; a: Term; b: Term };
export type Rule = { not: boolean } & (
  | { kind: "group"; join: "&&" | "||"; items: Rule[] }
  | { kind: "compare"; op: string; a: Term; b: Term }
  | { kind: "test"; value: Term }
);
export function literal(text: string): Term {
  return { kind: "text", text };
}
export function comparison(a = "round"): Rule {
  return {
    kind: "compare",
    not: false,
    a: literal(a),
    op: ">=",
    b: literal("1"),
  };
}
export function group(join: "&&" | "||", items: Rule[] = [comparison()]): Rule {
  return { kind: "group", join, items, not: false };
}

function termText(term: Term): string {
  if (term.kind === "text") return term.text.trim();
  if (term.kind === "filter") {
    const { source, metric, op, target } = term.rule;
    const expr =
      "filter(" +
      source +
      ", v => (" +
      metric +
      ") " +
      op +
      " (" +
      target +
      "))";
    if (term.result === "sites")
      return "flat(" + expr + ", z => z.regionSites)";
    return term.result === "list" ? expr : term.result + "(" + expr + ")";
  }
  const x = "(" + termText(term.a) + ")",
    y = "(" + termText(term.b) + ")";
  switch (term.op) {
    case "floor":
      return x + " / 1";
    case "ceil":
      return "-(-" + x + " / 1)";
    case "round":
      return "(" + x + " + 0.5) / 1";
    case "percent":
      return x + " * " + y + " / 100";
    case "min":
    case "max":
      return term.op + "(" + x + ", " + y + ")";
    default:
      return x + " " + term.op + " " + y;
  }
}
export function write(node: Rule | Term): string {
  if (!("not" in node)) return termText(node);
  const text =
    node.kind === "group"
      ? node.items.map((i) => "(" + write(i) + ")").join(" " + node.join + " ")
      : node.kind === "compare"
        ? "(" +
          termText(node.a) +
          ") " +
          node.op +
          " (" +
          termText(node.b) +
          ")"
        : termText(node.value);
  return node.not ? "!(" + text + ")" : text;
}

// Only raise forms that can be lowered back into equivalent expressions.
function filterOf(ast: Ast): Term | undefined {
  if (ast[0] !== "call") return;
  if (
    ast[1] === "flat" &&
    ast[2].length === 2 &&
    print(ast[2][1]) === "z => z.regionSites"
  ) {
    const inner = filterOf(ast[2][0]);
    if (
      inner?.kind === "filter" &&
      inner.result === "list" &&
      inner.rule.source === "regions"
    )
      return { ...inner, result: "sites" };
  }
  const result =
    ast[1] === "filter"
      ? "list"
      : ast[1] === "any"
        ? "any"
        : ast[1] === "count"
          ? "count"
          : undefined;
  if (!result || (result !== "list" && ast[2].length !== 1)) return;
  const call = result === "list" ? ast : ast[2][0];
  if (call[0] !== "call" || call[1] !== "filter" || call[2].length !== 2)
    return;
  const [from, fn] = call[2];
  const source = print(from);
  const config = sources.find(([s]) => s === source);
  if (!config || fn[0] !== "fn" || fn[1].length !== 1 || fn[1][0] !== "v")
    return;
  const test = fn[2];
  if (test[0] !== "bin" || !Object.hasOwn(comparisons, test[1])) return;
  const metric = print(test[2]),
    op = test[1],
    target = print(test[3]);
  if (!config[2].some(([m]) => m === metric)) return;
  if (
    flags.includes(metric)
      ? !["true", "false"].includes(target)
      : metric === "v.color"
        ? !Object.hasOwn(colours, target)
        : !/^-?\d+(\.\d+)?$/.test(target)
  )
    return;
  if (
    (flags.includes(metric) || metric === "v.color") &&
    !["==", "!="].includes(op)
  )
    return;
  return { kind: "filter", rule: { source, metric, op, target }, result };
}

function readTerm(ast: Ast, known: Set<string>, depth = 0): Term {
  const text = print(ast);
  if (depth >= 8 || known.has(text)) return literal(text);
  const filter = filterOf(ast);
  if (filter?.kind === "filter" && filter.result === "count") return filter;
  const take = (node: Ast) => readTerm(node, known, depth + 1);
  const one = (op: Operation, a: Ast): Term => ({
    kind: "math",
    op,
    a: take(a),
    b: literal("1"),
  });
  if (
    ast[0] === "call" &&
    ["min", "max"].includes(ast[1]) &&
    ast[2].length === 2
  )
    return {
      kind: "math",
      op: ast[1] as Operation,
      a: take(ast[2][0]),
      b: take(ast[2][1]),
    };
  if (
    ast[0] === "un" &&
    ast[1] === "-" &&
    ast[2][0] === "bin" &&
    ast[2][1] === "/" &&
    print(ast[2][3]) === "1" &&
    ast[2][2][0] === "un" &&
    ast[2][2][1] === "-"
  )
    return one("ceil", ast[2][2][2]);
  if (ast[0] === "bin" && Object.hasOwn(math, ast[1])) {
    const [, op, a, b] = ast;
    if (op === "/" && print(b) === "1") {
      if (a[0] === "bin" && a[1] === "+" && print(a[3]) === "0.5")
        return one("round", a[2]);
      return one("floor", a);
    }
    if (op === "/" && print(b) === "100" && a[0] === "bin" && a[1] === "*")
      return { kind: "math", op: "percent", a: take(a[2]), b: take(a[3]) };
    return { kind: "math", op: op as Operation, a: take(a), b: take(b) };
  }
  return literal(text);
}
function readRule(ast: Ast, known: Set<string>, depth = 0): Rule {
  const raw = () => ({
    kind: "test" as const,
    value: literal(print(ast)),
    not: false,
  });
  if (depth >= 8 || known.has(print(ast))) return raw();
  if (ast[0] === "un" && ast[1] === "!") {
    const child = readRule(ast[2], known, depth + 1);
    return child.not ? raw() : { ...child, not: true };
  }
  if (ast[0] === "bin") {
    const [, op, a, b] = ast;
    if (op === "&&" || op === "||") {
      const left = readRule(a, known, depth + 1);
      const first =
        left.kind === "group" && left.join === op && !left.not
          ? left.items
          : [left];
      return group(op, [...first, readRule(b, known, depth + 1)]);
    }
    if (Object.hasOwn(comparisons, op))
      return {
        kind: "compare",
        not: false,
        op,
        a: readTerm(a, known),
        b: readTerm(b, known),
      };
  }
  const filter = filterOf(ast);
  return {
    kind: "test",
    not: false,
    value:
      filter?.kind === "filter" && filter.result === "any"
        ? filter
        : literal(print(ast)),
  };
}

export function openTree(
  text: string,
  mode: Mode,
  known: Set<string>,
): Rule | Term {
  if (!text.trim())
    return mode === "condition"
      ? group("&&")
      : mode === "number"
        ? literal("1")
        : mode === "sites"
          ? { kind: "filter", rule: firstMetric("regions"), result: "sites" }
          : { kind: "filter", rule: firstMetric("players"), result: "list" };
  try {
    const ast = formula(text);
    const tree =
      mode === "condition"
        ? readRule(ast, known)
        : mode === "number"
          ? readTerm(ast, known)
          : (filterOf(ast) ?? literal(text));
    // The standard printer may normalize quotes or decimals. Preserve any expression it cannot round trip.
    if (JSON.stringify(formula(write(tree))) === JSON.stringify(ast))
      return tree;
  } catch {
    /* Let the author repair an incomplete formula in place. */
  }
  return mode === "condition"
    ? { kind: "test", not: false, value: literal(text) }
    : literal(text);
}
