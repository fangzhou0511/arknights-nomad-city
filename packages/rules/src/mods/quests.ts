/** Once-per-seat narrative objectives on the scenario's own fan steps. */
import type { FanContext, TableMoment } from "../fan/types.ts";
import type { GameState, Player, Step } from "../types.ts";
import type { Field } from "./blocks.ts";
import type { ZoneDef } from "./library.ts";

export type QuestDef = {
  id: string;
  name: string;
  text: string;
  scope: "player" | "table";
  hidden?: boolean;
  from?: number;
  until?: number;
  /** Earlier objective, with an explicit success or failure branch. */
  after?: string;
  via?: "done" | "failed";
  /** The first completed branch locks its siblings. */
  group?: string;
  when: Field;
  failWhen?: Field;
  /** Names of parts in this scenario. */
  reward?: string;
  penalty?: string;
  /** A table-wide ending. One-team scenarios also resolve the common goal. */
  ending?: string;
  defeat?: string;
};

const result = (d: QuestDef) => ".quest." + d.id;
const FINAL = ".quest.outcome.";
const DONE = "已完成",
  FAILED = "已失败",
  CLOSED = "分支关闭",
  OPEN = "进行中";
const record = (p: Player, module: string) => p.fanState?.[module];
const concluded = (v: unknown) => v === DONE || v === FAILED || v === CLOSED;
const owner = (s: GameState, p: Player, d: QuestDef) =>
  d.scope === "table" ? s.players[0] : p;
export const questNotes = (list: QuestDef[] = []) =>
  list
    .filter((d) => !d.hidden)
    .map((d) => ({
      title: d.scope === "table" ? "共同任务" : "个人任务",
      name: d.name,
      text: [
        d.text,
        d.after
          ? "前置「" +
            (list.find((q) => q.id === d.after)?.name ?? d.after) +
            "」" +
            (d.via === "failed" ? "失败" : "完成")
          : null,
        d.group ? "互斥组「" + d.group + "」" : null,
        d.from && d.from > 1 ? "从第 " + d.from + " 回合开始" : null,
        d.until ? "第 " + d.until + " 回合截止" : null,
        d.ending ? "完成后结束本局" : null,
        d.defeat ? "失败后结束本局" : null,
      ]
        .filter(Boolean)
        .join(" · "),
    }));
/** Private progress is hidden in fanStateView before formatting the player's notes. */
export const questZones = (list: QuestDef[]): Record<string, ZoneDef> => {
  const out: Record<string, ZoneDef> = {};
  for (const d of list)
    out[result(d)] = {
      label:
        (d.hidden ? "个人密令" : d.scope === "table" ? "全桌任务" : "任务") +
        " · " +
        d.name,
      note: [d.text, d.until ? "最迟第 " + d.until + " 回合完成" : ""]
        .filter(Boolean)
        .join(" · "),
      see: d.hidden ? "self" : "all",
    };
  return out;
};
export function questEnding(s: GameState, module: string, list: QuestDef[]) {
  const v = record(s.players[0], module)?.[FINAL];
  if (typeof v !== "string") return;
  const d = list.find((q) => q.id === v.slice(1));
  const won = v.startsWith("+"),
    text = won ? d?.ending : d?.defeat;
  if (text) return { won, text };
}

/** The fan queue ensures that a reward, including its choices, settles before the next check. */
export function questSteps(
  ctx: FanContext,
  now: TableMoment,
  list: QuestDef[],
  order: string[],
): Step[] {
  if (now !== "round" && now !== "end") return [];
  return list.flatMap((d, i) =>
    (d.scope === "table" ? [ctx.state.players[0].id] : order).map((actor) => ({
      ...ctx.step("quest", { i, announce: now === "round" }),
      actor,
    })),
  );
}

export function resolveQuest(
  ctx: FanContext,
  module: string,
  list: QuestDef[],
  matches: (v: Field) => boolean,
  runPart: (name: string) => Step[],
) {
  const { api, state: s, player: p } = ctx;
  const d = list[Number(ctx.data.i)];
  if (!d || (d.scope === "table" && p.id !== s.players[0].id)) return;
  const key = result(d);
  const previous = record(p, module);
  if (concluded(previous?.[key]) || s.round < (d.from ?? 1)) return;
  if (d.after) {
    const prior = list.find((x) => x.id === d.after);
    if (!prior) return;
    const value = record(owner(s, p, prior), module)?.[result(prior)];
    if (value !== (d.via === "failed" ? FAILED : DONE)) return;
  }
  const notes = ((p.fanState ??= {})[module] ??= {});
  if (
    d.group &&
    list.some(
      (q) => q.group === d.group && q.id !== d.id && notes[result(q)] === DONE,
    )
  ) {
    notes[key] = CLOSED;
    return;
  }
  notes[key] = OPEN;
  if (ctx.data.announce) return;
  const expired = d.until !== undefined && s.round > d.until;
  const won = !expired && matches(d.when);
  if (
    !won &&
    !(d.until !== undefined && s.round >= d.until) &&
    !(d.failWhen !== undefined && matches(d.failWhen))
  )
    return;
  notes[key] = won ? DONE : FAILED;
  if (won && d.group)
    for (const other of list)
      if (
        other !== d &&
        other.group === d.group &&
        !concluded(notes[result(other)])
      )
        notes[result(other)] = CLOSED;
  if (!d.hidden)
    api.log(
      s,
      d.scope === "table" ? null : p.id,
      "任务「" + d.name + "」" + (won ? DONE : FAILED),
    );
  const title = won ? d.ending : d.defeat;
  if (d.scope === "table" && title && !notes[FINAL]) {
    notes[FINAL] = (won ? "+" : "-") + d.id;
    api.log(s, null, "结局 · " + title);
  }
  const part = won ? d.reward : d.penalty;
  if (part) api.prepend(s, runPart(part));
}

export function checkQuests(
  value: unknown,
  at: string,
  parts: Record<string, unknown>,
  field: (v: unknown, at: string) => void,
  say: (at: string, text: string) => void,
) {
  if (!Array.isArray(value) || value.length > 24)
    return say(at, "一个剧本最多 24 项任务");
  const seen = new Map<string, QuestDef>();
  const groups = new Map<string, QuestDef>();
  const validKey = (v: unknown) =>
    typeof v === "string" && /^[\p{L}\p{N}_-]{1,24}$/u.test(v);
  const round = (v: unknown) =>
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 99;
  const keys = [
    "id",
    "name",
    "text",
    "scope",
    "hidden",
    "from",
    "until",
    "after",
    "via",
    "group",
    "when",
    "failWhen",
    "reward",
    "penalty",
    "ending",
    "defeat",
  ];
  for (const [i, d] of value.entries()) {
    const base = at + "." + i;
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      say(base, "任务定义不完整");
      continue;
    }
    for (const key of Object.keys(d))
      if (!keys.includes(key)) say(base + "." + key, "未知任务字段");
    if (!validKey(d.id) || seen.has(d.id))
      say(
        base + ".id",
        "任务编号应为 1～24 个文字、数字、短横线或下划线，且不能重复",
      );
    if (!["table", "player"].includes(d.scope))
      say(base + ".scope", "请选择个人或全桌任务");
    for (const [key, limit] of [
      ["name", 24],
      ["text", 160],
      ["ending", 80],
      ["defeat", 80],
    ] as const) {
      if ((key === "ending" || key === "defeat") && d[key] === undefined)
        continue;
      if (typeof d[key] !== "string" || !d[key].trim() || d[key].length > limit)
        say(base + "." + key, "请填写 1～" + limit + " 字");
    }
    if (d.hidden !== undefined && typeof d.hidden !== "boolean")
      say(base + ".hidden", "请选择是否仅自己可见");
    if (d.hidden && d.scope !== "player")
      say(base + ".hidden", "只有个人任务能隐藏");
    if ((d.ending || d.defeat) && d.scope !== "table")
      say(base + ".ending", "只有全桌任务能设置结局");
    if (
      (d.from !== undefined && !round(d.from)) ||
      (d.until !== undefined && (!round(d.until) || d.until < (d.from ?? 1)))
    )
      say(base + ".until", "回合应在 1～99 之间，截止不能早于开始");
    if (d.group !== undefined) {
      if (d.after && seen.get(d.after)?.group === d.group && d.via !== "failed")
        say(base + ".group", "不能与成功解锁本任务的前置任务互斥");
      const peer = groups.get(d.group);
      if (
        !validKey(d.group) ||
        (peer && (peer.scope !== d.scope || !!peer.hidden !== !!d.hidden))
      )
        say(
          base + ".group",
          "互斥组名称限 24 个文字、数字、短横线或下划线，同组范围和可见性需一致",
        );
      groups.set(d.group, d);
    }
    if (d.after !== undefined) {
      const prior = seen.get(d.after);
      if (
        !prior ||
        (prior.scope === "player" && d.scope === "table") ||
        (prior.hidden && !d.hidden)
      )
        say(
          base + ".after",
          "前置任务需排在上方，公开任务不能依赖隐藏任务，全桌任务不能依赖个人任务",
        );
    }
    if (
      d.via !== undefined &&
      (!d.after || !["done", "failed"].includes(d.via))
    )
      say(base + ".via", "请选择前置结果");
    for (const key of ["reward", "penalty"])
      if (
        d[key] !== undefined &&
        (typeof d[key] !== "string" || !Object.hasOwn(parts, d[key]))
      )
        say(base + "." + key, "请先创建对应的剧本段落");
    for (const key of ["when", "failWhen"]) {
      if (key === "failWhen" && d[key] === undefined) continue;
      if (
        d[key] === undefined ||
        d[key] === null ||
        (typeof d[key] === "string" && !d[key].trim())
      )
        say(base + "." + key, "请填写任务条件");
      else field(d[key], base + "." + key);
    }
    seen.set(d.id, d);
  }
}
