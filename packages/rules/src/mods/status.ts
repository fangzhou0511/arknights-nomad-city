/** Public effects owned by one enabled module. A dot in the storage key keeps
 * authored zone names separate, even when their labels happen to coincide. */
import type { GameState, Player, Step } from "../types.ts";
import type { FanModule } from "../fan/types.ts";
import type { Block, BlockDef, Run } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import { PackError } from "./formula.ts";
import { describeChange, tracing } from "./trace.ts";

export const statusHosts = {
  player: "玩家",
  role: "公开角色",
  facility: "设施格",
  company: "合作企业",
  region: "地图区块",
  piece: "特殊影响力格",
} as const;
export type StatusDef = {
  name: string;
  icon?: string;
  color?: string;
  description?: string;
  host?: keyof typeof statusHosts;
  /** 0 persists until removed. The round of application counts. */
  duration?: number;
  cap?: number;
  mode?: "refresh" | "stack" | "both";
  dispel?: boolean;
  /** Names of parts in the defining module. */
  gain?: string;
  tick?: string;
  lost?: string;
};
type StatusCell = {
  name: string;
  host: string;
  bound: string;
  source: string;
  stacks: number;
  remaining: number;
  checked: number;
};
const KEY = "status.cells";
const whole = (v: unknown, low: number, high: number) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= low && v <= high;
export const statusName = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[\p{L}\p{N}_-]{1,24}$/u.test(v) &&
  v !== "__proto__";
const hooks = ["gain", "tick", "lost"] as const;

export function checkStatuses(
  def: ModuleDef,
  base: string,
  say: (at: string, text: string) => void,
) {
  if (def.statuses === undefined) return;
  if (!Array.isArray(def.statuses) || def.statuses.length > 24)
    return say(base + ".statuses", "一张卡最多定义 24 种状态");
  const seen = new Set<string>();
  for (const [i, d] of def.statuses.entries()) {
    const at = base + ".statuses." + i;
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      say(at, "状态定义不完整");
      continue;
    }
    for (const key of Object.keys(d))
      if (
        ![
          "name",
          "icon",
          "color",
          "description",
          "host",
          "duration",
          "cap",
          "mode",
          "dispel",
          ...hooks,
        ].includes(key)
      )
        say(at + "." + key, "未知状态选项");
    if (!statusName(d.name) || seen.has(d.name))
      say(
        at + ".name",
        "状态名应为 1～24 个文字、数字、下划线或短横线，不能重复",
      );
    seen.add(d.name);
    if (
      d.host !== undefined &&
      (typeof d.host !== "string" || !Object.hasOwn(statusHosts, d.host))
    )
      say(at + ".host", "未知状态目标");
    if (d.cap !== undefined && !whole(d.cap, 1, 999))
      say(at + ".cap", "状态上限为 1～999 层");
    if (d.duration !== undefined && !whole(d.duration, 0, 99))
      say(at + ".duration", "持续回合数应为 0～99，0 表示不限回合");
    if (d.mode !== undefined && !["refresh", "stack", "both"].includes(d.mode))
      say(at + ".mode", "请选择重复获得方式");
    if (d.dispel !== undefined && typeof d.dispel !== "boolean")
      say(at + ".dispel", "能否驱散应为开关");
    if (
      d.icon !== undefined &&
      (typeof d.icon !== "string" || [...d.icon].length > 4)
    )
      say(at + ".icon", "状态图标最多 4 个字符");
    if (
      d.color !== undefined &&
      (typeof d.color !== "string" || !/^#[a-f\d]{6}$/i.test(d.color))
    )
      say(at + ".color", "请选择颜色");
    if (
      d.description !== undefined &&
      (typeof d.description !== "string" || d.description.length > 160)
    )
      say(at + ".description", "状态说明最多 160 字");
    for (const key of hooks) {
      const part = d[key];
      if (
        part !== undefined &&
        (typeof part !== "string" || !Object.hasOwn(def.parts ?? {}, part))
      )
        say(at + "." + key, "没有对应的状态响应段落");
    }
  }
}

function cells(notes: Record<string, unknown> | undefined): StatusCell[] {
  const v = notes?.[KEY];
  return Array.isArray(v) ? v : [];
}
const stored = (p: Player, module: string) => cells(p.fanState?.[module]);
function save(p: Player, module: string, v: StatusCell[]) {
  if (!v.length) {
    if (p.fanState?.[module]) delete p.fanState[module][KEY];
    return;
  }
  ((p.fanState ??= {})[module] ??= {})[KEY] = v;
}
const declared = (s: GameState, module: string, name: string) =>
  s.statusSources
    ?.find((m) => m.id === module)
    ?.statuses.find((d) => d.name === name);

/** Use public identifiers only. Never put a hand card or covered role into a public marker. */
function binding(s: GameState, p: Player, d: StatusDef, host: string) {
  switch (d.host ?? "player") {
    case "player":
      return host === "" ? p.id : undefined;
    case "role":
      return host &&
        ((p.selected === host && p.revealed) ||
          p.persistent.some((r) => r.roleId === host) ||
          p.discard.includes(host) ||
          p.played?.some((r) => r.role === host))
        ? host
        : undefined;
    case "facility":
      return Object.hasOwn(p.built, host) ? p.built[host]?.cardId : undefined;
    case "region":
      return s.board.nodes.some((n) => n.region === host) ? host : undefined;
    case "company":
      return s.activeEnterprises.includes(host) ? host : undefined;
    case "piece":
      return s.pieces?.[host]?.by === p.id ? s.pieces[host].kind : undefined;
  }
}
function valid(s: GameState, p: Player, d: StatusDef, v: StatusCell) {
  return binding(s, p, d, v.host) === v.bound;
}
export function statusStacks(
  s: GameState,
  module: string,
  playerId: string,
  name: string,
  host = "",
) {
  const d = declared(s, module, name);
  const p = s.players.find((v) => v.id === playerId);
  if (!d || !p) return 0;
  return (
    stored(p, module).find(
      (v) => v.name === name && v.host === host && valid(s, p, d, v),
    )?.stacks ?? 0
  );
}
type Hook = (typeof hooks)[number];
function response(
  module: string,
  actor: string,
  d: StatusDef,
  v: StatusCell,
  hook: Hook,
): Step[] {
  const part = d[hook];
  if (!part) return [];
  const event = {
    param: v.stacks,
    statusHost: v.host,
    statusName: v.name,
    statusSource: v.source,
  };
  const steps: Step[] = [
    {
      kind: "fan:" + module + ":run",
      actor,
      data: { f: [{ p: "parts." + part, i: 0 }], v: event },
    },
  ];
  // A tick cannot directly schedule another round. Gain and loss can call each other.
  if (hook !== "tick")
    steps.push({
      kind: "fan:" + module + ":status-over",
      actor,
      data: { name: d.name, hook },
    });
  return steps;
}
function repeating(s: GameState, module: string, d: StatusDef, hook: Hook) {
  return s.queue.some(
    (q) =>
      q.kind === "fan:" + module + ":status-over" &&
      q.data?.name === d.name &&
      q.data?.hook === hook,
  );
}

function edit(r: Run, b: Block, remove: boolean) {
  const { state: s, id } = r.ctx;
  const module = r.env.module;
  const d = declared(s, module, String(b.name));
  if (!d) throw new PackError("没有定义这个状态");
  if (remove && d.dispel === false)
    throw new PackError("「" + d.name + "」不能被驱散");
  const actor = r.who(b.who);
  const p = s.players.find((v) => v.id === actor)!;
  const host =
    b.host === undefined || b.host === null || b.host === ""
      ? ""
      : String(r.val(b.host));
  const bound = binding(s, p, d, host);
  if (bound === undefined)
    throw new PackError(
      "请核对状态的目标玩家和" + statusHosts[d.host ?? "player"] + "编号",
    );
  const list = stored(p, module);
  const old = list.find((v) => v.name === d.name && v.host === host);
  const keep = list.filter((v) => v !== old);
  const active = old && valid(s, p, d, old) ? old : undefined;
  const hook = remove ? "lost" : "gain";
  if (repeating(s, module, d, hook))
    throw new PackError("状态响应循环，已停止重复触发「" + d.name + "」");
  if (remove && !active) return;
  let next: StatusCell;
  if (remove) {
    next = active!;
  } else {
    const n =
      b.count === undefined || b.count === null || b.count === ""
        ? 1
        : r.val(b.count);
    if (!whole(n, 1, 999)) throw new PackError("状态层数需要 1～999 的整数");
    if (keep.length >= 96)
      throw new PackError("每位玩家在这张卡上最多同时持有 96 项状态");
    const allowed = d.cap ?? 1;
    const mode = d.mode ?? "both";
    const stacks =
      active && mode === "refresh"
        ? active.stacks
        : Math.min(allowed, (active?.stacks ?? 0) + n);
    const refresh = !active || mode !== "stack";
    if (active && !refresh && active.stacks === stacks) return;
    next = {
      name: d.name,
      host,
      bound,
      source: id,
      stacks,
      remaining: refresh ? (d.duration ?? 0) : active!.remaining,
      checked: refresh ? s.round : active!.checked,
    };
    keep.push(next);
  }
  save(p, module, keep);
  if (tracing())
    describeChange(
      p.name +
        " · " +
        d.name +
        " · " +
        (remove ? "已驱散" : next.stacks + " 层"),
    );
  return response(module, actor, d, next, hook);
}
/** An explicit cost can spend a layer even when the status cannot be dispelled. */
export function consumeStack(
  s: GameState,
  module: string,
  playerId: string,
  name: string,
): Step[] {
  const d = declared(s, module, name),
    p = s.players.find((v) => v.id === playerId);
  if (!p || !d || (d.host ?? "player") !== "player") return [];
  const list = stored(p, module);
  const v = list.find((c) => c.name === name && c.host === "");
  if (!v) return [];
  if (v.stacks > 1) {
    v.stacks--;
    return [];
  }
  save(
    p,
    module,
    list.filter((c) => c !== v),
  );
  return repeating(s, module, d, "lost")
    ? []
    : response(module, p.id, d, v, "lost");
}

/** Only called after a real round change. Duplicate notifications are harmless. */
export function statusRound(s: GameState): Step[] {
  const steps: Step[] = [];
  for (const { id: module, statuses } of s.statusSources ?? [])
    for (const p of s.players) {
      const list = stored(p, module);
      if (!list.length) continue;
      const keep: StatusCell[] = [];
      for (const v of list) {
        const d = statuses.find((x) => x.name === v.name);
        if (!d) continue;
        if (s.round <= v.checked) {
          keep.push(v);
          continue;
        }
        const elapsed = s.round - v.checked;
        if (!valid(s, p, d, v) || (v.remaining > 0 && v.remaining <= elapsed)) {
          steps.push(...response(module, p.id, d, v, "lost"));
          continue;
        }
        v.checked = s.round;
        if (v.remaining) v.remaining -= elapsed;
        keep.push(v);
        steps.push(...response(module, p.id, d, v, "tick"));
      }
      save(p, module, keep);
    }
  return steps;
}

export function statusLabels(
  module: FanModule | undefined,
  notes: Record<string, unknown>,
) {
  return cells(notes).flatMap((v) => {
    const d = module?.statuses?.find((x) => x.name === v.name);
    if (!d) return [];
    return [
      {
        label:
          (d.icon ? d.icon + " " : "") +
          v.name +
          (v.host ? " · " + v.host : ""),
        value:
          v.stacks +
          " 层" +
          (v.remaining ? " · 剩 " + v.remaining + " 回合" : ""),
        note: [d.description, d.dispel === false ? "不可驱散" : "可驱散"]
          .filter(Boolean)
          .join(" · "),
        ...(d.color ? { color: d.color } : {}),
        items: [] as unknown[],
      },
    ];
  });
}

/** The bench can prepare a player status without running any gain callbacks. */
export function setTrialStatus(
  s: GameState,
  module: string,
  p: Player,
  d: StatusDef,
  n: number,
) {
  if ((d.host ?? "player") !== "player" || !whole(n, 0, d.cap ?? 1))
    throw Error("状态不适用于这个玩家");
  const keep = stored(p, module).filter((v) => v.name !== d.name);
  if (n)
    keep.push({
      name: d.name,
      host: "",
      bound: p.id,
      source: p.id,
      stacks: n,
      remaining: d.duration ?? 0,
      checked: s.round,
    });
  save(p, module, keep);
}

const commonFields: BlockDef["fields"] = {
  name: { type: "name", label: "状态名" },
  who: { type: "who", label: "谁", optional: true },
  host: {
    type: "value",
    label: "目标编号",
    optional: true,
    hint: "玩家状态留空。其他状态填式子，例如设施格 0 或区块 'A'。",
  },
};
export const statusBlocks: Record<string, BlockDef> = {
  addStatus: {
    label: "获得状态",
    group: "记录",
    layer: 2,
    say: "[who]获得「[name]」[count] 层",
    fields: {
      ...commonFields,
      count: { type: "num", label: "层数", start: 1 },
    },
    run: (r, b) => edit(r, b, false),
  },
  dispelStatus: {
    label: "驱散状态",
    group: "记录",
    layer: 2,
    say: "驱散[who]的「[name]」",
    fields: commonFields,
    run: (r, b) => edit(r, b, true),
  },
};
