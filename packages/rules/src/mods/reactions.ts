import { RESOURCES, RESOURCE_NAMES } from "../data.ts";
import type { GameState, Reward, Resource, Step } from "../types.ts";
import type { ModuleDef } from "./compile.ts";
import { consumeStack, statusStacks } from "./status.ts";
import { tag, track } from "./trace.ts";

export const operations = {
  gain: {
    add: "增减数量",
    percent: "按百分比换算",
    cancel: "取消该项",
    swap: "换成其他资源",
    redirect: "转给下一位",
    share: "下一位也获得",
    later: "下回合开始获得",
  },
  pay: { reduce: "减少费用", cancel: "免去该项" },
  remove: { cancel: "保护影响力", ask: "询问是否付金券保护" },
};
export type Reaction = {
  name: string;
  event: keyof typeof operations;
  op:
    | "add"
    | "percent"
    | "cancel"
    | "swap"
    | "redirect"
    | "share"
    | "later"
    | "reduce"
    | "ask";
  resource: Resource;
  into?: Resource;
  amount: number;
  priority: number;
  status?: string;
  consume?: boolean;
  from?: number;
  until?: number;
};
export type ActiveRule = { module: string; rule: Reaction };
const valid = (n: number, min: number, max: number) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
export function checkReactions(
  def: ModuleDef,
  base: string,
  say: (at: string, text: string) => void,
) {
  const list = def.reactions;
  if (!Array.isArray(list) || list.length > 16)
    return say(base + ".reactions", "每张卡最多 16 条结算规则");
  list.forEach((v, i) => {
    const at = base + ".reactions." + i;
    if (
      !v ||
      typeof v !== "object" ||
      Array.isArray(v) ||
      typeof v.name !== "string" ||
      !v.name.trim() ||
      v.name.length > 24 ||
      typeof v.event !== "string" ||
      typeof v.op !== "string" ||
      !Object.hasOwn(operations, v.event) ||
      !Object.hasOwn(operations[v.event], v.op) ||
      !RESOURCES.includes(v.resource) ||
      !valid(v.priority, -99, 99) ||
      !valid(v.amount, v.op === "add" ? -999 : 0, 999) ||
      (v.op === "swap" &&
        (!v.into || !RESOURCES.includes(v.into) || v.resource === v.into)) ||
      !valid(v.from ?? 1, 1, 99) ||
      !valid(v.until ?? 99, v.from ?? 1, 99) ||
      (v.consume !== undefined && typeof v.consume !== "boolean") ||
      (v.consume && !v.status) ||
      (v.status !== undefined &&
        (!Array.isArray(def.statuses) ||
          !def.statuses.some(
            (d) => d?.name === v.status && (!d.host || d.host === "player"),
          ))) ||
      Object.keys(v).some(
        (k) =>
          ![
            "name",
            "event",
            "op",
            "resource",
            "into",
            "amount",
            "priority",
            "status",
            "consume",
            "from",
            "until",
          ].includes(k),
      )
    )
      say(at, "请核对规则名、事件、数量、回合区间和本卡的玩家状态");
  });
}

type Log = (s: GameState, id: string, text: string) => void;
function spend(s: GameState, id: string, a: ActiveRule) {
  const { rule, module } = a;
  if (!rule.consume || !rule.status) return;
  const effects = consumeStack(s, module, id, rule.status);
  if (effects.length)
    s.queue.unshift(...effects, { kind: "mod-hook-finish", actor: id });
}
/** One ordered pass over the original queued transfer. Derived transfers never re-enter the chain. */
export function intercept(s: GameState, step: Step, log: Log): boolean {
  const rules = s.modReactions!;
  const data = step.data ?? {};
  if (step.kind === "mod-hook-finish") return true;
  if (step.kind === "mod-protect") {
    const a = rules[Number(data.index)];
    if (!a || a.rule.op !== "ask") throw Error("保护规则已失效");
    spend(s, step.actor, a);
    if (a.rule.amount)
      s.queue.unshift({
        kind: "pay-plain",
        actor: step.actor,
        data: { cost: { cash: a.rule.amount } },
      });
    log(s, step.actor, "「" + a.rule.name + "」保护了影响力");
    return true;
  }
  if (
    !["gain", "pay", "remove-at"].includes(step.kind) ||
    data.modSettled ||
    s.queue.some((v) => v.kind === "mod-hook-finish")
  )
    return false;
  const event = step.kind === "remove-at" ? "remove" : step.kind;
  const slot = String(data.slot ?? ""),
    split = slot.lastIndexOf(":");
  const id =
    event === "remove"
      ? s.sites[slot.slice(0, split)]?.slots[Number(slot.slice(split + 1))]
      : step.actor;
  // A replace or construction cost can also use remove-at. Its following step
  // needs the slot free, so only explicitly marked opposing removals may stop.
  if (
    !id ||
    (event === "remove" && (!data.modProtectable || id === step.actor))
  )
    return false;
  const seat = s.players.findIndex((p) => p.id === id);
  if (seat < 0) return false;
  const property = event === "gain" ? "reward" : "cost";
  const original = data[property] as Reward | undefined;
  let amounts: Reward | undefined;
  const more: Step[] = [];
  for (let i = Number(data.nextRule ?? 0); i < rules.length; i++) {
    const a = rules[i],
      r = a.rule;
    if (
      r.event !== event ||
      s.round < (r.from ?? 1) ||
      s.round > (r.until ?? 99)
    )
      continue;
    if (r.status && !statusStacks(s, a.module, id, r.status)) continue;
    if (event === "remove") {
      if (r.op === "ask") {
        if (s.players[seat].wallet.cash < r.amount) continue;
        s.decision = {
          playerId: id,
          title: "「" + r.name + "」保护 " + slot + " 的影响力？",
          kind: "mod-shield",
          private: false,
          options: [
            {
              id: "shield",
              label: "支付 " + r.amount + " 金券保护",
              steps: [{ kind: "mod-protect", actor: id, data: { index: i } }],
            },
            {
              id: "skip",
              label: "不保护",
              steps: [{ ...step, data: { ...data, nextRule: i + 1 } }],
            },
          ],
        };
        return true;
      }
      spend(s, id, a);
      log(s, id, "「" + r.name + "」保护了影响力");
      return true;
    }
    const key = r.resource;
    const n = (amounts ?? original)?.[key] ?? 0;
    if (!Number.isSafeInteger(n) || n <= 0) continue;
    let to = n;
    const extra: Reward = {};
    if (r.op === "add") to = Math.max(0, n + r.amount);
    if (r.op === "percent") to = Math.floor((n * r.amount) / 100);
    if (r.op === "reduce") to = Math.max(0, n - r.amount);
    if (["cancel", "redirect", "swap", "later"].includes(r.op)) to = 0;
    if (r.op === "swap" && r.into)
      extra[r.into] = ((amounts ?? original)?.[r.into] ?? 0) + n;
    if (to === n && r.op !== "share") continue;
    if (
      !Number.isSafeInteger(to) ||
      to > 999999 ||
      Object.values(extra).some((x) => !Number.isSafeInteger(x) || x > 999999)
    )
      throw Error("结算规则的结果超出范围");
    if (r.op === "redirect" || r.op === "share" || r.op === "later") {
      const actor =
        r.op === "later" ? id : s.players[(seat + 1) % s.players.length].id;
      const copy = {
        kind: "gain",
        actor,
        data: { reward: { [key]: n }, modSettled: true },
      };
      if (r.op === "later") {
        if ((s.modDelayed?.length ?? 0) >= 256)
          throw Error("待发放收益超过上限");
        (s.modDelayed ??= []).push(copy);
      } else {
        const origin = track(step);
        if (origin) tag(copy, origin);
        more.push(copy);
      }
    }
    amounts = { ...(amounts ?? original), ...extra, [key]: to };
    spend(s, id, a);
    log(
      s,
      id,
      "「" +
        r.name +
        "」" +
        RESOURCE_NAMES[key] +
        " " +
        n +
        " → " +
        to +
        " · " +
        (operations[r.event] as Record<string, string>)[r.op],
    );
  }
  if (!amounts) return false;
  if (more.length) s.queue.unshift(...more);
  if (!Object.values(amounts).some(Boolean)) {
    // The action still happened even if the income was waived or redirected.
    if (!data.harvest) return true;
    step.data = { ...data, reward: amounts, modEmptyHarvest: true };
    return false;
  }
  step.data = { ...data, [property]: amounts };
  return false;
}
