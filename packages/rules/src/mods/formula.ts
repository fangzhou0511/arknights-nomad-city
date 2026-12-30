/**
 * The small formulas a card pack may write, such as `me.cash >= 2` or
 * `filter(others, p => p.city)`. They are read into a tree and worked out
 * here; nothing in a pack is ever run as program code.
 */
import { comparison } from "./trace.ts";
export type Ast =
  | ["lit", unknown]
  | ["id", string]
  | ["list", Ast[]]
  | ["rec", [string, Ast][]]
  | ["get", Ast, string]
  | ["call", string, Ast[]]
  | ["fn", string[], Ast]
  | ["un", string, Ast]
  | ["bin", string, Ast, Ast]
  | ["if", Ast, Ast, Ast];

/** A mistake in a pack, worded for the person who made the card. */
export class PackError extends Error {}

type Token = { type: "num" | "str" | "id" | "op" | "end"; text: string };
const OPS = ["=>", "==", "!=", "<=", ">=", "&&", "||", ..."+-*/%<>!?:.,()[]{}"];
const ID_START = /[A-Za-z_\u4e00-\u9fff]/;
const ID_PART = /[A-Za-z0-9_\u4e00-\u9fff]/;

function tokens(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < text.length && /[0-9.]/.test(text[j])) j++;
      const raw = text.slice(i, j);
      if (!/^\d+(\.\d+)?$/.test(raw)) throw new PackError(`数字写错了：${raw}`);
      out.push({ type: "num", text: raw });
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      const j = text.indexOf(c, i + 1);
      if (j < 0) throw new PackError("引号没有成对");
      out.push({ type: "str", text: text.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i;
      while (j < text.length && ID_PART.test(text[j])) j++;
      out.push({ type: "id", text: text.slice(i, j) });
      i = j;
      continue;
    }
    const op = OPS.find((v) => text.startsWith(v, i));
    if (!op) throw new PackError(`式子里不能用「${c}」`);
    out.push({ type: "op", text: op });
    i += op.length;
  }
  out.push({ type: "end", text: "" });
  return out;
}

const LEVELS: string[][] = [
  ["||"],
  ["&&"],
  ["==", "!="],
  ["<", "<=", ">", ">=", "in"],
  ["+", "-"],
  ["*", "/", "%"],
];

function parse(text: string): Ast {
  const list = tokens(text);
  let at = 0;
  let depth = 0;
  const peek = (n = 0) => list[Math.min(at + n, list.length - 1)];
  const is = (op: string, n = 0) =>
    peek(n).type === "op" && peek(n).text === op;
  const eat = (op: string) => {
    if (!is(op))
      throw new PackError(
        peek().text
          ? `「${peek().text}」前面少了「${op}」`
          : `末尾少了「${op}」`,
      );
    at++;
  };
  const name = () => {
    const t = peek();
    if (t.type !== "id") throw new PackError("这里应该是一个名字");
    at++;
    return t.text;
  };
  const nested = <T>(run: () => T): T => {
    if (++depth > 40) throw new PackError("式子套得太深");
    const value = run();
    depth--;
    return value;
  };
  const items = (close: string) => {
    const out: Ast[] = [];
    while (!is(close)) {
      out.push(expression());
      if (!is(close)) eat(",");
    }
    eat(close);
    return out;
  };
  function lambda(): Ast | null {
    if (peek().type === "id" && is("=>", 1)) {
      const param = name();
      eat("=>");
      return ["fn", [param], expression()];
    }
    if (
      is("(") &&
      peek(1).type === "id" &&
      is(",", 2) &&
      peek(3).type === "id" &&
      is(")", 4) &&
      is("=>", 5)
    ) {
      eat("(");
      const a = name();
      eat(",");
      const b = name();
      eat(")");
      eat("=>");
      return ["fn", [a, b], expression()];
    }
    return null;
  }
  function atom(): Ast {
    const t = peek();
    if (t.type === "num") {
      at++;
      return ["lit", Number(t.text)];
    }
    if (t.type === "str") {
      at++;
      return ["lit", t.text];
    }
    if (t.type === "id") {
      at++;
      if (t.text === "true") return ["lit", true];
      if (t.text === "false") return ["lit", false];
      if (t.text === "null") return ["lit", null];
      if (is("(")) {
        eat("(");
        return ["call", t.text, items(")")];
      }
      return ["id", t.text];
    }
    if (is("(")) {
      eat("(");
      const inner = expression();
      eat(")");
      return inner;
    }
    if (is("[")) {
      eat("[");
      return ["list", items("]")];
    }
    if (is("{")) {
      eat("{");
      const out: [string, Ast][] = [];
      while (!is("}")) {
        const key = name();
        eat(":");
        out.push([key, expression()]);
        if (!is("}")) eat(",");
      }
      eat("}");
      return ["rec", out];
    }
    throw new PackError(t.text ? `看不懂「${t.text}」` : "式子没有写完");
  }
  function postfix(): Ast {
    let value = atom();
    while (is(".")) {
      eat(".");
      value = ["get", value, name()];
    }
    return value;
  }
  function unary(): Ast {
    for (const op of ["!", "-"])
      if (is(op)) {
        eat(op);
        return ["un", op, nested(unary)];
      }
    return postfix();
  }
  function binary(level: number): Ast {
    if (level >= LEVELS.length) return unary();
    let left = binary(level + 1);
    while (true) {
      const t = peek();
      const op =
        t.type === "op" || t.text === "in"
          ? LEVELS[level].find((v) => v === t.text)
          : undefined;
      if (!op) return left;
      at++;
      left = ["bin", op, left, binary(level + 1)];
    }
  }
  function expression(): Ast {
    return nested(() => {
      const fn = lambda();
      if (fn) return fn;
      const test = binary(0);
      if (!is("?")) return test;
      eat("?");
      const yes = expression();
      eat(":");
      return ["if", test, yes, expression()];
    });
  }
  const result = expression();
  if (peek().type !== "end") throw new PackError(`多出了「${peek().text}」`);
  return result;
}

const parsed = new Map<string, Ast>();
/** Reads a formula; the same text is read only once. */
export function formula(text: string): Ast {
  let ast = parsed.get(text);
  if (!ast) {
    if (text.length > 2000) throw new PackError("式子太长");
    ast = parse(text);
    if (parsed.size > 20000) parsed.clear();
    parsed.set(text, ast);
  }
  return ast;
}

/** A text with `{formula}` holes, split into plain and worked-out parts. */
export function template(text: string): (string | Ast)[] {
  const out: (string | Ast)[] = [];
  let from = 0;
  while (from < text.length) {
    const open = text.indexOf("{", from);
    if (open < 0) break;
    if (open > from) out.push(text.slice(from, open));
    let depth = 1;
    let close = open + 1;
    while (close < text.length) {
      if (text[close] === "{") depth++;
      if (text[close] === "}" && --depth === 0) break;
      close++;
    }
    if (depth) throw new PackError("文字里的「{」没有配上「}」");
    out.push(formula(text.slice(open + 1, close)));
    from = close + 1;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** Visits every name, function and property a formula mentions. */
export function walk(ast: Ast, visit: (node: Ast, known: string[]) => void) {
  const go = (node: Ast, known: string[]) => {
    visit(node, known);
    switch (node[0]) {
      case "list":
        node[1].forEach((v) => go(v, known));
        break;
      case "rec":
        node[1].forEach(([, v]) => go(v, known));
        break;
      case "get":
        go(node[1], known);
        break;
      case "call":
        node[2].forEach((v) => go(v, known));
        break;
      case "fn":
        go(node[2], [...known, ...node[1]]);
        break;
      case "un":
        go(node[2], known);
        break;
      case "bin":
        go(node[2], known);
        go(node[3], known);
        break;
      case "if":
        go(node[1], known);
        go(node[2], known);
        go(node[3], known);
    }
  };
  go(ast, []);
}

export type Scope = Record<string, any>;
export type Lambda = (...values: any[]) => any;
export type Library<Env> = {
  value: (env: Env, name: string) => any;
  get: (env: Env, target: any, name: string) => any;
  call: (env: Env, name: string, args: any[]) => any;
};
/** Shared by everything one step works out, so no card can stall the table. */
export type Fuel = { left: number };

export const LIST_LIMIT = 600;
export const TEXT_LIMIT = 2_000;

// Count repeated references each time, just as serialization would. Limit
// traversal before a compact tree of shared references can expand unboundedly.
export function checkedValue<T>(value: T, fuel: Fuel): T {
  let size = 0;
  function visit(item: unknown, depth: number) {
    if (depth > 100 || ++size > 50_000) throw new PackError("嵌套内容太多");
    if (typeof item === "string") {
      if (item.length > TEXT_LIMIT) throw new PackError("文字太长");
      size += item.length;
      if (size > 50_000) throw new PackError("嵌套内容太多");
    } else if (item && typeof item === "object") {
      if (Array.isArray(item)) {
        if (item.length > LIST_LIMIT) throw new PackError("一组里的东西太多");
        for (const child of item) visit(child, depth + 1);
      } else {
        const keys = Object.keys(item);
        if (keys.length > LIST_LIMIT) throw new PackError("记录里的字段太多");
        for (const key of keys) {
          visit(key, depth + 1);
          visit((item as Record<string, unknown>)[key], depth + 1);
        }
      }
    }
  }
  visit(value, 0);
  if ((fuel.left -= size - 1) < 0) throw new PackError("要算的东西太多");
  return value;
}

export function evaluate<Env extends { fuel: Fuel }>(
  ast: Ast,
  scope: Scope,
  env: Env,
  library: Library<Env>,
): any {
  const run = (node: Ast, vars: Scope): any => {
    if (--env.fuel.left < 0) throw new PackError("要算的东西太多");
    return checkedValue(compute(node, vars), env.fuel);
  };
  const compute = (node: Ast, vars: Scope): any => {
    switch (node[0]) {
      case "lit":
        return node[1];
      case "id":
        return Object.hasOwn(vars, node[1])
          ? vars[node[1]]
          : library.value(env, node[1]);
      case "list":
        return node[1].map((v) => run(v, vars));
      case "rec":
        return Object.fromEntries(node[1].map(([k, v]) => [k, run(v, vars)]));
      case "get": {
        const target = run(node[1], vars);
        if (target && typeof target === "object" && !Array.isArray(target))
          return Object.hasOwn(target, node[2]) ? target[node[2]] : null;
        return library.get(env, target, node[2]);
      }
      case "fn": {
        const [, params, body] = node;
        const fn: Lambda = (...values) =>
          run(body, {
            ...vars,
            ...Object.fromEntries(params.map((p, i) => [p, values[i]])),
          });
        return fn;
      }
      case "call":
        return library.call(
          env,
          node[1],
          node[2].map((v) => run(v, vars)),
        );
      case "un": {
        const v = run(node[2], vars);
        return node[1] === "!" ? !v : -Number(v);
      }
      case "if":
        return run(run(node[1], vars) ? node[2] : node[3], vars);
      case "bin": {
        const op = node[1];
        const a = run(node[2], vars);
        if (op === "&&") return a && run(node[3], vars);
        if (op === "||") return a || run(node[3], vars);
        const b = run(node[3], vars);
        if (["==", "!=", "<", "<=", ">", ">=", "in"].includes(op))
          comparison(a, op, b);
        switch (op) {
          case "+":
            if (Array.isArray(a)) {
              if (a.length + (Array.isArray(b) ? b.length : 1) > LIST_LIMIT)
                throw new PackError("一组里的东西太多");
              return a.concat(b);
            }
            return typeof a === "string" || typeof b === "string"
              ? `${a ?? ""}${b ?? ""}`
              : Number(a) + Number(b);
          case "-":
            return Number(a) - Number(b);
          case "*":
            return Number(a) * Number(b);
          case "/":
            return Number(b) ? Math.floor(Number(a) / Number(b)) : 0;
          case "%":
            return Number(b) ? Number(a) % Number(b) : 0;
          case "==":
            return (a ?? null) === (b ?? null);
          case "!=":
            return (a ?? null) !== (b ?? null);
          case "<":
            return Number(a) < Number(b);
          case "<=":
            return Number(a) <= Number(b);
          case ">":
            return Number(a) > Number(b);
          case ">=":
            return Number(a) >= Number(b);
          case "in":
            return Array.isArray(b) && b.includes(a);
        }
      }
    }
    throw new PackError("看不懂的式子");
  };
  return run(ast, scope);
}
