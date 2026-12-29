import { RESOURCES } from "../data.ts";
import type { PublicBonus } from "../fan/types.ts";
import type { Choice } from "./blocks.ts";
import type { TableActionDef, ScenarioDef } from "./compile.ts";
import { formula, type Ast } from "./formula.ts";

/** Only defer a repeatable menu when its fallback cannot expire. Reject
 * dynamic amounts, nested choices and guards other than exact payment. */
export function publicGrants(a: TableActionDef) {
  if (
    a.when !== undefined ||
    a.per !== "game" ||
    a.timing !== "quick" ||
    (a.limit ?? 1) < 2 ||
    a.do.length !== 1
  )
    return;
  const [menu] = a.do;
  if (
    menu.do !== "choose" ||
    menu.when !== undefined ||
    menu.who !== undefined ||
    !Array.isArray(menu.options)
  )
    return;
  const grants = [];
  let fallback = false;
  for (const c of menu.options as Choice[]) {
    if (c.options || c.idle || !c.then?.length || c.then.length > 2) return;
    const mate = c.each === "teammates";
    if (mate ? !c.as : c.each !== undefined) return;
    const gain = c.then.at(-1)!;
    if (
      gain.do !== "gain" ||
      gain.who !== (mate ? c.as : undefined) ||
      gain.when !== undefined ||
      !gain.res ||
      !Object.keys(gain.res).length ||
      !Object.entries(gain.res).every(
        ([k, n]) =>
          RESOURCES.some((r) => r === k) &&
          typeof n === "number" &&
          Number.isSafeInteger(n) &&
          n > 0,
      )
    )
      return;
    let cash = 0;
    if (c.then.length === 2) {
      const pay = c.then[0];
      if (
        pay.do !== "pay" ||
        pay.when !== undefined ||
        pay.who !== undefined ||
        !pay.res ||
        Object.keys(pay.res).length !== 1 ||
        typeof c.when !== "string"
      )
        return;
      const gate = threshold(formula(c.when), "me");
      if (gate?.key !== "cash" || gate.n !== pay.res.cash || !gate.n) return;
      cash = gate.n;
    } else if (c.when !== undefined) return;
    if (!mate && !cash && gain.res.score) fallback = true;
    grants.push({ mate, cash, gain: gain.res });
  }
  if (fallback && grants.some((g) => g.mate)) return grants;
}

function literal(node: Ast) {
  if (
    node[0] === "lit" &&
    typeof node[1] === "number" &&
    Number.isSafeInteger(node[1]) &&
    node[1] >= 0 &&
    node[1] <= 999999
  )
    return node[1];
}
const named = (node: Ast, name: string) => node[0] === "id" && node[1] === name;
function conjuncts(node: Ast, accept: (expr: Ast) => boolean): boolean {
  return node[0] === "bin" && node[1] === "&&"
    ? conjuncts(node[2], accept) && conjuncts(node[3], accept)
    : accept(node);
}
function threshold(node: Ast, who: string) {
  if (
    node[0] !== "bin" ||
    node[1] !== ">=" ||
    node[2][0] !== "get" ||
    !named(node[2][1], who)
  )
    return;
  const n = literal(node[3]);
  if (n !== undefined) return { key: node[2][2], n };
}

/** Inspect the same syntax tree the workshop evaluates. No creator code,
 * private inputs, text guesses or partially understood conjunctions. */
export function publicGoal(when: unknown) {
  if (typeof when !== "string") return;
  const goal: { minimumTotal?: number; combinedTotal?: number } = {};
  const ok = conjuncts(formula(when), (expr) => {
    const sum = expr[0] === "bin" && expr[1] === ">=";
    const call = sum ? expr[2] : expr;
    if (
      call[0] !== "call" ||
      call[1] !== (sum ? "sum" : "all") ||
      call[2].length !== 2
    )
      return false;
    const [group, fn] = call[2];
    if (!named(group, "players") || fn[0] !== "fn" || fn[1].length !== 1)
      return false;
    const body = fn[2],
      id = fn[1][0];
    if (sum) {
      const n = literal(expr[3]);
      if (
        body[0] !== "get" ||
        !named(body[1], id) ||
        body[2] !== "total" ||
        n === undefined
      )
        return false;
      goal.combinedTotal = Math.max(goal.combinedTotal ?? 0, n);
    } else {
      const t = threshold(body, id);
      if (t?.key !== "total") return false;
      goal.minimumTotal = Math.max(goal.minimumTotal ?? 0, t.n);
    }
    return true;
  });
  if (ok) return goal;
}

// Accept a disjunction of conjunctions only. Never distribute terms
// into an exponentially larger tree or ignore an unknown alternative.
function paths(node: Ast, out: PublicBonus["needs"][]): boolean {
  if (node[0] === "bin" && node[1] === "||")
    return paths(node[2], out) && paths(node[3], out);
  const needs: PublicBonus["needs"] = {};
  const ok = conjuncts(node, (expr) => {
    const t = threshold(expr, "me");
    if (!t || ![...RESOURCES, "basicTotal"].includes(t.key)) return false;
    const key = t.key as keyof typeof needs;
    needs[key] = Math.max(needs[key] ?? 0, t.n);
    return true;
  });
  if (ok) out.push(needs);
  return ok;
}

export function publicBonuses(e: ScenarioDef) {
  const names = new Set(e.goods?.filter((g) => g.rate).map((g) => g.name));
  const bonuses: PublicBonus[] = [];
  for (const row of e.scores ?? []) {
    if (names.has(row.name) || typeof row.when !== "string") return;
    names.add(row.name);
    const points = literal(
      typeof row.points === "string"
        ? formula(row.points)
        : ["lit", row.points],
    );
    if (points === undefined) return;
    const all: PublicBonus["needs"][] = [];
    if (!paths(formula(row.when), all)) return;
    const [needs, ...alternatives] = all;
    bonuses.push({
      points,
      needs,
      ...(alternatives.length ? { alternatives } : {}),
    });
  }
  return bonuses;
}
