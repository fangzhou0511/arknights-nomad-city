/**
 * Rules an entrepreneur bends for as long as a side is chosen: rivals may pay
 * money for a resource, ties in a region are won. A pack keeps each as one
 * formula for the whole entrepreneur, such as `side(5) == 'A' || side(7) ==
 * 'B'`; here every part of it is a skill of the side it speaks of.
 */
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { Ast } from "../../../../packages/rules/src/mods/formula.ts";
import type { Half, SideOf } from "./dilemma.ts";
import { at, put } from "./model.ts";
import { print, read } from "./words.ts";

export type Rule = {
  /** The field of the entrepreneur it is kept in. */
  key:
    | "subsidy"
    | "winsTies"
    | "cityInfluence"
    | "blocksCity"
    | "banTactic"
    | "keepOnce"
    | "tracksHarvest";
  name: string;
  /** What it means, for the author. */
  hint: string;
  /** Names its condition may use; without any it needs no condition. */
  names: string[];
  /** How many, where it is a number. */
  amount?: string;
};
export const RULES: Rule[] = [
  {
    key: "subsidy",
    name: "给对手建设补贴",
    hint: "对手每次建设时，可以支付 1 金券，代替 1 个基础资源。",
    names: [],
  },
  {
    key: "winsTies",
    name: "区块平局算我控制",
    hint: "终局结算时，和别人同样最多的区块由你控制，这个区块少算 2 分。",
    names: [],
  },
  {
    key: "cityInfluence",
    name: "移动城市多算影响力",
    hint: "结算区块控制时，自己的移动城市额外算作几个影响力。",
    names: [],
    amount: "多算几个影响力",
  },
  {
    key: "blocksCity",
    name: "对手的城市不能停在某处",
    hint: "满足条件的资源点，对手的移动城市不能停。",
    names: ["place"],
  },
  {
    key: "banTactic",
    name: "有些角色的计谋不能用",
    hint: "满足条件的角色牌，计谋不能用。",
    names: ["role"],
  },
  {
    key: "keepOnce",
    name: "一次性角色可以留下",
    hint: "满足条件的一次性角色牌，用过以后不用移出游戏。",
    names: ["role"],
  },
  {
    key: "tracksHarvest",
    name: "记下采集到的资源",
    hint: "采集到的资源会记下来，别的积木和条件里可以用「本回合采集到的资源」。",
    names: [],
  },
];
export const ruleOf = (type: string) =>
  RULES.find((r) => `rule.${r.key}` === type);

/** One part of the formula. */
export type Term = {
  round?: number;
  /** Left out for both sides of the round. */
  half?: Half;
  /** What else has to hold, or the number. */
  rest: string;
};
const flat = (ast: Ast, op: string): Ast[] =>
  ast[0] === "bin" && ast[1] === op
    ? [...flat(ast[2], op), ...flat(ast[3], op)]
    : [ast];
/** `side(5) == 'A'` or `side(5) != null`. */
function sideIn(ast: Ast): Pick<Term, "round" | "half"> | undefined {
  const m = /^side\((\d)\) (?:== '([AB])'|(!= null))$/.exec(print(ast));
  return m
    ? {
        round: Number(m[1]),
        ...(m[2] ? { half: m[2].toLowerCase() as Half } : {}),
      }
    : undefined;
}
export function termsOf(def: ModuleDef, { key, amount }: Rule): Term[] {
  const value = at(def, `expert.${key}`);
  const ast = read(value);
  if (!ast) return [];
  if (amount)
    return flat(ast, "+").flatMap((v): Term[] => {
      if (v[0] === "if" && v[3][0] === "lit" && !v[3][1]) {
        const side = sideIn(v[1]);
        if (side) return [{ ...side, rest: print(v[2]) }];
      }
      return v[0] === "lit" && !v[1] ? [] : [{ rest: print(v) }];
    });
  return flat(ast, "||").flatMap((v): Term[] => {
    if (v[0] === "lit" && !v[1]) return [];
    const [first, ...more] = flat(v, "&&");
    const side = sideIn(first);
    if (!side) return [{ rest: v[0] === "lit" ? "" : print(v) }];
    const rest = more.reduce<Ast | undefined>(
      (all, x) => (all ? ["bin", "&&", all, x] : x),
      undefined,
    );
    return [{ ...side, rest: rest ? print(rest) : "" }];
  });
}
const asked = ({ round, half }: Term) =>
  round === undefined
    ? ""
    : half
      ? `side(${round}) == '${half.toUpperCase()}'`
      : `side(${round}) != null`;
/** The whole formula again, always in the same way. */
export function putTerms(def: ModuleDef, rule: Rule, terms: Term[]) {
  const one = (t: Term) => {
    const side = asked(t);
    if (rule.amount) return side ? `(${side} ? ${t.rest || 1} : 0)` : t.rest;
    return !t.rest ? side || "true" : side ? `${side} && (${t.rest})` : t.rest;
  };
  const text = terms
    .map((t) => (terms.length > 1 && !rule.amount ? `(${one(t)})` : one(t)))
    .join(rule.amount ? " + " : " || ");
  const ast = read(text);
  const value = !terms.length
    ? undefined
    : ast?.[0] === "lit"
      ? ast[1]
      : ast
        ? print(ast)
        : text;
  return put(def, `expert.${rule.key}`, value) as ModuleDef;
}
export const speaksOf = (t: Term, side: SideOf) =>
  t.round === side.round && (!t.half || t.half === side.half);
/** `rule.winsTies.0`: the part of a formula a page is about. */
export function termAt(def: ModuleDef, tab: string) {
  const m = /^rule\.(\w+)\.(\d+)$/.exec(tab);
  const rule = m && RULES.find((r) => r.key === m[1]);
  if (!rule) return undefined;
  const terms = termsOf(def, rule);
  const index = Number(m[2]);
  return terms[index] && { rule, terms, index, term: terms[index] };
}
/** Changes one part, or takes it away. */
export function putTerm(
  def: ModuleDef,
  tab: string,
  change: Partial<Term> | undefined,
): ModuleDef {
  const found = termAt(def, tab);
  if (!found) return def;
  const { rule, terms, index } = found;
  return putTerms(
    def,
    rule,
    terms.flatMap((t, i) =>
      i !== index ? [t] : change ? [{ ...t, ...change }] : [],
    ),
  );
}
/** Takes a rule from one side; the other keeps what was for both. */
export const dropTerm = (def: ModuleDef, tab: string, side?: SideOf) => {
  const term = termAt(def, tab)?.term;
  return putTerm(
    def,
    tab,
    side && term?.round && !term.half
      ? { half: side.half === "a" ? "b" : "a" }
      : undefined,
  );
};
