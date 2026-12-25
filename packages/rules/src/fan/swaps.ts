/** Paying for a facility with something else than its price asks for. */
import { BASIC, RESOURCES, RESOURCE_NAMES } from "../data.ts";
import type { Resource, Reward } from "../types.ts";

/** One way of an entrepreneur to pay, as it stands for one build. */
export type PaySwap = {
  /** The entrepreneur's own number for it. */
  index: number;
  owner: string;
  source: string;
  /** What is paid each time. */
  pay: Reward;
  /** What it stands in for; `basic` is any of the three. */
  for: Reward & { basic?: number };
  /** How many times in one build. */
  most: number;
  /** What is paid goes to the owner instead of the bank. */
  toOwner?: boolean;
  /** Those of one skill work together, one after the other. */
  group?: number;
};
export type PayUse = { swap: PaySwap; times: number; saved: Reward };
export type PayWay = {
  cost: Reward;
  /** What was swapped; without it the price is paid as it is. */
  swap?: PaySwap;
  times: number;
  /** What was left out of the price. */
  saved: Reward;
  /** All that was swapped, where one skill does it in several ways. */
  uses?: PayUse[];
};
const MOST_WAYS = 80;
const key = (v: Reward) => RESOURCES.map((r) => v[r] ?? 0).join(":");
const times = (v: Reward, n: number): Reward =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (x ?? 0) * n]));
/** Every split of `count` basic resources that the price has room for. */
function splits(price: Reward, count: number): Reward[] {
  const [a, b, c] = BASIC.map((r) => price[r] ?? 0);
  const out: Reward[] = [];
  for (let x = Math.min(a, count); x >= 0; x--)
    for (let y = Math.min(b, count - x); y >= 0; y--)
      if (count - x - y <= c)
        out.push({ rock: x, ore: y, iron: count - x - y });
  return out;
}
type Swapped = PayWay & PayUse;
/** What one of them can make of a price. */
function waysOf(price: Reward, swap: PaySwap): Swapped[] {
  const out: Swapped[] = [];
  for (let n = 1; n <= swap.most; n++) {
    let { basic = 0, ...fixed } = times(swap.for, n) as PaySwap["for"];
    if (isFree(swap)) {
      // A discount takes off what there is.
      fixed = Object.fromEntries(
        RESOURCES.map((r) => [r, Math.min(fixed[r] ?? 0, price[r] ?? 0)]),
      );
      basic = Math.min(
        basic,
        BASIC.reduce((all, r) => all + (price[r] ?? 0) - (fixed[r] ?? 0), 0),
      );
    }
    if (RESOURCES.some((r) => (fixed[r] ?? 0) > (price[r] ?? 0))) break;
    const left = Object.fromEntries(
      RESOURCES.map((r) => [r, (price[r] ?? 0) - (fixed[r] ?? 0)]),
    ) as Reward;
    for (const split of basic ? splits(left, basic) : [{} as Reward]) {
      const saved: Reward = {};
      const cost: Reward = {};
      for (const r of RESOURCES) {
        const gone = (fixed[r] ?? 0) + (split[r] ?? 0);
        const now = (price[r] ?? 0) - gone + (swap.pay[r] ?? 0) * n;
        if (gone) saved[r] = gone;
        if (now) cost[r] = now;
      }
      if (isFree(swap) && !Object.keys(saved).length) continue;
      out.push({ cost, swap, times: n, saved });
    }
  }
  return out;
}
const all = (v: Reward) => RESOURCES.reduce((n, r) => n + (v[r] ?? 0), 0);
/** Several of one skill: every discount counts, then each swap may be used. */
function together(price: Reward, swaps: readonly PaySwap[]): Swapped[] {
  type Part = { cost: Reward; uses: PayUse[] };
  let ways: Part[] = [{ cost: price, uses: [] }];
  const cuts = swaps.filter(isFree);
  for (const swap of [...cuts, ...swaps.filter((v) => !isFree(v))]) {
    const bills = new Set<string>();
    ways = ways
      .flatMap((way): Part[] => {
        const some = waysOf(way.cost, swap);
        const best = Math.max(0, ...some.map((v) => all(v.saved)));
        const used = some
          .filter((v) => !isFree(swap) || all(v.saved) === best)
          .map(({ cost, times, saved }) => ({
            cost,
            uses: [...way.uses, { swap, times, saved }],
          }));
        return isFree(swap) && used.length ? used : [way, ...used];
      })
      .filter(({ cost, uses }) => {
        // The same bill by the same means is one way.
        const same = `${key(cost)}|${uses.map((v) => v.swap.index)}`;
        return !bills.has(same) && !!bills.add(same);
      })
      .slice(0, MOST_WAYS);
  }
  return ways.flatMap(({ cost, uses }): Swapped[] => {
    const one = uses.find((v) => !isFree(v.swap)) ?? uses[0];
    if (!one) return [];
    if (uses.length < 2) return [{ ...one, cost }];
    const saved: Reward = {};
    for (const v of uses)
      for (const r of RESOURCES)
        if (v.saved[r]) saved[r] = (saved[r] ?? 0) + v.saved[r]!;
    return [{ cost, swap: one.swap, times: one.times, saved, uses }];
  });
}
/** The price itself and what it can become, without the same bill twice. */
export function payWays(price: Reward, swaps: readonly PaySwap[]): PayWay[] {
  const out: PayWay[] = [{ cost: price, times: 0, saved: {} }];
  const seen = new Set<string>();
  const done = new Set<string>();
  for (const swap of swaps) {
    const mates = swaps.filter(
      (v) =>
        v === swap ||
        (v.group !== undefined &&
          v.group === swap.group &&
          v.owner === swap.owner),
    );
    const team = `${swap.owner}:${swap.group}`;
    if (mates.length > 1 && done.has(team)) continue;
    done.add(team);
    for (const way of mates.length > 1
      ? together(price, mates)
      : waysOf(price, swap)) {
      const by = (way.uses ?? [way]).map((v) => v.swap.index);
      const same = `${swap.owner}:${by}:${key(way.cost)}`;
      if (seen.has(same) || out.length >= MOST_WAYS) continue;
      seen.add(same);
      out.push(way);
    }
  }
  // Nobody pays more than the best discount asks for.
  const most = Math.max(
    0,
    ...out.filter((v) => v.swap && isFree(v.swap)).map((v) => all(v.saved)),
  );
  return most
    ? out.filter((v) =>
        v.swap ? !isFree(v.swap) || all(v.saved) === most : false,
      )
    : out;
}
/** It asks for nothing in return: a discount. */
export const isFree = ({ pay }: Pick<PaySwap, "pay">) =>
  !Object.values(pay).some(Boolean);
const said = (v: Reward) =>
  RESOURCES.filter((r) => v[r])
    .map((r) => `${v[r]} ${r === "score" ? "分" : RESOURCE_NAMES[r]}`)
    .join("、");
/** 「1 金券替代 1 异铁：3 源岩、3 源石、2 异铁、1 金券」 */
export function wayText({ cost, uses, ...way }: PayWay): string {
  const bill = [
    ...[...BASIC, "cash" as Resource].map(
      (r) => `${cost[r] ?? 0} ${RESOURCE_NAMES[r]}`,
    ),
    ...(["prime", "score"] as const)
      .filter((r) => cost[r])
      .map((r) => said({ [r]: cost[r] })),
  ].join("、");
  const how = (uses ?? [way]).map(({ swap, times: n, saved }) =>
    !swap
      ? "照常支付"
      : isFree(swap)
        ? `少付 ${said(saved)}`
        : `${said(times(swap.pay, n))}替代 ${said(saved)}`,
  );
  return `${how.join("，")}：${bill}`;
}
/** 「1 金券代替 1 个基础资源」, for a rule in words. */
export const swapText = ({ pay, for: give }: Pick<PaySwap, "pay" | "for">) => {
  const { basic, ...fixed } = give;
  const less = [said(fixed), basic ? `${basic} 个基础资源` : ""]
    .filter(Boolean)
    .join("、");
  return isFree({ pay }) ? `少付 ${less}` : `${said(pay)}代替 ${less}`;
};
