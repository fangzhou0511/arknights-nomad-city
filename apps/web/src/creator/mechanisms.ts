/** Recipes materialise into normal blocks. No recipe data goes to the engine. */
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type { Resource } from "../../../../packages/rules/src/types.ts";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import { PROPS } from "../../../../packages/rules/src/mods/library.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { BlockClip } from "./clip.ts";
import { namesAt, slotAt } from "./model.ts";
export const mechanisms = {
  trade: "资源兑换",
  first: "首次奖励",
  every: "每累计 N 次",
  choice: "二选一",
  tiers: "阶梯奖励",
  cut: "被动减费",
  growth: "标记成长",
  rank: "排名计分",
  unlock: "条件解锁",
  risk: "风险与收益",
  refund: "返还造价",
  built: "设施判断",
  limit: "按设施计分",
  place: "放置影响力",
};
export type Mechanism = keyof typeof mechanisms;
export type Preset = {
  id: Mechanism;
  cost: Resource;
  amount: number;
  reward: Resource;
  quantity: number;
  limit: number;
};
export const defaults = (id: Mechanism): Preset => ({
  id,
  cost: "cash",
  amount: id === "risk" ? 4 : 2,
  reward: ["trade", "choice"].includes(id) ? "rock" : "score",
  quantity: 1,
  limit: id === "limit" ? 5 : 0,
});
export function parameters(id: Mechanism) {
  return {
    cost: ["trade", "choice", "unlock", "rank", "tiers"].includes(id),
    amount: [
      "trade",
      "choice",
      "unlock",
      "every",
      "risk",
      "tiers",
      "limit",
    ].includes(id),
    reward: !["rank", "limit", "place", "cut", "refund"].includes(id),
    quantity: !["cut", "refund"].includes(id),
    limit: ["trade", "limit"].includes(id),
  };
}
export function validPreset(v: unknown): v is Preset {
  if (!v || typeof v !== "object") return false;
  const p = v as Preset;
  return (
    typeof p.id === "string" &&
    Object.hasOwn(mechanisms, p.id) &&
    RESOURCES.includes(p.cost) &&
    RESOURCES.includes(p.reward) &&
    [p.amount, p.quantity, p.limit].every(
      (n) => Number.isInteger(n) && n <= 99,
    ) &&
    p.amount > 0 &&
    p.quantity > 0 &&
    p.limit >= 0 &&
    (p.id !== "risk" || p.amount <= 6) &&
    (p.id !== "limit" || p.limit > 0) &&
    (p.id !== "trade" || (p.cost !== p.reward && p.cost !== "score"))
  );
}
export function recommendations(def: ModuleDef, path: string) {
  const slot = slotAt(def, path);
  const given = namesAt(def, path + ".0");
  const building = given.includes("facility");
  const late =
    /终局|结束时|算分|授勋/.test((slot?.label ?? "") + (slot?.group ?? "")) ||
    /\.end$|\.score/.test(path);
  const ids: Mechanism[] = building
    ? ["built", "refund", "place"]
    : late
      ? ["limit", "rank", "tiers"]
      : path.includes(".on.")
        ? ["every", "first", "growth"]
        : def.kind === "role"
          ? ["trade", "choice", "place"]
          : ["trade", "unlock", "choice"];
  return { ids, building, label: slot?.label || "当前技能", given };
}
export function reason(id: Mechanism, building: boolean, cut: boolean) {
  if (id === "cut" && !cut) return "需要在企业家可添加造价规则的技能里使用。";
  if (!building && (id === "refund" || id === "built"))
    return "需要能取得本次设施的时机，例如建设设施后。";
}
export function makeMechanism(def: ModuleDef, path: string, p: Preset) {
  if (!validPreset(p))
    throw Error(
      "数量应为 1 到 99 的整数。骰子最多 6 点，兑换不能支付分数或换同一种资源。",
    );
  const { id, cost, amount, reward, quantity, limit } = p;
  const context = recommendations(def, path);
  const unavailable = reason(id, context.building, false);
  if (unavailable) throw Error(unavailable);
  const out = RESOURCE_NAMES[reward],
    source = RESOURCE_NAMES[cost];
  const take = quantity + " " + out,
    pay = amount + " " + source;
  const gain = (
    resource: Resource = reward,
    n: number | string = quantity,
  ): Block => ({ do: "gain", res: { [resource]: n } });
  const test = (
    condition: string,
    then: Block[],
    otherwise?: Block[],
  ): Block => ({
    do: "if",
    if: condition,
    then,
    ...(otherwise ? { else: otherwise } : {}),
  });
  const clip: BlockClip = {
    kind: "blocks",
    sounds: {},
    blocks: [],
    mechanism: { id, cost, amount, reward, quantity, limit },
  };
  const finish = (words: string, ...blocks: Block[]) => {
    clip.blocks = blocks;
    return { words, clip };
  };
  const note = (title: string) => {
    let name = title;
    for (let n = 2; Object.hasOwn(def.zones ?? {}, name); n++) name = title + n;
    clip.zones = { [name]: { label: name, start: 0 } };
    return {
      ref: "note('" + name + "')",
      inc: { do: "note", name, to: "old + 1" },
    };
  };
  switch (id) {
    case "trade": {
      const exchange: Block[] = [
        { do: "pay", plain: true, res: { [cost]: amount } },
        gain(),
      ];
      let ok = "me." + cost + " >= " + amount;
      if (limit) {
        const { ref, inc } = note("兑换次数");
        ok += " && " + ref + " < " + limit;
        exchange.splice(1, 0, inc);
      }
      return finish(
        "支付 " +
          pay +
          "，获得 " +
          take +
          "。余额不足时跳过。" +
          (limit ? "每人整局最多 " + limit + " 次。" : ""),
        test(ok, exchange),
      );
    }
    case "first": {
      const { ref, inc } = note("首次奖励");
      return finish(
        "每人整局首次执行时获得 " + take + "。",
        test(ref + " == 0", [inc, gain()]),
      );
    }
    case "every":
      return finish(
        "每位玩家累计执行 " + amount + " 次后获得 " + take + "，再从头累计。",
        {
          do: "if",
          if: "true",
          every: amount,
          then: [gain()],
        },
      );
    case "choice":
      return finish("选择获得 " + pay + " 或 " + take + "。", {
        do: "choose",
        title: "选择一项奖励",
        options: [
          { label: "获得 " + pay, then: [gain(cost, amount)] },
          { label: "获得 " + take, then: [gain()] },
        ],
      });
    case "tiers":
      return finish(
        "每有 " + pay + "，获得 " + take + "，不足一档舍去。",
        gain(reward, "(me." + cost + " / " + amount + ") * " + quantity),
      );
    case "growth": {
      const { ref, inc } = note("成长标记");
      return finish(
        "每次增加 1 枚成长标记，再按每枚 " + take + " 领取奖励。",
        inc,
        gain(reward, ref + " * " + quantity),
      );
    }
    case "rank":
      return finish(
        "此时" +
          source +
          "最多的玩家执行时得到 " +
          quantity +
          " 分，并列也算。",
        test("all(others, p => p." + cost + " <= me." + cost + ")", [
          gain("score"),
        ]),
      );
    case "unlock":
      return finish(
        "持有至少 " + pay + " 时，获得 " + take + "，不消耗资源。",
        test("me." + cost + " >= " + amount, [gain()]),
      );
    case "risk": {
      let die = "风险点数";
      const text = JSON.stringify(def);
      for (let n = 2; text.includes(die); n++) die = "风险点数" + n;
      return finish(
        "掷六面骰，至少 " + amount + " 点获得 " + take + "，否则没有奖励。",
        { do: "dice", sides: 6, as: die, log: "掷出 {" + die + "}" },
        test(die + " >= " + amount, [gain()]),
      );
    }
    case "refund":
      return finish(
        "按本次设施" + PROPS.cashCost.label + "获得等量金券，和实际支付无关。",
        gain("cash", "facility.cashCost"),
      );
    case "built":
      return finish(
        "本次设施有金券造价时获得 " + take + "。",
        test("facility.cashCost > 0", [gain()]),
      );
    case "limit":
      return finish(
        "每有 " +
          amount +
          " 个设施得 " +
          quantity +
          " 分，向下取整，上限 " +
          limit +
          " 分。",
        gain(
          "score",
          "min(" +
            limit +
            ", (count(me.facilities) / " +
            amount +
            ") * " +
            quantity +
            ")",
        ),
      );
    case "place":
      return finish("放置 " + quantity + " 个影响力。", {
        do: "place",
        count: quantity,
      });
    case "cut":
      throw Error("请在造价规则中调整减费。");
  }
}
