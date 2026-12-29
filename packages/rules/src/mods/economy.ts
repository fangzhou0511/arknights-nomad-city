/** Card-pack goods. No random source or code outside the existing rule interpreter. */
import { RESOURCE_NAMES, RESOURCES } from "../data.ts";
import { fanApiFor } from "../fan/index.ts";
import { goodOf, goodsOf } from "../fan/script.ts";
import type { GameState, Player, Resource, Reward, Step } from "../types.ts";
import type { BlockDef, Run } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import { PackError } from "./formula.ts";

export type Currency = {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  min: number;
  max: number;
  start: number;
  /** Automatic change per round, then one conversion pass. */
  growth?: number;
  /** Percentage of positive production, rounded down. */
  yield?: number;
  /** Units per point of net assets. */
  rate?: number;
  credit?: number;
  interest?: number;
  convert?: { take: number; to: string; give: number };
  /** Additional cost for building one of this module's printed facilities. */
  construction?: Record<string, number>;
};
export type Basket = { name: string; choices: Record<string, number>[] };
export type Economy = { goods: Currency[]; baskets?: Basket[] };

type Table = Pick<GameState, "script" | "economies">;
export const economyGoods = (def: ModuleDef): string[] =>
  Array.isArray(def?.economy?.goods)
    ? def.economy.goods.flatMap((g) =>
        typeof g?.id === "string" ? [g.id] : [],
      )
    : [];
const isRecord = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const integer = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const idOk = (id: unknown) =>
  typeof id === "string" &&
  /^[a-z][a-z0-9-]{0,31}$/.test(id) &&
  id !== "constructor" &&
  !Object.hasOwn(RESOURCE_NAMES, id);
const nameOk = (v: unknown, n: number) =>
  typeof v === "string" &&
  v.trim() === v &&
  !!v &&
  v.length <= n &&
  !/[{}\x00-\x1f]/.test(v);
const only = (obj: Record<string, unknown>, allowed: string[]) =>
  Object.keys(obj).every((k) => allowed.includes(k));
const bound = 9999;
const debtLimit = 999999;
export function checkEconomy(
  def: ModuleDef,
  base: string,
  say: (at: string, text: string) => void,
) {
  const key = base + ".economy";
  const e = def.economy;
  const names = new Set<string>();
  if (e !== undefined) {
    if (
      !isRecord(e) ||
      !only(e, ["goods", "baskets"]) ||
      !Array.isArray(e.goods) ||
      e.goods.length > 8
    ) {
      say(key, "经济设置需要资源列表，每张卡最多定义 8 种资源");
      return;
    }
    const ids = economyGoods(def);
    const links = new Map<string, string>();
    const facilityIds = new Set(
      Array.isArray(def.facilities) ? def.facilities.map((f) => f?.id) : [],
    );
    const labels = new Set<string>();
    for (const [i, g] of e.goods.entries()) {
      const at = key + ".goods." + i;
      if (
        !isRecord(g) ||
        !only(g, [
          "name",
          "id",
          "icon",
          "color",
          "min",
          "max",
          "start",
          "yield",
          "growth",
          "credit",
          "interest",
          "rate",
          "convert",
          "construction",
        ])
      ) {
        say(at, "资源定义不完整或包含未知属性");
        continue;
      }
      if (!idOk(g.id))
        say(
          at + ".id",
          "编号请以小写字母开头，只用小写字母、数字、短横线，不能与基础资源重名",
        );
      if (!nameOk(g.name, 12) || labels.has(g.name))
        say(at + ".name", "资源名需要 1～12 字且不能重复");
      labels.add(g.name);
      if (
        g.color !== undefined &&
        (typeof g.color !== "string" || !/^#[\da-f]{6}$/i.test(g.color))
      )
        say(at + ".color", "请选择颜色");
      if (
        g.icon !== undefined &&
        (!nameOk(g.icon, 8) || Array.from(g.icon).length > 2)
      )
        say(at + ".icon", "图标请填一到两个字符");
      if (
        !integer(g.min, -bound, 0) ||
        !integer(g.max, 1, bound) ||
        !integer(g.start, g.min, g.max)
      )
        say(at, "下限须为 -9999 到 0，上限为 1 到 9999，初值须在范围内");
      if (
        !integer(g.yield ?? 100, 0, 1000) ||
        !integer(g.growth ?? 0, -bound, bound) ||
        !integer(g.rate ?? 0, 0, bound)
      )
        say(at, "产量百分比须为 0～1000，回合增减和换分基数不能超过 9999");
      if (
        !integer(g.credit ?? 0, 0, bound) ||
        !integer(g.interest ?? 0, 0, 100)
      )
        say(at, "借款额度须为 0～9999，利率须为 0～100");
      if (g.convert !== undefined) {
        const c = g.convert;
        if (
          !isRecord(c) ||
          !only(c, ["take", "to", "give"]) ||
          !ids.includes(c.to) ||
          !integer(c.take, 1, bound) ||
          !integer(c.give, 1, bound)
        ) {
          say(at + ".convert", "请选择同卡资源，兑换数量须为 1～9999");
        } else links.set(g.id, c.to);
      }
      if (
        g.construction !== undefined &&
        (!isRecord(g.construction) ||
          Object.entries(g.construction).some(
            ([id, n]) => !facilityIds.has(id) || !integer(n, 1, bound),
          ))
      )
        say(at + ".construction", "只能为本卡的设施增加 1～9999 个建造费用");
    }
    for (const start of links.keys()) {
      const path = new Set<string>();
      let cursor = start;
      while (links.has(cursor)) {
        if (path.has(cursor)) {
          say(key + ".goods", "自动兑换存在循环，请检查「" + cursor + "」");
          break;
        }
        path.add(cursor);
        cursor = links.get(cursor)!;
      }
    }
    if (
      e.baskets !== undefined &&
      (!Array.isArray(e.baskets) || e.baskets.length > 12)
    ) {
      say(key + ".baskets", "最多定义 12 组组合费用");
      return;
    }
    for (const [i, b] of (e.baskets ?? []).entries()) {
      const at = key + ".baskets." + i;
      if (
        !isRecord(b) ||
        !only(b, ["name", "choices"]) ||
        !nameOk(b.name, 24) ||
        names.has(b.name) ||
        !Array.isArray(b.choices) ||
        !b.choices.length ||
        b.choices.length > 6
      ) {
        say(at, "费用名须为 1～24 字且不能重复，每组要有 1～6 种付法");
        continue;
      }
      names.add(b.name);
      for (const [j, c] of b.choices.entries()) {
        if (
          !isRecord(c) ||
          !Object.keys(c).length ||
          Object.entries(c).some(
            ([id, n]) =>
              !(
                ids.includes(id) ||
                (id !== "score" && Object.hasOwn(RESOURCE_NAMES, id))
              ) || !integer(n, 1, bound),
          )
        )
          say(
            at + ".choices." + j,
            "每种付法需填写基础资源或本卡经济资源，数量为 1～9999",
          );
      }
    }
  }
  const visit = (data: unknown, path: string, depth: number) => {
    if (depth > 90 || !data || typeof data !== "object") return;
    if (
      isRecord(data) &&
      data.do === "payBasket" &&
      !names.has(String(data.name))
    )
      say(path + ".name", "请在本卡经济设置中定义对应的组合费用");
    for (const [k, v] of Object.entries(data))
      visit(v, path + "." + k, depth + 1);
  };
  visit(def, base, 0);
}

function currencies(s: Table) {
  return (s.economies ?? []).flatMap((row) => row.economy.goods);
}
export const currency = (s: Table, id: string) =>
  currencies(s).find((g) => g.id === id);
export function economyStart(s: GameState) {
  if (!s.economies?.length) return;
  const seen = new Set<string>();
  for (const g of goodsOf(s)) {
    if (seen.has(g.id))
      throw new PackError("自定资源编号重复「" + g.id + "」，请调整启用的模组");
    seen.add(g.id);
  }
}
const have = (p: Player, id: string) => p.goods?.[id] ?? 0;
const cap = (p: Player, g: Currency) => p.economyCaps?.[g.id] ?? g.max;
const put = (p: Player, id: string, n: number) => ((p.goods ??= {})[id] = n);
const owe = (p: Player, g: Currency) => p.economyDebt?.[g.id] ?? 0;
const multiplier = (g: Currency, n: number) =>
  n > 0 ? Math.floor((n * (g.yield ?? 100)) / 100) : n;
export function produce(p: Player, g: Currency, n: number) {
  const next = have(p, g.id) + multiplier(g, n);
  if (!Number.isFinite(next) || next < g.min) return false;
  put(p, g.id, Math.min(cap(p, g), next));
  return true;
}
export function economyRound(s: GameState): Step[] {
  if (!s.economies?.length) return [];
  const log = fanApiFor(s).log;
  for (const p of s.players) {
    for (const { economy: e } of s.economies) {
      const changes: string[] = [];
      for (const g of e.goods) {
        const prev = have(p, g.id);
        if (g.growth) {
          const next = Math.min(
            cap(p, g),
            Math.max(g.min, prev + multiplier(g, g.growth)),
          );
          if (next !== prev) {
            put(p, g.id, next);
            changes.push(g.name + " " + prev + " → " + next);
          }
        }
        const debt = owe(p, g);
        if (debt && g.interest) {
          const next = Math.min(
            debtLimit,
            debt + Math.ceil((debt * g.interest) / 100),
          );
          (p.economyDebt ??= {})[g.id] = next;
          if (next !== debt)
            changes.push(g.name + " 欠款 " + debt + " → " + next);
        }
      }
      // A newly converted unit cannot be converted again until next round.
      const before = new Map(e.goods.map((g) => [g.id, have(p, g.id)]));
      for (const g of e.goods) {
        const c = g.convert;
        if (!c) continue;
        const to = e.goods.find((v) => v.id === c.to)!;
        const times = Math.min(
          Math.floor((before.get(g.id) ?? 0) / c.take),
          Math.floor((cap(p, to) - have(p, to.id)) / c.give),
        );
        if (times <= 0) continue;
        put(p, g.id, have(p, g.id) - times * c.take);
        put(p, to.id, have(p, to.id) + times * c.give);
        changes.push(
          times * c.take +
            " " +
            g.name +
            " 换 " +
            times * c.give +
            " " +
            to.name,
        );
      }
      if (changes.length) log(s, p.id, "经济结算 · " + changes.join("，"));
    }
  }
  return [];
}

type Charge = { cost: Reward; goods: Record<string, number> };
function split(amounts: Record<string, number>): Charge {
  const out: Charge = { cost: {}, goods: {} };
  for (const [id, n] of Object.entries(amounts)) {
    if (RESOURCES.includes(id as Resource)) out.cost[id as Resource] = n;
    else out.goods[id] = n;
  }
  return out;
}
function payable(s: GameState, p: Player, { cost, goods }: Charge) {
  return (
    RESOURCES.every(
      (id) => p.wallet[id] >= (cost[id] ?? 0) || !(cost[id] ?? 0),
    ) &&
    Object.entries(goods).every(([id, n]) => {
      const g = currency(s, id);
      return !!g && integer(n, 1, bound) && have(p, id) - n >= g.min;
    })
  );
}
function priceText(s: GameState, charge: Charge) {
  return Object.entries({ ...charge.cost, ...charge.goods })
    .map(
      ([id, n]) =>
        n + " " + (RESOURCE_NAMES[id as Resource] ?? goodOf(s, id)?.name ?? id),
    )
    .join("、");
}
/** Called after checking the printed wallet in the same synchronous pay-plain step. */
export function commitEconomy(s: GameState, p: Player, charge: Charge) {
  if (!payable(s, p, charge)) throw new PackError("组合费用不足");
  for (const [id, n] of Object.entries(charge.goods))
    put(p, id, have(p, id) - n);
  return priceText(s, { cost: {}, goods: charge.goods });
}
/** Applies only to the declaring card's own printed facilities. */
export function economyBuild(s: GameState, p: Player, card: string) {
  if (!s.economies?.length) return;
  const goods: Record<string, number> = {};
  for (const row of s.economies) {
    const hash = /^mod-([a-f0-9]{16})-/.exec(row.id)?.[1];
    const prefix = "fan-m" + hash + "-";
    if (!hash || !card.startsWith(prefix)) continue;
    const name = card.slice(prefix.length);
    for (const g of row.economy.goods) {
      const n = g.construction?.[name];
      if (typeof n === "number") goods[g.id] = n;
    }
  }
  if (!Object.keys(goods).length) return;
  const charge = { goods, cost: {} };
  return { charge, open: payable(s, p, charge), text: priceText(s, charge) };
}
function amount(r: Run, v: unknown) {
  const n = r.val(v);
  if (!integer(n, 1, debtLimit))
    throw new PackError("数量需要 1～999999 的整数");
  return n as number;
}
function good(r: Run, id: string) {
  const g = currency(r.ctx.state, id);
  if (!g) throw new PackError("需要启用定义「" + id + "」的经济卡");
  return g;
}
function stop(r: Run, reason: string) {
  r.ctx.api.log(r.ctx.state, r.ctx.id, reason + "，后续效果停止");
  return "stop" as const;
}
const common = {
  good: { type: "good", label: "经济资源", start: "" },
  count: { type: "num", label: "数量", start: 1 },
} as const;
export const economyBlocks: Record<string, BlockDef> = {
  transferGood: {
    label: "转给另一名玩家",
    group: "资源",
    layer: 2,
    say: "转给 [target] [count] [good]",
    fields: {
      ...common,
      target: {
        type: "who",
        label: "收款玩家",
        start: "others",
        hint: "多名玩家时每人获得相同的数量，不能包含自己。",
      },
    },
    run(r, b) {
      const g = good(r, b.good),
        n = amount(r, b.count);
      const { state, api, player, id } = r.ctx;
      const targets = [...new Set(r.whom(b.target))].map((v) =>
        api.player(state, v),
      );
      if (
        !targets.length ||
        targets.some((p) => p.id === id) ||
        have(player, g.id) < n * targets.length ||
        targets.some((p) => have(p, g.id) + n > cap(p, g))
      )
        return stop(r, "转账失败，请检查对象、余额和上限");
      put(player, g.id, have(player, g.id) - n * targets.length);
      for (const p of targets) put(p, g.id, have(p, g.id) + n);
      api.log(
        state,
        id,
        "向" +
          targets.map((p) => p.name).join("、") +
          "各转出 " +
          n +
          " " +
          g.name,
      );
      return "yield";
    },
  },
  convertGood: {
    label: "兑换经济资源",
    group: "资源",
    layer: 2,
    say: "用 [count] [good] 换 [gain] [target]",
    fields: {
      ...common,
      target: { type: "good", label: "换入资源", start: "" },
      gain: { type: "num", label: "换入数量", start: 1 },
    },
    run(r, b) {
      const from = good(r, b.good),
        to = good(r, b.target),
        n = amount(r, b.count),
        gain = amount(r, b.gain);
      const { player: p, state, api, id } = r.ctx;
      if (
        from.id === to.id ||
        have(p, from.id) < n ||
        have(p, to.id) + gain > cap(p, to)
      )
        return stop(r, "无法兑换，请检查资源种类、余额和上限");
      put(p, from.id, have(p, from.id) - n);
      put(p, to.id, have(p, to.id) + gain);
      api.log(
        state,
        id,
        "用 " + n + " " + from.name + " 换 " + gain + " " + to.name,
      );
      return "yield";
    },
  },
  goodLimit: {
    label: "设置资源上限",
    group: "资源",
    layer: 2,
    say: "把 [good] 上限设为 [count]",
    fields: {
      good: common.good,
      count: {
        type: "num",
        label: "新上限",
        start: 99,
        hint: "仅限自己，不能小于已有余额。",
      },
    },
    run(r, b) {
      const g = good(r, b.good),
        n = amount(r, b.count);
      const { player: p, state, api, id } = r.ctx;
      if (n > bound || have(p, g.id) > n)
        return stop(r, "新上限小于余额或超过 9999");
      (p.economyCaps ??= {})[g.id] = n;
      api.log(state, id, g.name + "上限改为 " + n);
      return "yield";
    },
  },
  borrowGood: {
    label: "借入经济资源",
    group: "资源",
    layer: 2,
    say: "借入 [count] [good]",
    fields: common,
    run(r, b) {
      const g = good(r, b.good),
        n = amount(r, b.count);
      const { player: p, state, api, id } = r.ctx;
      if (owe(p, g) + n > (g.credit ?? 0) || have(p, g.id) + n > cap(p, g))
        return stop(r, "超过借款额度或余额上限");
      (p.economyDebt ??= {})[g.id] = owe(p, g) + n;
      put(p, g.id, have(p, g.id) + n);
      api.log(state, id, "借入 " + n + " " + g.name);
      return "yield";
    },
  },
  repayGood: {
    label: "偿还经济资源",
    group: "资源",
    layer: 2,
    say: "偿还 [count] [good]",
    fields: common,
    run(r, b) {
      const g = good(r, b.good),
        n = amount(r, b.count);
      const { player: p, state, api, id } = r.ctx;
      if (owe(p, g) < n || have(p, g.id) < n)
        return stop(r, "还款超过余额或欠款");
      (p.economyDebt ??= {})[g.id] = owe(p, g) - n;
      put(p, g.id, have(p, g.id) - n);
      api.log(state, id, "偿还 " + n + " " + g.name);
      return "yield";
    },
  },
  payBasket: {
    label: "支付组合费用",
    group: "资源",
    layer: 2,
    say: "支付「[name]」中的一种付法",
    fields: {
      name: {
        type: "name",
        label: "组合费用",
        hint: "按实际库存整组支付，不能用角色标记代替。付不起则停止后续效果。",
      },
    },
    run(r, b) {
      const { state, api, id, player } = r.ctx;
      const fee = (r.root as ModuleDef).economy?.baskets?.find(
        (v) => v.name === b.name,
      );
      if (!fee) throw new PackError("组合费用不存在");
      const choices = fee.choices
        .map(split)
        .filter((c) => payable(state, player, c));
      if (!choices.length) return stop(r, "付不起「" + fee.name + "」");
      const pay = (c: Charge) => api.task("economy-payment", id, c);
      if (choices.length === 1) return [pay(choices[0])];
      const options = choices.map((c, i) =>
        api.option(String(i), priceText(state, c), [pay(c)]),
      );
      api.decide(
        state,
        id,
        "选择「" + fee.name + "」的付法",
        options,
        "economy-payment",
      );
      return "wait";
    },
  },
};
