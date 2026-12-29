import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { QuestDef } from "../../../../packages/rules/src/mods/quests.ts";
import type { TriggerDef } from "../../../../packages/rules/src/mods/signals.ts";
import { freeId } from "./model.ts";
export type BranchNode = {
  key: string;
  kind: "任务" | "科技" | "事件" | "响应" | "段落";
  name: string;
  path: string;
  detail: string;
  parent?: string;
  edge?: string;
  index: number;
  issue?: string;
};
export type Point = { x: number; y: number };
export function branchNodes(def: ModuleDef) {
  const out: BranchNode[] = [];
  const quests = def.scenario?.quests ?? [];
  const used = new Set<string>();
  quests.forEach((q, i) => {
    const after = quests.findIndex((row) => row.id === q.after);
    const parent = q.after ? "q:" + q.after : undefined;
    out.push({
      key: "q:" + q.id,
      kind: q.id.startsWith("tech-") || q.id === "tech" ? "科技" : "任务",
      index: i,
      name: q.name,
      path: "scenario.quests." + i,
      parent,
      edge: q.via === "failed" ? "失败" : "成功",
      detail: [q.group && "互斥 " + q.group, q.when]
        .filter(Boolean)
        .join(" · "),
      issue:
        q.after && after < 0
          ? "前置丢失"
          : after >= i
            ? "前置顺序或循环异常"
            : !q.after &&
                !quests.some((x) => x.after === q.id) &&
                !q.reward &&
                !q.penalty &&
                !q.ending &&
                !q.defeat
              ? "独立任务"
              : undefined,
    });
    if (q.reward) used.add(q.reward);
    if (q.penalty) used.add(q.penalty);
  });
  def.signals?.forEach((s, i) =>
    out.push({
      key: "s:" + s.name,
      kind: "事件",
      name: s.name,
      path: "signals." + i,
      index: i,
      detail: s.private ? "本卡私有" : "包内事件",
      issue: def.triggers?.some((t) => t.event === s.name)
        ? undefined
        : "本卡无响应",
    }),
  );
  def.triggers?.forEach((t, i) => {
    const local = def.signals?.some((s) => s.name === t.event);
    out.push({
      key: "t:" + i,
      kind: "响应",
      name: t.event,
      path: "triggers." + i,
      index: i,
      parent: local ? "s:" + t.event : undefined,
      edge: t.phase === "before" ? "发生前" : "发生后",
      detail: String(t.when ?? "总是响应"),
      issue: local ? undefined : "请核对跨卡来源",
    });
    used.add(t.part);
  });
  for (const name of used) {
    const valid = Object.hasOwn(def.parts ?? {}, name);
    out.push({
      key: "p:" + name,
      kind: "段落",
      name,
      path: "parts." + name,
      detail: (def.parts?.[name]?.length ?? 0) + " 块积木",
      index: -1,
      issue: valid ? undefined : "缺少段落",
    });
  }
  return out;
}
export function edgesOf(def: ModuleDef, nodes: BranchNode[]) {
  const edges: { from: string; to: string; label: string }[] = [];
  for (const n of nodes) {
    if (n.parent)
      edges.push({ from: n.parent, to: n.key, label: n.edge ?? "" });
    if (n.kind === "响应") {
      const t = def.triggers?.[n.index];
      if (t)
        edges.push({
          from: n.key,
          to: "p:" + t.part,
          label:
            t.effect === "replace"
              ? "替代"
              : t.effect === "cancel"
                ? "取消"
                : "执行",
        });
    } else if (n.key.startsWith("q:")) {
      const q = def.scenario?.quests?.[n.index];
      if (q?.reward)
        edges.push({ from: n.key, to: "p:" + q.reward, label: "奖励" });
      if (q?.penalty)
        edges.push({ from: n.key, to: "p:" + q.penalty, label: "惩罚" });
    }
  }
  return edges;
}
export function arrange(nodes: BranchNode[], custom: Record<string, Point>) {
  const order = new Map<string, number>(),
    rows: number[] = [];
  for (const n of nodes) {
    order.set(
      n.key,
      n.kind === "段落"
        ? Math.max(1, ...order.values()) + 1
        : n.parent
          ? (order.get(n.parent) ?? 0) + 1
          : 0,
    );
  }
  const last =
    Math.max(
      1,
      ...nodes.map((n) => (n.kind === "段落" ? 0 : (order.get(n.key) ?? 0))),
    ) + 1;
  const result: Record<string, Point> = {};
  for (const n of nodes) {
    const col = n.kind === "段落" ? last : (order.get(n.key) ?? 0);
    const row = rows[col] ?? 0;
    rows[col] = row + 1;
    const p = custom[n.key];
    result[n.key] =
      p && [p.x, p.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 10000)
        ? p
        : { x: 18 + col * 228, y: 18 + row * 104 };
  }
  return result;
}
export function makePart(def: ModuleDef) {
  const name = freeId("effect", new Set(Object.keys(def.parts ?? {})));
  (def.parts ??= {})[name] = [{ do: "gain", res: { cash: 1 } }];
  return name;
}
export function addQuest(
  def: ModuleDef,
  tech: boolean,
  parent?: QuestDef,
  via: QuestDef["via"] = "done",
) {
  if (!def.scenario) throw Error("请先选择剧本卡");
  const rows = (def.scenario.quests ??= []);
  const id = freeId(tech ? "tech" : "quest", new Set(rows.map((q) => q.id)));
  const scope = parent?.scope ?? "player";
  const q: QuestDef = {
    id,
    name: (tech ? "科技 " : "任务 ") + (rows.length + 1),
    text: tech ? "达成研究条件，解锁下一项科技" : "达成条件后领取奖励",
    scope,
    when:
      scope === "player"
        ? "me.score >= 10"
        : "any(players, p => p.score >= 10)",
    reward: makePart(def),
  };
  if (parent)
    Object.assign(q, { after: parent.id, via, hidden: parent.hidden });
  if (tech) {
    const key = freeId("learned", new Set(Object.keys(def.zones ?? {})));
    (def.zones ??= {})[key] = {
      label: "研究 " + id,
      start: false,
      variable: { type: "bool", life: "game", scope },
    };
    def.parts![q.reward!] = [
      { do: "variable", op: "set", name: key, to: true },
    ];
    q.text =
      "完成后开启「" + key + "」，可用 note('" + key + "') 判断是否已研究";
  }
  rows.push(q);
  return "q:" + id;
}
export function duplicateBranches(
  def: ModuleDef,
  selected: string[],
  declared: string[],
) {
  const quests = def.scenario?.quests ?? [],
    mapping = new Map<string, string>(),
    used = new Set(quests.map((q) => q.id));
  const copies: QuestDef[] = [];
  const groups = new Map<string, string>();
  const taken = new Set(quests.map((q) => q.group ?? ""));
  for (const q of quests) {
    if (!selected.includes("q:" + q.id)) continue;
    const id = freeId(q.id.startsWith("tech") ? "tech" : "quest", used);
    used.add(id);
    mapping.set(q.id, id);
    const copy = { ...q, id, name: q.name.slice(0, 19) + " 副本" };
    if (q.after) copy.after = mapping.get(q.after) ?? q.after;
    if (q.group) {
      if (!groups.has(q.group)) {
        const name = freeId("group", taken);
        groups.set(q.group, name);
        taken.add(name);
      }
      copy.group = groups.get(q.group);
    }
    copies.push(copy);
  }
  quests.push(...copies);
  const keys = copies.map((q) => "q:" + q.id);
  const events = new Map<string, string>();
  const all = new Set(declared);
  for (const s of [...(def.signals ?? [])]) {
    if (!selected.includes("s:" + s.name)) continue;
    const name = freeId("event", all);
    all.add(name);
    events.set(s.name, name);
    def.signals!.push({ ...structuredClone(s), name });
    keys.push("s:" + name);
  }
  const triggers: TriggerDef[] = def.triggers ?? [];
  for (const [i, t] of [...triggers].entries())
    if (selected.includes("t:" + i)) {
      keys.push("t:" + triggers.length);
      triggers.push({ ...t, event: events.get(t.event) ?? t.event });
    }
  if (!keys.length)
    throw Error("请选择任务、科技、事件或响应节点，效果段落沿用原引用");
  return keys;
}
