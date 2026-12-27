/** Authoring only. Graphs describe possible paths, never play out decisions. */
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import { at, slotsOf } from "./model.ts";
import { outline } from "./block-navigation.ts";
import { dependencies } from "./dependencies.ts";

export const diagrams = ["技能流程", "卡牌依赖", "剧情分支"] as const;
export type Diagram = (typeof diagrams)[number];
type Edge = { other: string; via: string; path?: string };
export type Point = {
  id: string;
  label: string;
  kind: string;
  detail: string;
  card: number;
  path?: string;
  note?: string;
  before: Edge[];
  after: Edge[];
};
const moduleAt = (path: string) => {
  const n = /^cards\.(\d+)(?:\.|$)/.exec(path);
  return n ? Number(n[1]) : -1;
};
function build() {
  const all = new Map<string, Point>();
  function put(
    id: string,
    kind: string,
    label: string,
    detail: string,
    path?: string,
    note?: string,
  ) {
    const p: Point = {
      id,
      label,
      kind,
      detail,
      path,
      card: moduleAt(path ?? ""),
      before: [],
      after: [],
      note,
    };
    all.set(id, p);
    return p;
  }
  const seen = new Set<string>();
  function edge(from: string, to: string, via: string, path?: string) {
    const left = all.get(from),
      right = all.get(to);
    if (!left || !right) return;
    const key = JSON.stringify([from, to, via, path]);
    if (seen.has(key)) return;
    seen.add(key);
    left.after.push({ other: to, via, path });
    right.before.push({ other: from, via, path });
  }
  return { all, put, edge };
}
type Graph = ReturnType<typeof build>;

function needs(pack: CardPack, { all, put, edge }: Graph) {
  const { groups, notes } = dependencies(pack);
  pack.cards.forEach((c, i) => {
    const id = "cards." + i;
    put(id, "卡牌", c.name, c.note || c.id, id);
  });
  const parts = new Map<string, string>();
  for (const item of groups) {
    const defs = item.links.filter((v) => v.use === "定义");
    const isEvent = item.kind === "events";
    const kind = item.label.split(" · ")[0];
    const path = defs[0]?.path ?? item.links[0]?.path;
    const warning = isEvent
      ? !item.links.some((v) => v.use === "发出")
        ? "缺少发送"
        : !item.links.some((v) => v.use === "监听")
          ? "缺少监听"
          : undefined
      : !defs.length && item.kind !== "resources"
        ? "未找到定义"
        : undefined;
    const owner = put(
      item.id,
      kind,
      item.label.slice(kind.length + 3),
      item.links.length + " 处 · " + (item.shared ? "共享" : kind),
      path,
      warning,
    );
    if (defs.length === 0 && !warning) owner.card = -1;
    if (item.kind === "parts" || item.kind === "formulas")
      for (const d of defs) parts.set(d.path, item.id);
    for (const ref of item.links) {
      if (ref.card < 0) continue;
      const card = "cards." + ref.card;
      if (ref.use === "定义" || ref.use === "发出")
        edge(card, item.id, ref.use, ref.path);
      else edge(item.id, card, ref.use, ref.path);
    }
  }
  for (const item of groups)
    for (const ref of item.links) {
      if (ref.use !== "调用") continue;
      const id = parts.get(ref.path.split(".").slice(0, 4).join("."));
      if (id) edge(id, item.id, "调用", ref.path);
    }
  notes.forEach(({ path, why, warning }, i) => {
    const card = "cards." + moduleAt(path);
    const id = "warning:" + i;
    const kind = why.includes("循环")
      ? "可能循环"
      : why.startsWith("动态")
        ? "动态引用"
        : warning
          ? "警告"
          : "提示";
    put(id, kind, why.split("，")[0], why, path, kind);
    edge(card, id, kind, path);
    const caller = parts.get(path.split(".").slice(0, 4).join("."));
    if (caller && all.has(caller)) edge(caller, id, kind, path);
  });
}
function stories(pack: CardPack, { all, put, edge }: Graph) {
  pack.cards.forEach((c, i) => {
    const quests = c.scenario?.quests;
    if (!Array.isArray(quests) || !quests.length) return;
    const base = "cards." + i;
    const home = base + ".scenario.quests";
    const refs = new Map<string, string>();
    put(home, "剧本", c.name, "回合结束按任务排列顺序检查", home);
    quests.forEach((d, j) => {
      const path = home + "." + j;
      const when = [
        "第 " + (d.from ?? 1) + " 回合起",
        d.until ? "第 " + d.until + " 回合截止" : "",
        d.hidden ? "隐藏进度" : d.scope === "table" ? "全桌" : "个人",
        d.group ? "互斥 · " + d.group : "",
      ].filter(Boolean);
      const point = put(
        path,
        "任务",
        d.name,
        [
          when.join(" · "),
          d.text,
          "完成条件　" + d.when,
          d.failWhen !== undefined ? "失败条件　" + d.failWhen : "",
        ]
          .filter(Boolean)
          .join("\n"),
        path,
      );
      if (refs.has(d.id)) point.note = "编号重复";
      else refs.set(d.id, path);
    });
    quests.forEach((d, j) => {
      const path = home + "." + j,
        parent = d.after && refs.get(d.after);
      if (!d.after) edge(home, path, "起始", path);
      else if (parent) {
        if (+parent.split(".").at(-1)! >= j)
          all.get(path)!.note = "前置顺序或循环异常";
        edge(
          parent,
          path,
          d.via === "failed" ? "失败后" : "完成后",
          path + ".after",
        );
      } else {
        const missing = path + ".after";
        put(
          missing,
          "缺失任务",
          d.after,
          "请核对前置任务编号",
          path,
          "前置已失效",
        );
        edge(missing, path, "前置", path + ".after");
      }
      if (d.group) {
        const group = home + ":group:" + d.group;
        if (!all.has(group))
          put(group, "互斥组", d.group, "同组只允许完成一条分支", path);
        edge(path, group, "互斥", path + ".group");
      }
      for (const key of ["reward", "penalty"] as const) {
        const part = d[key];
        if (!part) continue;
        const target = base + ".parts." + part;
        const valid = Object.hasOwn(c.parts ?? {}, part);
        if (!all.has(target))
          put(
            target,
            "段落",
            part,
            valid ? "打开对应积木段落" : "请新建段落或更改引用",
            valid ? target : path,
            valid ? undefined : "段落缺失",
          );
        edge(
          path,
          target,
          key === "reward" ? "奖励" : "惩罚",
          path + "." + key,
        );
      }
      for (const key of ["ending", "defeat"] as const) {
        const title = d[key];
        if (!title) continue;
        const target = path + "." + key;
        put(
          target,
          "结局",
          title,
          key === "ending" ? "成功结局" : "失败结局",
          target,
        );
        edge(path, target, key === "ending" ? "完成" : "失败", target);
      }
    });
  });
}

function flow(pack: CardPack, graph: Graph, baseCard: number) {
  const { put, edge, all } = graph;
  const warnings: string[] = [];
  pack.cards.forEach((c, i) => {
    if (baseCard >= 0 && baseCard !== i) return;
    const base = "cards." + i;
    try {
      const rows = outline(pack, base);
      const slots = slotsOf(c);
      const lists = new Map<string, string[]>(),
        children = new Map<string, string[]>(),
        root = new Set<string>();
      for (const row of rows) {
        const b = at(pack, row.at) as Block;
        const kind = ["repeat", "each", "while", "letDo"].includes(b.do)
          ? "循环"
          : b.do === "if"
            ? "条件"
            : b.do === "choose"
              ? "选择"
              : BLOCKS[b.do].group;
        const point = put(
          row.at,
          kind,
          row.text || b.do,
          [row.place, row.refs.join(" · "), b.when ? "前提　" + b.when : ""]
            .filter(Boolean)
            .join("\n"),
          row.at,
          row.off ? "停用" : undefined,
        );
        const list = row.at.slice(0, row.at.lastIndexOf("."));
        if (!lists.has(list)) lists.set(list, []);
        lists.get(list)!.push(point.id);
      }
      for (const list of lists.keys()) {
        let parent = list;
        while (!all.has(parent) && parent.includes("."))
          parent = parent.slice(0, parent.lastIndexOf("."));
        if (!all.has(parent)) root.add(list);
        else {
          if (!children.has(parent)) children.set(parent, []);
          children.get(parent)!.push(list);
        }
      }
      for (const name of Object.keys(c.parts ?? {}))
        root.add(base + ".parts." + name);
      for (const list of root) {
        const key = list.slice(base.length + 1);
        const slot = slots.find((s) => s.path === key);
        put(
          list,
          key.startsWith("parts.") ? "段落" : "时机",
          slot ? [slot.group, slot.label].filter(Boolean).join(" · ") : key,
          c.name,
          list,
        );
        put("end:" + list, "结束", "结束这一段", c.name, list);
      }
      function follow(
        list: string,
        exit: string,
        leave: string,
        stop: string,
        depth = 0,
      ) {
        if (depth > 40) throw Error();
        const seq = lists.get(list) ?? [];
        if (root.has(list)) edge(list, seq[0] ?? exit, "触发");
        seq.forEach((id, n) => {
          const b = at(pack, id) as Block;
          const next = seq[n + 1] ?? exit;
          const nested = children.get(id) ?? [];
          const loop = all.get(id)?.kind === "循环";
          if (b.off) {
            edge(id, next, "停用跳过");
            return;
          }
          if (b.when) edge(id, next, "前提不符");
          if (b.do === "break") {
            edge(id, leave, "跳出");
            return;
          }
          if (b.do === "stop") {
            edge(id, stop, "中止");
            return;
          }
          if (b.do === "call" && typeof b.name === "string") {
            const part = base + ".parts." + b.name;
            if (!all.has(part))
              put(part, "段落", b.name, c.name, id, "段落缺失");
            edge(id, part, "调用");
            edge(id, next, "返回后");
            return;
          }
          for (const path of nested) {
            const field = path.slice(id.length + 1);
            const option = /^options\.(\d+)\./.exec(field);
            const name = option
              ? "选项 " + (+option[1] + 1)
              : (BLOCKS[b.do].fields[field]?.label ?? field);
            const first = lists.get(path)?.[0];
            if (first) edge(id, first, name);
            follow(
              path,
              loop ? id : next,
              loop ? next : leave,
              stop,
              depth + 1,
            );
          }
          if (b.do === "if") {
            if (!nested.includes(id + ".then")) edge(id, next, "成立");
            if (!nested.includes(id + ".else")) edge(id, next, "否则");
            if (b.every) edge(id, next, "累计不足");
          } else if (loop) edge(id, next, "循环结束");
          else if (
            !nested.length ||
            (b.do === "choose" && !nested.includes(id + ".none")) ||
            (b.do === "auction" && nested.length < 2)
          )
            edge(id, next, nested.length ? "无结果" : "继续");
        });
      }
      for (const list of root)
        follow(list, "end:" + list, "end:" + list, "end:" + list);
    } catch {
      warnings.push(c.name);
    }
  });
  return warnings;
}
export function projectGraph(pack: CardPack, mode: Diagram, card: number) {
  const graph = build();
  let message = "";
  try {
    if (mode === "技能流程") {
      const warnings = flow(pack, graph, card);
      if (warnings.length)
        message =
          "以下卡片的流程可能不完整，请检查积木格式　" + warnings.join("、");
    } else if (mode === "剧情分支") stories(pack, graph);
    else needs(pack, graph);
  } catch {
    message = "部分内容无法整理，请先在「检查」里核对草稿格式。";
  }
  return { nodes: graph.all, message };
}
