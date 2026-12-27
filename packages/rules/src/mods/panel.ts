/** Optional, declarative player dashboard. A button can only point to an
 * existing action of its own module. It never contains a command or script. */
import { FACE_THEMES, type FaceTheme } from "./faces.ts";
import type { ModuleDef } from "./compile.ts";
import { RESOURCES, RESOURCE_NAMES } from "../data.ts";
export const panelTypes = {
  text: "说明文字",
  counter: "计数器",
  meter: "进度条",
  cards: "卡牌列表",
  action: "行动按钮",
  quest: "任务进度",
  status: "状态层数",
  entity: "实体列表",
  stage: "当前阶段",
  section: "分区标题",
  hp: "血条",
  skills: "自定义技能栏",
  dialogue: "立绘对白",
} as const;
export type PanelKind = keyof typeof panelTypes;
export type PanelGate = {
  source: string;
  op: "gte" | "lt" | "eq";
  value: number;
};
export function showPanelItem(gate: PanelGate | undefined, value: unknown) {
  if (!gate) return true;
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (gate.op === "eq") return value === gate.value;
  if (gate.op === "gte") return value >= gate.value;
  return gate.op === "lt" && value < gate.value;
}
export const unbound = (kind: PanelKind) =>
  ["text", "section", "dialogue", "skills"].includes(kind);
export const metered = (kind: PanelKind) => kind === "meter" || kind === "hp";
export type PanelItem = {
  span?: number;
  rows?: number;
  boxed?: boolean;
  gate?: PanelGate;
  image?: string;
  type: PanelKind;
  label: string;
  icon?: string;
  source?: string;
  each?: boolean;
  max?: number;
  /** A message can call attention to an instruction without animation. */
  tone?: "notice" | "warning";
};
export type PanelDef = {
  columns?: number;
  portrait?: number;
  landscape?: number;
  backdrop?: string;
  name: string;
  items: PanelItem[];
  icon?: string;
  theme?: FaceTheme;
  dense?: boolean;
  frame?: "line" | "double" | "none";
};
type Source = {
  id: string;
  name: string;
  each?: boolean;
  max?: number;
  private?: boolean;
};
const list = <T>(v: T[] | undefined) => (Array.isArray(v) ? v : []);
export function panelSources(def: ModuleDef, kind: PanelKind): Source[] {
  if (unbound(kind)) return [];
  if (kind === "stage") return [{ id: "stage", name: "当前阶段" }];
  if (kind === "quest")
    return list(def.scenario?.quests)
      .filter((q) => !!q?.id)
      .map((q) => ({
        id: (q.scope === "table" ? "goal:" : "quest:") + q.id,
        name:
          (q.hidden
            ? "个人密令 · "
            : q.scope === "table"
              ? "共同任务 · "
              : "个人任务 · ") + q.name,
        each: q.scope === "player" && !q.hidden,
        private: !!q.hidden,
      }));
  if (kind === "entity")
    return list(def.entities)
      .filter((e) => !!e?.id)
      .map((e) => ({
        id: "entity:" + e.id,
        name: "实体 · " + e.name,
        each: !e.neutral,
      }));
  if (kind === "status")
    return list(def.statuses)
      .filter((d) => !!d?.name)
      .map((d) => ({
        id: "status:" + d.name,
        name: "状态 · " + d.name,
        each: true,
      }));
  if (kind === "action")
    return [
      ...list(def.commands)
        .filter((d) => !!d?.id)
        .map((d) => ({ id: "command:" + d.id, name: "自定义 · " + d.label })),
      ...list(def.scenario?.actions)
        .filter((a) => !!a?.id)
        .map((a) => ({ id: "table:" + a.id, name: "剧本 · " + a.label })),
      ...list(def.expert?.actions)
        .filter((a) => !!a?.id && a.who !== "opponent")
        .map((a) => ({ id: "expert:" + a.id, name: "企业家 · " + a.label })),
    ];
  const decks = list(def.decks)
    .filter((d) => d?.id)
    .map((d) => ({
      id: "deck:" + d.id,
      name: "已持有 · " + d.name,
      each: true,
    }));
  if (kind === "cards")
    return [{ id: "hand", name: "自己的角色手牌" }, ...decks];
  const zones = Object.entries(def.zones ?? {}).flatMap(([id, z]): Source[] => {
    const v = z?.variable;
    if (!v || (metered(kind) && v.type !== "int" && v.type !== "timer"))
      return [];
    return [
      {
        id: "zone:" + id,
        name:
          (z.label || id) +
          (z.see === "self"
            ? "（仅自己）"
            : v.scope === "table"
              ? "（全桌）"
              : ""),
        private: z.see === "self",
        each: v.scope !== "table" && z.see !== "self",
        ...((v.type === "int" || v.type === "timer") && v.max > 0
          ? { max: v.max }
          : {}),
      },
    ];
  });
  return [
    ...zones,
    ...RESOURCES.map((k) => ({
      id: "resource:" + k,
      name: RESOURCE_NAMES[k],
      each: true,
    })),
    ...[...list(def.scenario?.goods), ...list(def.economy?.goods)]
      .filter((g) => !!g?.id)
      .map((g) => ({
        id: "good:" + g.id,
        name: "自定资源 · " + g.name,
        each: true,
        max: g.max,
      })),
    { id: "round", name: "当前回合" },
    { id: "hand", name: "角色手牌张数", each: true },
    ...decks,
  ];
}

export function checkPanel(
  def: ModuleDef,
  base: string,
  say: (at: string, message: string) => void,
  picture?: (value: unknown, at: string) => void,
) {
  const panel = def.panel;
  if (panel === undefined) return;
  const at = base + ".panel";
  const text = (s: unknown, max: number) =>
    typeof s === "string" && !!s.trim() && s.length <= max;
  if (
    !panel ||
    typeof panel !== "object" ||
    Object.keys(panel).some(
      (k) =>
        ![
          "name",
          "items",
          "dense",
          "frame",
          "icon",
          "theme",
          "columns",
          "portrait",
          "landscape",
          "backdrop",
        ].includes(k),
    ) ||
    !text(panel.name, 24)
  )
    return say(at, "面板需要 1～24 字标题和组件列表");
  const size = (n: number | undefined, max: number, key: string) => {
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 1 || n > max))
      say(key, "请输入 1～" + max + " 的整数");
  };
  size(panel.columns, 4, at + ".columns");
  size(panel.portrait, 2, at + ".portrait");
  size(panel.landscape, 4, at + ".landscape");
  if (panel.backdrop !== undefined) picture?.(panel.backdrop, at + ".backdrop");
  if (panel.icon !== undefined && !text(panel.icon, 8))
    say(at + ".icon", "标题图标最多 8 个字符");
  if (panel.dense !== undefined && typeof panel.dense !== "boolean")
    say(at + ".dense", "紧凑布局需要开关");
  if (
    panel.theme !== undefined &&
    (typeof panel.theme !== "string" ||
      !Object.hasOwn(FACE_THEMES, panel.theme))
  )
    say(at + ".theme", "请选择内置主题");
  if (
    panel.frame !== undefined &&
    !["line", "double", "none"].includes(panel.frame)
  )
    say(at + ".frame", "请选择内置边框");
  if (
    !Array.isArray(panel.items) ||
    !panel.items.length ||
    panel.items.length > 12
  )
    return say(at, "面板需要 1～12 个组件");
  panel.items.forEach((v, i) => {
    const here = at + ".items." + i;
    if (
      !v ||
      typeof v !== "object" ||
      !Object.hasOwn(panelTypes, v.type) ||
      Object.keys(v).some(
        (k) =>
          ![
            "type",
            "label",
            "icon",
            "source",
            "each",
            "max",
            "tone",
            "span",
            "rows",
            "boxed",
            "gate",
            "image",
          ].includes(k),
      )
    )
      return say(here, "面板组件类型或字段不支持");
    if (
      v.tone !== undefined &&
      (v.type !== "text" || !["notice", "warning"].includes(v.tone))
    )
      say(here + ".tone", "只有说明文字可设置消息样式");
    const limit = v.type === "text" || v.type === "dialogue" ? 160 : 32;
    size(v.span, 4, here + ".span");
    size(v.rows, 3, here + ".rows");
    if (v.boxed !== undefined && typeof v.boxed !== "boolean")
      say(here + ".boxed", "边框需要开关");
    if (v.image !== undefined) {
      if (v.type !== "dialogue") say(here + ".image", "只有对白可以添加立绘");
      picture?.(v.image, here + ".image");
    }
    if (
      v.type === "skills" &&
      (!Array.isArray(def.commands) || !def.commands.length)
    )
      say(here, "技能栏需要至少一个自定义行动");
    const gate = v.gate;
    if (
      gate !== undefined &&
      (!gate ||
        typeof gate !== "object" ||
        Array.isArray(gate) ||
        Object.keys(gate).some((k) => !["source", "op", "value"].includes(k)) ||
        !panelSources(def, "meter").some(
          (s) => s.id === gate.source && !s.private,
        ) ||
        !["gte", "lt", "eq"].includes(gate.op) ||
        !Number.isSafeInteger(gate.value) ||
        Math.abs(gate.value) > 99999)
    )
      say(
        here + ".gate",
        "显示条件须绑定本卡公开数值，比较值为 -99999～99999 的整数",
      );
    if (!text(v.label, limit))
      say(here + ".label", "请填写 1～" + limit + " 字组件文字");
    if (v.icon !== undefined && !text(v.icon, 8))
      say(here + ".icon", "图标最多 8 个字符");
    const source = panelSources(def, v.type).find((s) => s.id === v.source);
    if (unbound(v.type) ? v.source !== undefined : !source)
      say(here + ".source", "请重新选择本卡的有效数据或行动");
    if (
      v.each !== undefined &&
      (typeof v.each !== "boolean" || (v.each && !source?.each))
    )
      say(here + ".each", "该组件不支持逐人展示");
    if (
      metered(v.type)
        ? typeof v.max !== "number" ||
          !Number.isSafeInteger(v.max) ||
          v.max < 1 ||
          v.max > 99999
        : v.max !== undefined
    )
      say(here + ".max", "仅进度条与血条需要上限，范围为 1～99999");
  });
}
