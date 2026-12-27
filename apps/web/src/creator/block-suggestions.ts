/** Suggestions use only the open draft and the pending queue. Never run a formula. */
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { LIMITS } from "../../../../packages/rules/src/mods/pack.ts";
import { variableError } from "../../../../packages/rules/src/mods/variables.ts";
import { at, newBlock, slotAt } from "./model.ts";

export type PickedBlock = {
  block: Block;
  reason?: string;
  /** If this result is removed from a queue, drop its dependants too. */
  source?: Block;
};

export function withoutPick(queue: PickedBlock[], index: number) {
  const dropped = new Set([queue[index].block]);
  return queue.filter(({ block, source }) => {
    if (source && dropped.has(source)) dropped.add(block);
    return !dropped.has(block);
  });
}

const identifier = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-zA-Z_\u4e00-\u9fff][a-zA-Z0-9_\u4e00-\u9fff]*$/.test(v) &&
  !["true", "false", "null", "in"].includes(v);
const key = (v: unknown): v is string =>
  typeof v === "string" && /^[\p{L}\p{N}_-]{1,24}$/u.test(v);
const players =
  /^(?:filter\(\s*)?(?:players|others|teammates|otherTeams|turnOrder|fromMe)(?:\s*,|$)/;
const positive = (x: unknown) =>
  typeof x === "number" && Number.isSafeInteger(x) && x > 0;

/** Use the same wallet as the payment. A computed cost or a group of payers
 * needs a decision from the author, not a guessed expression. */
function price(b?: Block) {
  if (!b || b.off || b.when != null || (b.who && b.who !== "me")) return;
  if (b.do === "payBasic" && positive(b.count))
    return "me.basicTotal >= " + b.count;
  if (b.do === "payGood" && key(b.good) && positive(b.count))
    return "goods('" + b.good + "') >= " + b.count;
  if (b.do !== "pay" || !b.res || typeof b.res !== "object") return;
  const entries = Object.entries(b.res).filter(([, n]) => n !== 0);
  if (
    !entries.length ||
    entries.some(([k, n]) => !Object.hasOwn(RESOURCE_NAMES, k) || !positive(n))
  )
    return;
  if (b.plain)
    return entries.map(([k, n]) => "me." + k + " >= " + n).join(" && ");
  return "canPay({" + entries.map(([k, n]) => k + ": " + n).join(", ") + "})";
}

/** Walk down the one active branch. Sibling options and later blocks
 * must never lend a name, even when their spelling looks right. */
export function blockSuggestions(
  def: ModuleDef,
  path: string,
  index: number,
  queue: PickedBlock[],
) {
  const slot = slotAt(def, path);
  const keys = slot
    ? path
        .slice(slot.path.length + 1)
        .split(".")
        .filter(Boolean)
    : [];
  const depth = keys.length / 2;
  let container = slot ? at(def, slot.path) : undefined;
  let loop = false;
  const names = new Map<string, Block>();
  const bind = (name: unknown, b: Block) => {
    if (!identifier(name)) return;
    names.delete(name);
    names.set(name, b);
  };
  const fresh = (base: string) => {
    let result = base;
    for (let i = 2; names.has(result) || slot?.given?.includes(result); i++)
      result = base + i;
    return result;
  };
  const remember = (b: Block) => {
    if (!b || b.off) return;
    if (b.do === "set") bind(b.name, b);
    if (["dice", "createEntity", "together"].includes(b.do)) bind(b.as, b);
    if (b.do === "destroyEntity") bind(b.target, b);
  };
  const preceding = (list: Block[], n: number) => {
    if (Array.isArray(list)) list.slice(0, n).forEach(remember);
  };
  for (let i = 0; i < keys.length; i += 2) {
    const n = Number(keys[i]);
    preceding(container, n);
    const parent = container?.[n];
    const field = keys[i + 1];
    if (!parent) break;
    if (["each", "repeat", "while"].includes(parent.do) && field === "body") {
      loop = true;
      if (parent.do !== "while")
        bind(parent.as || (parent.do === "each" ? "x" : "time"), parent);
    }
    if (!parent.do && parent.each) bind(parent.as || "x", parent);
    if (parent.do === "auction" && field === "won") {
      bind(parent.winner || "winner", parent);
      bind(parent.price || "price", parent);
    }
    container = parent[field];
  }
  const list: Block[] = at(def, path) ?? [];
  preceding(list, index);
  queue.forEach(({ block }) => remember(block));
  const previous = queue.at(-1)?.block ?? list[index - 1];
  const last =
    previous && !previous.off && previous.when == null ? previous : undefined;
  const next = list[index];
  const fits = (id: string) => {
    if (id === "break" && !loop) return false;
    const fields = Object.values(BLOCKS[id].fields);
    return (
      depth <= LIMITS.depth &&
      fields.every((f) =>
        f.type === "choices"
          ? depth + 2 <= LIMITS.depth
          : f.type !== "blocks" || f.optional || depth < LIMITS.depth,
      )
    );
  };
  const picks: PickedBlock[] = [];
  const seen = new Set<string>();
  const offer = (id: string, reason: string, fields = {}, source?: Block) => {
    if (!fits(id)) return;
    const block = { ...newBlock(id), ...fields };
    const signature = JSON.stringify(block);
    if (seen.has(signature)) return;
    seen.add(signature);
    picks.push({ block, reason, source });
  };
  const before = price(next);
  if (before)
    offer("if", "付款前检查费用，不足时停止", {
      if: before,
      else: [{ do: "stop" }],
    });
  const after = price(last);
  if (after) offer("if", "付款后检查还能否再付一次", { if: after }, last);
  if (last && ["pay", "payBasic", "payGood", "payBasket"].includes(last.do))
    offer("gain", "支付成功后再发放奖励");
  if (last?.do === "dice" && identifier(last.as))
    offer(
      "if",
      "根据骰点 " + last.as + " 分支",
      { if: last.as + " == 1" },
      last,
    );
  if (last?.do === "together" && identifier(last.as)) {
    const answer = last.options?.[0];
    if (answer && !answer.each && answer.value == null && key(answer.label))
      offer(
        "each",
        "逐个处理选「" + answer.label + "」的玩家",
        {
          in: "chose(" + last.as + ", '" + answer.label + "')",
          as: fresh("p"),
        },
        last,
      );
    else
      offer(
        "set",
        "保存大家的回答 " + last.as,
        { to: last.as, name: fresh("answers") },
        last,
      );
  }
  if (last?.do === "choose") offer("gain", "所有选项结束后共用的奖励");

  function player(name: string, reason: string) {
    offer("gain", reason + "，向 " + name + " 发放奖励", { who: name });
    offer("letDo", "由 " + name + " 继续执行", { who: name });
  }
  const part = slot?.path.startsWith("parts.")
    ? slot.path.slice("parts.".length)
    : undefined;
  const commands = slot?.given?.includes("commandTarget")
    ? def.commands?.filter((c) => c.part === part)
    : undefined;

  function entity(target: string, type?: string, source?: Block) {
    const template = def.entities?.find((e) => e.id === type);
    if (
      source &&
      (!template || (!template.neutral && source.who && source.who !== "me"))
    )
      return;
    offer("moveEntity", "移动 " + target + "，补填目的地", { target }, source);
    const stat = template?.stats?.[0];
    if (stat)
      offer(
        "editEntity",
        "调整 " + target + " 的 " + stat.name,
        { target, stat: stat.name, count: stat.start === stat.max ? -1 : 1 },
        source,
      );
    else if (!template)
      offer("editEntity", "为 " + target + " 指定属性", { target }, source);
    if (template?.capacity)
      offer("cargoEntity", "使用 " + target + " 的货舱", { target }, source);
  }
  if (previous?.do === "variable" && !previous.off)
    variable(previous.name, previous);
  for (const [name, b] of [...names].reverse()) {
    if (b.do === "createEntity" && b.when != null) continue;
    if (b.do === "createEntity") entity(name, b.entity, b);
    if (b.do === "auction" && name === (b.winner || "winner"))
      player(name, "拍卖赢家");
    const items = b.do === "each" ? b.in : !b.do ? b.each : undefined;
    if (typeof items !== "string") continue;
    if (players.test(items.trim()) || items.startsWith("chose("))
      player(name, b.do ? "当前玩家" : "选中的玩家");
    else if (!b.do)
      offer("set", "将选中的 " + name + " 留作后用", {
        to: name,
        name: fresh("picked"),
      });
  }
  if (commands?.length && !names.has("commandTarget")) {
    const multi =
      commands.every((c) => c.selector) &&
      commands.some(
        (c) => c.selector?.mode === "all" || (c.selector?.count ?? 1) > 1,
      );
    const target =
      multi && !names.has("commandTargets")
        ? "commandTargets"
        : "commandTarget";
    const item = [...names]
      .reverse()
      .find(([, b]) => b.do === "each" && b.in === target)?.[0];
    if (target === "commandTargets" && !item)
      offer("each", "逐一使用选中的行动目标", {
        in: target,
        as: fresh("picked"),
      });
    if (commands.every((c) => !c.selector || c.selector.kind === "player")) {
      player(item ?? target, "行动选中的玩家");
    } else if (
      commands.every((c) => c.selector?.kind === "entity") &&
      (item || !multi)
    ) {
      const id = item ?? target;
      if (
        commands.every((c) =>
          ["own", "neutral"].includes(c.selector?.relation ?? ""),
        )
      )
        entity(id);
      offer("damageEntity", "对选中的实体 " + id + " 造成伤害", { target: id });
    } else {
      offer("set", "保存选中的目标编号", {
        to: item ?? target,
        name: fresh("selected"),
      });
    }
  }
  if (
    slot?.given?.includes("entity") &&
    !names.has("entity") &&
    !def.entities?.some((e) => e.onDestroy === part || e.onMove === part)
  )
    entity("entity", commands?.[0]?.entity);

  function variable(name: string, source?: Block) {
    const zone = def.zones?.[name];
    if (!key(name) || !zone?.variable || variableError(zone)) return;
    const v = zone.variable;
    if (source?.who && source.who !== "me") return;
    const read = "note('" + name + "')";
    if (v.type === "bool") {
      offer("if", "根据开关「" + name + "」分支", { if: read });
      offer("variable", "切换开关「" + name + "」", { name, to: "!" + read });
    } else if (v.type === "int") {
      offer("if", "检查「" + name + "」是否已满", {
        if: read + " >= " + v.max,
      });
      if (v.min < v.max)
        offer("variable", "「" + name + "」未满时加一", {
          name,
          op: "add",
          to: 1,
          when: read + " < " + v.max,
        });
    } else {
      offer("set", "读取变量「" + name + "」", { to: read, name: fresh("n") });
      offer("variable", "恢复「" + name + "」的初值", { name, op: "reset" });
    }
  }
  if (slot?.given?.includes("actor") && !names.has("actor"))
    player("actor", "触发这次事件的玩家");
  if (path.endsWith(".then") || path.endsWith(".else"))
    offer("gain", "只在当前分支发放奖励");
  if (loop) offer("break", "提前结束当前循环");
  if (slot?.path.endsWith(".tactic")) offer("stay", "计谋结束后保留这张牌");
  if (slot?.path.endsWith(".cleanup"))
    offer("if", "收尾时按回合数检查", { if: "round == totalRounds" });
  if (slot?.given?.includes("lap") && !names.has("lap"))
    offer("if", "仅在「" + slot.label + "」第一轮执行", { if: "lap == 1" });
  if (slot?.path.startsWith("scenario.moments.")) {
    const moment = def.scenario?.moments?.[Number(slot.path.split(".")[2])];
    if (moment?.at === "end" || moment?.at === "cleanup")
      offer("if", "只在最后一个回合结算", { if: "round == totalRounds" });
    if (moment?.at === "round")
      offer("if", "首回合设置初始效果", { if: "round == 1" });
  }
  // Keep all named objects searchable even when they fall below the four
  // visible choices.
  for (const name of Object.keys(def.zones ?? {})) {
    if (previous?.do !== "variable" || name !== previous.name) variable(name);
  }
  for (const template of def.entities ?? []) {
    if (!template?.id || (template.onCreate === part && part !== undefined))
      continue;
    offer("createEntity", "使用本卡模板「" + template.name + "」", {
      entity: template.id,
      as: fresh("entity"),
    });
  }
  offer("gain", "为" + (slot?.label || "当前效果") + "添加奖励");
  offer("choose", "让玩家决定下一步");
  if (!before && !after) offer("if", "用金券数量决定下一步");
  return { picks, fits };
}
