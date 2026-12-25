/** What differs between two states of a pack, in the words of the desk. */
import { bareFace } from "../../../../packages/shared/face-text.ts";
import { MOMENTS } from "../../../../packages/rules/src/mods/compile.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { ruleDifferences } from "../../../../packages/rules/src/scenario.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import { kindName, slotsOf, at } from "./model.ts";
import { describe, explainField, nameParts, plain } from "./words.ts";

export type Difference = { label: string; from: string[]; to: string[] };
export type Change = {
  id: string;
  name: string;
  what: "new" | "gone" | "changed";
  lines: Difference[];
};
const LABELS: Record<string, string> = {
  name: "名字",
  author: "作者",
  note: "说明",
  strategyText: "策略文字",
  tacticText: "计谋文字",
  text: "文字",
  description: "牌面文字",
  color: "颜色",
  cost: "造价",
  cashCost: "金券造价",
  points: "分数",
  copies: "张数",
  unique: "每座城市一张",
  level: "等级",
  score: "得分",
  shape: "图形",
  image: "图片",
  back: "背面",
  avatar: "头像",
  bust: "半身像",
  art: "插画图片",
  figure: "剪影",
  tint: "底色",
  sub: "小字",
  story: "小故事",
  badge: "角标",
  mark: "大字",
  plain: "不用图标",
  align: "文字位置",
  ink: "剪影颜色",
  fit: "图片位置",
  zoom: "放大",
  flip: "左右翻转",
  strategy: "策略写法",
  tactic: "计谋写法",
  a: "A 面文字",
  b: "B 面文字",
  label: "名字",
  when: "条件",
  timing: "行动类型",
  uses: "来自哪次抉择",
  how: "做法",
  laps: "几轮",
  pass: "可以停手",
  join: "谁能参加",
  times: "几次",
  once: "只做一次",
  cap: "标记上限",
  status: "留场显示",
  start: "开始",
  max: "最多",
  rate: "计分",
  limit: "上限",
  price: "会变的造价",
  gain: "获得",
  amount: "数量",
  resource: "资源",
  tier: "区域",
  sign: "棋子上的字",
  marker: "用掉玩家标记",
  neutral: "不属于任何人",
  weight: "算几个影响力",
  offered: "可以改用它",
  only: "只能用它",
  free: "免路费",
  safe: "对手动不了",
  fixed: "不能移动",
  regionBonus: "区块加成",
  regionPoints: "区块加分",
  ground: "地面",
  around: "四周",
  grain: "地面边界",
  edge: "边缘形状",
  decor: "自动摆元素",
  grows: "自动摆哪些",
  scatter: "自动摆的位置",
  props: "地形元素",
  view: "地图大小",
  influence: "移除影响力",
  subsidy: "建设补贴",
  who: "谁可以",
  toOwner: "付出的归自己",
  most: "最多几次",
  seats: "人数",
  count: "队数",
  at: "时机",
  canStrategy: "策略条件",
  canTactic: "计谋条件",
};
const GROUPS: Record<string, string> = {
  roles: "角色牌",
  facilities: "设施",
  patterns: "城市样式",
  company: "企业",
  expert: "企业家",
  dilemmas: "抉择",
  actions: "行动",
  scores: "计分",
  swaps: "付款代替",
  zones: "记录",
  pieces: "特殊影响力",
  plans: "图纸",
  stack: "叠建",
  formulas: "式子",
  parts: "段落",
  lasting: "留场",
  face: "牌面",
  print: "印刷文字",
  moments: "时机",
  events: "探索事件",
  awards: "授勋",
  maps: "地图",
  phases: "新阶段",
  harvest: "采集次数",
  teams: "组队",
  goods: "资源",
  end: "提前结束",
  goal: "共同目标",
  options: "选项",
  decks: "专属牌堆",
};
const WORDS: Record<string, string> = {
  red: "红",
  yellow: "黄",
  blue: "蓝",
  green: "绿",
  wild: "彩色",
  left: "靠左",
  center: "居中",
  main: "主要行动",
  quick: "快速行动",
  free: "自由行动",
  opponent: "对手",
  self: "自己",
  any: "所有人",
  turns: "每人轮流",
  once: "只做一次",
  true: "是",
  false: "否",
  ...MOMENTS,
};
const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const WHOLE = ["shape", "nodes", "roads", "regions", "seats", "names"];

/** Everything a card says and does, each under the place it is found at. */
export function facts(
  def: ModuleDef,
  pictures: Record<string, string> = {},
): Map<string, { label: string; lines: string[] }> {
  const out = new Map<string, { label: string; lines: string[] }>();
  nameParts(def);
  const slots = slotsOf(def).filter((s) => at(def, s.path) !== undefined);
  for (const s of slots)
    out.set(s.path, {
      label: [s.group, s.label].filter(Boolean).join(" · "),
      lines: describe(at(def, s.path), s.path).map(
        (l) => "　".repeat(l.depth) + l.text,
      ),
    });
  const written = new Set(slots.map((s) => s.path));
  const add = (path: string, trail: string[], key: string, text: string) =>
    out.set(path, {
      label: [...trail, LABELS[key] ?? key].join(" · "),
      lines: [text],
    });
  const walk = (v: unknown, path: string, trail: string[], key: string) => {
    if (written.has(path) || v === undefined || key === "id") return;
    if (path === "kind" || path === "scenario.rules") return;
    if (WHOLE.includes(key))
      return add(
        path,
        trail,
        key,
        Array.isArray(v) ? JSON.stringify(v) : `${v}`,
      );
    if (["cost", "gain", "goods", "pay", "for"].includes(key) && isRecord(v))
      return add(
        path,
        trail,
        key,
        Object.entries(v)
          .filter(([, n]) => n)
          .map(
            ([k, n]) =>
              `${k === "basic" ? "任意基础资源" : (RESOURCE_NAMES[k as "rock"] ?? k)} ${n}`,
          )
          .join("、") || "无",
      );
    if (Array.isArray(v))
      return v.forEach((x, i) =>
        walk(
          x,
          `${path}.${i}`,
          isRecord(x) && v.length > 1
            ? [...trail, String(x.name || x.label || `第 ${i + 1} 项`)]
            : trail,
          "",
        ),
      );
    if (isRecord(v)) {
      for (const [k, x] of Object.entries(v))
        walk(
          x,
          path ? `${path}.${k}` : k,
          (Array.isArray(x) || isRecord(x)) && !WHOLE.includes(k)
            ? k in GROUPS && !["roles", "facilities", "patterns"].includes(k)
              ? [...trail, GROUPS[k]]
              : ["zones", "formulas", "pieces"].includes(key)
                ? [...trail, k]
                : trail
            : trail,
          k,
        );
      return;
    }
    if (["image", "back", "avatar", "bust", "art"].includes(key)) {
      // A face drawn from the text changes with it.
      if (!v || String(v).startsWith("auto-")) return;
      // Only whether it is another picture; the name says nothing.
      return add(path, trail, key, pictures[String(v)] ?? String(v));
    }
    add(
      path,
      trail,
      key,
      ["when", "cap", "limit", "canStrategy", "canTactic"].includes(key)
        ? explainField(v)
        : (WORDS[String(v)] ?? plain(v)),
    );
  };
  walk(def, "", [], "");
  for (const r of ruleDifferences(def.scenario?.rules))
    out.set(`scenario.rules.${r.label}`, { label: r.label, lines: [r.to] });
  return out;
}
const shown = (lines: string[] | undefined, label: string) =>
  !lines
    ? []
    : /图片$|头像$|半身像$|背面$|图形$|nodes$|roads$|regions$/.test(label)
      ? ["换过了"]
      : lines;
export function compareCards(
  before: ModuleDef,
  after: ModuleDef,
  images: [Record<string, string>, Record<string, string>] = [{}, {}],
): Difference[] {
  const [a, b] = [facts(before, images[0]), facts(after, images[1])];
  const out: Difference[] = [];
  for (const path of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(path), b.get(path)];
    if (x?.lines.join("\n") === y?.lines.join("\n")) continue;
    const label = (y ?? x)!.label
      .replace(/ · nodes$/, " · 资源点")
      .replace(/ · roads$/, " · 航道")
      .replace(/ · regions$/, " · 区块");
    // Only the lines that differ; the others would hide them.
    const from = shown(x?.lines, label);
    const to = shown(y?.lines, label);
    if (label !== (y ?? x)!.label || from[0] === "换过了" || to[0] === "换过了")
      out.push({
        label,
        from: [],
        to: [x && y ? "换过了" : y ? "加上了" : "去掉了"],
      });
    else {
      let [left, right] = apart(from, to);
      if (/\.print\.\w+$/.test(path)) {
        // Sizes and colours are seen on the card, not read here.
        const words = (list: string[]) => list.map(bareFace);
        [left, right] = apart(words(left), words(right));
        if (!left.length && !right.length) right = ["换了排版"];
      }
      // Something changed that the words do not show, such as a condition.
      const same = (d: Difference) =>
        d.label === label && `${d.from}|${d.to}` === `${left}|${right}`;
      // A card and its only face carry one name.
      if (!out.some(same)) out.push({ label, from: left, to: right });
    }
  }
  return out;
}
/** Two lists of lines without what they have in common, in order. */
export function apart(a: string[], b: string[]): [string[], string[]] {
  const best = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      best[i][j] =
        a[i] === b[j]
          ? best[i + 1][j + 1] + 1
          : Math.max(best[i + 1][j], best[i][j + 1]);
  const [left, right]: [string[], string[]] = [[], []];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length)
    if (i < a.length && j < b.length && a[i] === b[j]) (i++, j++);
    else if (
      j >= b.length ||
      (i < a.length && best[i + 1][j] >= best[i][j + 1])
    )
      left.push(a[i++]);
    else right.push(b[j++]);
  return [left, right];
}
export function comparePacks(before: CardPack, after: CardPack): Change[] {
  const out: Change[] = [];
  const lines: Difference[] = (["name", "author", "note"] as const)
    .filter((key) => (before[key] ?? "") !== (after[key] ?? ""))
    .map((key) => ({
      label: key === "name" ? "卡包名字" : LABELS[key],
      from: before[key] ? [before[key]] : [],
      to: after[key] ? [after[key]] : [],
    }));
  if (lines.length)
    out.push({ id: "", name: "卡包信息", what: "changed", lines });
  for (const c of after.cards) {
    const old = before.cards.find((v) => v.id === c.id && v.kind === c.kind);
    if (!old) {
      out.push({ id: c.id, name: titled(c), what: "new", lines: [] });
      continue;
    }
    const found = compareCards(old, c, [before.images, after.images]);
    if (found.length)
      out.push({ id: c.id, name: titled(c), what: "changed", lines: found });
  }
  for (const c of before.cards)
    if (!after.cards.some((v) => v.id === c.id && v.kind === c.kind))
      out.push({ id: c.id, name: titled(c), what: "gone", lines: [] });
  return out;
}
const titled = (c: ModuleDef) => `${kindName(c.kind)}「${c.name}」`;
/** One line for a list: 改了 2 项、新增 1 项. */
export function summary(list: readonly Change[]) {
  const count = (what: Change["what"]) =>
    list.filter((c) => c.what === what).length;
  return (
    [
      ["changed", "改了"],
      ["new", "新增"],
      ["gone", "删了"],
    ] as const
  )
    .flatMap(([what, word]) =>
      count(what) ? [`${word} ${count(what)} 项`] : [],
    )
    .join("、");
}
