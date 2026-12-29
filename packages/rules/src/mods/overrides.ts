/** Public, bounded rules. Conditions read only facts, never the value of another rule. */
import type { ModuleDef } from "./compile.ts";
import type { PaySwap } from "../fan/swaps.ts";
import type { GameState } from "../types.ts";
import type { EntityInstance } from "./entities.ts";
import type { BlockDef } from "./blocks.ts";
import { PackError } from "./formula.ts";

export const ruleKeys = {
  move: ["城市移动基础源石", 0, 9, 3],
  price: ["允许建设的最高标价", 0, 999, 999],
  capacity: ["普通城市格位数", 1, 12, 12],
  harvest: ["每回合采集次数", 0, 3, 1],
  hand: ["回合初普通角色手牌上限", 1, 99, 99],
  main: ["每轮主要行动次数", 1, 4, 1],
  control: ["城市基础控制力", 0, 9, 2],
  finish: ["回合末即时分终局线", 0, 999, 0],
  cut: ["建设金券减免", 0, 20, 0],
  replace: ["每份异铁可用几张金券替代", 0, 9, 0],
  commandCash: ["自定义行动金券费用", 0, 999, 1],
  unitAP: ["实体行动力上限", 0, 999, 3],
  unitAttack: ["实体攻击力", 0, 999, 2],
  unitRange: ["实体射程", 0, 12, 1],
  unitStep: ["实体区域移动费用", 0, 99, 1],
} as const;
export const modes = {
  set: "设为",
  add: "增减",
  mul: "乘以",
  div: "除以",
  min: "至少",
  max: "至多",
};
export type RuleKey = keyof typeof ruleKeys;
export type OverrideDef = {
  key: RuleKey;
  priority: number;
  mode: keyof typeof modes;
  value: number;
  group?: string;
  source?: string;
  seat?: number;
  from?: number;
  through?: number;
  region?: string;
  type?: string;
  gear?: string;
  faction?: string;
  flag?: string;
};
export type RuleSource = OverrideDef & {
  module: string;
  index: number;
  enabledThrough?: number;
};
type Position = Partial<
  Pick<GameState, "modRules" | "round" | "board" | "modEntities">
> & {
  players?: { id: string; city: string | null }[];
};
type Context = { owner?: string; unit?: EntityInstance; region?: string };
const identifier = (v: unknown) =>
  typeof v === "string" && /^[-_\p{L}\p{N}]{1,24}$/u.test(v);
const int = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
export function limits(
  key: RuleKey,
  mode: OverrideDef["mode"],
): [number, number] {
  const [, min, max] = ruleKeys[key];
  return mode === "div"
    ? [1, 99]
    : mode === "mul"
      ? [0, 99]
      : [mode === "add" ? -max : min, max];
}
export function checkOverrides(
  def: ModuleDef,
  base: string,
  say: (at: string, message: string) => void,
) {
  const rules = def.overrides;
  if (!Array.isArray(rules) || rules.length > 16)
    return say(base + ".overrides", "每个模块最多 16 条覆盖");
  rules.forEach((v, i) => {
    const here = base + ".overrides." + i;
    if (
      !v ||
      typeof v !== "object" ||
      Array.isArray(v) ||
      Object.keys(v).some(
        (k) =>
          ![
            "key",
            "priority",
            "mode",
            "value",
            "group",
            "source",
            "seat",
            "from",
            "through",
            "region",
            "type",
            "gear",
            "faction",
            "flag",
          ].includes(k),
      ) ||
      typeof v.key !== "string" ||
      !Object.hasOwn(ruleKeys, v.key) ||
      typeof v.mode !== "string" ||
      !Object.hasOwn(modes, v.mode)
    )
      return say(here, "规则类型、运算或字段无效");
    if (!int(v.priority, -99, 99))
      say(here + ".priority", "优先级应为 -99～99 的整数");
    if (v.group !== undefined && (!identifier(v.group) || v.group.length > 20))
      say(here + ".group", "互斥组限 1～20 位文字、数字、短横线或下划线");
    for (const k of ["source", "region", "faction"] as const) {
      const s = v[k];
      if (
        s !== undefined &&
        (typeof s !== "string" ||
          !s.trim() ||
          s.length > 60 ||
          /[\x00-\x1f]/.test(s))
      )
        say(here + "." + k, "请填写 1～60 字");
    }
    if (v.flag !== undefined && !identifier(v.flag))
      say(here + ".flag", "开关名称请用 1～24 个文字、数字、下划线或短横线");
    if (v.seat !== undefined && !int(v.seat, 1, 6))
      say(here + ".seat", "座位范围为 1～6");
    if (
      (v.from !== undefined && !int(v.from, 1, 999)) ||
      (v.through !== undefined && !int(v.through, v.from ?? 1, 999))
    )
      say(here + ".through", "生效回合范围为 1～999，结束不能早于开始");
    if (
      v.key === "finish" &&
      (v.seat !== undefined ||
        v.region !== undefined ||
        v.type !== undefined ||
        v.gear !== undefined ||
        v.faction !== undefined)
    )
      say(here, "终局线仅支持全桌条件");
    if (
      v.type !== undefined &&
      (!identifier(v.type) ||
        !Array.isArray(def.entities) ||
        !def.entities.some((d) => d?.id === v.type))
    )
      say(here + ".type", "请选择本模块的实体模板");
    if (
      v.gear !== undefined &&
      (!identifier(v.gear) ||
        !Array.isArray(def.entities) ||
        !def.entities.some(
          (d) =>
            (!v.type || d?.id === v.type) &&
            Array.isArray(d?.tactics?.gear) &&
            d.tactics.gear.some((g) => g?.name === v.gear),
        ))
    )
      say(here + ".gear", "请选择本模块对应模板已定义的装备");
    const [lo, hi] = limits(v.key, v.mode);
    if (!int(v.value, lo, hi))
      say(here + ".value", "请填写 " + lo + "～" + hi + " 的整数");
  });
}
export function orderRules(sources: RuleSource[]) {
  return sources
    .slice()
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        (a.module === b.module
          ? a.index - b.index
          : a.module < b.module
            ? -1
            : 1),
    );
}
function inactive(s: Position, v: RuleSource, c: Context) {
  const round = s.round ?? 1;
  if (round < (v.from ?? 1)) return "尚未生效";
  if (v.through !== undefined && round > v.through) return "已到期";
  if (v.flag && (v.enabledThrough ?? 0) < round)
    return v.flag + " 未开启或已到期";
  const owner = c.owner ?? c.unit?.owner;
  if (v.seat && (!owner || s.players?.[v.seat - 1]?.id !== owner))
    return "座位不符";
  if (v.region) {
    const site = c.unit?.site ?? s.players?.find((p) => p.id === owner)?.city;
    const region =
      c.region ??
      s.board?.nodes.find((n) => n.id === site)?.region ??
      s.board?.roads.find((r) => r.id === site)?.region;
    if (region !== v.region) return "区域不符";
  }
  if (v.type || v.gear || v.faction) {
    const applies = (e: EntityInstance) =>
      ((!v.type && !v.gear) || e.module === v.module) &&
      (!v.type || v.type === e.type) &&
      (!v.faction || e.faction === v.faction) &&
      (!v.gear || v.gear === e.duty?.equipped);
    if (
      c.unit
        ? !applies(c.unit)
        : !owner || !s.modEntities?.some((e) => e.owner === owner && applies(e))
    )
      return "没有符合条件的实体或装备";
  }
  return "";
}
export function describeRule(
  s: Position,
  key: RuleKey,
  base: number,
  c: Context = {},
) {
  const rows: {
    source: RuleSource;
    reason: string;
    before?: number;
    after?: number;
  }[] = [];
  const groups = new Set<string>();
  const [, min, max] = ruleKeys[key];
  const used = new Set<string>();
  for (const v of s.modRules ?? []) {
    if (v.key !== key) continue;
    const reason =
      inactive(s, v, c) ||
      (v.group && groups.has(v.group)
        ? "互斥组已占用"
        : ["set", "min", "max"].includes(v.mode) && used.has(v.mode)
          ? "已有更高优先的同类限制"
          : "");
    rows.push({ source: v, reason });
    if (reason) continue;
    used.add(v.mode);
    if (v.group) groups.add(v.group);
  }
  if (!used.size) return { base, rows, result: base };
  let value = Number.isFinite(base) ? base : max;
  const order = { set: 0, add: 1, mul: 2, div: 3, min: 4, max: 4 };
  // Resolve conflicting bounds by source priority before applying either bound.
  const bounds = rows.filter(
    (r) => !r.reason && ["min", "max"].includes(r.source.mode),
  );
  if (bounds.length === 2) {
    const [a, b] = bounds;
    if (
      a.source.mode === "min"
        ? a.source.value > b.source.value
        : a.source.value < b.source.value
    )
      b.reason = "上下限冲突，按较高优先级";
  }
  rows.sort((a, b) => order[a.source.mode] - order[b.source.mode]);
  for (const row of rows) {
    if (row.reason) continue;
    const { value: n, mode } = row.source;
    row.before = value;
    switch (mode) {
      case "set":
        value = n;
        break;
      case "add":
        value += n;
        break;
      case "mul":
        value = Math.max(-1e9, Math.min(1e9, value * n));
        break;
      case "div":
        value = Math.floor(value / n);
        break;
      case "min":
        value = Math.max(n, value);
        break;
      case "max":
        value = Math.min(n, value);
        break;
    }
    row.after = value;
  }
  return { base, rows, result: Math.max(min, Math.min(max, value)) };
}
export function override(
  s: Position,
  key: RuleKey,
  base: number,
  owner?: string,
  unit?: EntityInstance,
  region?: string,
) {
  return s.modRules?.length
    ? describeRule(s, key, base, { owner, unit, region }).result
    : base;
}
export const modifierBlocks: Record<string, BlockDef> = {
  ruleSwitch: {
    label: "启停动态规则",
    group: "记录",
    layer: 2,
    say: "[mode] 规则 [flag] · [rounds] 回合",
    fields: {
      flag: { type: "name", label: "开关名称" },
      mode: {
        type: "enum",
        label: "操作",
        options: [
          ["on", "开启"],
          ["off", "关闭"],
        ],
        start: "on",
      },
      rounds: {
        type: "num",
        label: "持续回合",
        start: 1,
        optional: true,
        hint: "含当前回合，留空持续到手动关闭或规则到期",
      },
    },
    run: (r, b) => {
      const s = r.ctx.state;
      if (
        !s.modRules?.some(
          (v) => v.module === r.env.module && v.flag && v.flag === b.flag,
        )
      )
        throw new PackError("请先给本模块的规则设置对应开关");
      const length =
        b.mode === "off" ||
        b.rounds === undefined ||
        b.rounds === "" ||
        b.rounds === null
          ? undefined
          : r.val(b.rounds);
      if (
        length !== undefined &&
        (typeof length !== "number" || !int(length, 1, 999))
      )
        throw new PackError("持续回合数应为 1～999");
      const enabledThrough =
        b.mode === "off"
          ? 0
          : length === undefined
            ? Number.MAX_SAFE_INTEGER
            : s.round + length - 1;
      s.modRules = s.modRules.map((v) =>
        v.module === r.env.module && v.flag === b.flag
          ? { ...v, enabledThrough }
          : v,
      );
      r.ctx.api.log(
        s,
        r.ctx.id,
        "规则「" +
          b.flag +
          "」" +
          (b.mode === "off"
            ? "关闭"
            : length === undefined
              ? "开启"
              : "开启至第 " + enabledThrough + " 回合"),
      );
    },
  },
};
export function substitute(s: Position, owner: string): PaySwap[] {
  const rate = override(s, "replace", 0, owner);
  return rate
    ? [
        {
          owner,
          index: -2,
          source: "工坊 · 金券代异铁",
          pay: { cash: rate },
          for: { iron: 1 },
          most: 12,
        },
      ]
    : [];
}
