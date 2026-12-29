/** Only takes one seat's projection. Returns a legal command by reference;
 * never interprets a formula, probes the queue or simulates hidden actions. */
import type {
  Command,
  LegalAction,
  PlayerView,
  Reward,
  Resource,
} from "../types.ts";
import type { ModuleDef } from "./compile.ts";
import { routes } from "./march.ts";

export const behaviorKinds = {
  custom: "本卡自定义行动",
  strike: "实体攻击",
  move: "战术移动",
  main: "主要行动",
  quick: "快速行动",
  role: "使用角色",
  special: "城市样式",
  end: "结束行动",
};
export const preferences = {
  any: "按种子分配",
  weak: "优先低耐久",
  strong: "优先高攻击",
  near: "优先近处",
  far: "优先远处",
  self: "优先自己",
  other: "优先他人",
  region: "指定区域优先",
};
export const fallbacks = {
  normal: "交还默认人机",
  pass: "能结束时结束",
  seed: "按种子选合法项",
};
export type BehaviorRule = {
  name: string;
  kind: keyof typeof behaviorKinds;
  priority: number;
  score: number;
  prefer: keyof typeof preferences;
  command?: string;
  entity?: string;
  region?: string;
  from?: number;
  through?: number;
  hp?: number;
  resource?: Resource;
  minimum?: number;
  stage?: string;
};
export type StrategyDef = {
  rules: BehaviorRule[];
  reserve?: Reward;
  fallback: keyof typeof fallbacks;
  limit: number;
};
const whole = (n: number, min: number, max: number) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const resources: Resource[] = ["cash", "iron", "rock", "ore", "prime", "score"];
const label = (v: string) =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= 36 &&
  !/[\x00-\x1f]/.test(v);
const extra = (v: unknown, keys: string[]) =>
  !v ||
  typeof v !== "object" ||
  Array.isArray(v) ||
  Object.keys(v).some((k) => !keys.includes(k));
export function checkStrategy(
  def: ModuleDef,
  base: string,
  say: (at: string, msg: string) => void,
) {
  const v = def.strategy!;
  const at = base + ".strategy";
  if (
    extra(v, ["rules", "fallback", "limit", "reserve"]) ||
    !Array.isArray(v.rules) ||
    !whole(v.rules.length, 1, 16)
  )
    return say(at, "请配置 1～16 条行为规则");
  if (
    !whole(v.limit, 1, 32) ||
    typeof v.fallback !== "string" ||
    !Object.hasOwn(fallbacks, v.fallback)
  )
    say(at, "请设置退路及每轮 1～32 次的策略预算");
  if (
    v.reserve !== undefined &&
    (extra(v.reserve, resources) ||
      Object.values(v.reserve).some((n) => !whole(n, 0, 999)))
  )
    say(at + ".reserve", "资源保留量限 0～999");
  v.rules.forEach((r, i) => {
    const here = at + ".rules." + i;
    if (
      extra(r, [
        "name",
        "kind",
        "priority",
        "score",
        "prefer",
        "command",
        "entity",
        "region",
        "from",
        "through",
        "hp",
        "resource",
        "minimum",
        "stage",
      ]) ||
      !label(r.name) ||
      typeof r.kind !== "string" ||
      !Object.hasOwn(behaviorKinds, r.kind) ||
      typeof r.prefer !== "string" ||
      !Object.hasOwn(preferences, r.prefer)
    )
      return say(here, "请检查阶段名称、行动类型和目标偏好");
    if (!whole(r.priority, -99, 99) || !whole(r.score, -999, 999))
      say(here, "优先级 -99～99，基础分 -999～999");
    if (
      !whole(r.from ?? 1, 1, 999) ||
      !whole(r.through ?? 999, r.from ?? 1, 999)
    )
      say(here, "开始与结束回合须在 1～999 内，结束不得早于开始");
    if (r.hp !== undefined && !whole(r.hp, 1, 999))
      say(here + ".hp", "实体耐久阈值为 1～999");
    if (r.stage !== undefined && !label(r.stage))
      say(here + ".stage", "额外阶段名限 1～36 字");
    if (
      (r.prefer === "region" || r.region !== undefined) &&
      !label(r.region ?? "")
    )
      say(here + ".region", "请填目标区域");
    if (
      (r.resource !== undefined || r.minimum !== undefined) &&
      (!resources.includes(r.resource!) || !whole(r.minimum!, 0, 999))
    )
      say(here + ".minimum", "请设置资源与最低值（0～999）");
    const custom = ["custom", "strike", "move"].includes(r.kind);
    if (
      !custom &&
      (r.hp !== undefined || r.command !== undefined || r.entity !== undefined)
    )
      say(here, "实体或行动条件仅适用于自定义行动与战术");
    if (
      r.command !== undefined &&
      (!Array.isArray(def.commands) ||
        !def.commands.some((d) => d?.id === r.command))
    )
      say(here + ".command", "本卡没有这个行动");
    if (
      r.entity !== undefined &&
      (!Array.isArray(def.entities) ||
        !def.entities.some((d) => d?.id === r.entity))
    )
      say(here + ".entity", "本卡没有这个实体");
  });
}

type Stamp = { turn: string; revisions: number[] };
export type StrategyBook = Map<string, Stamp>;
type Pick = { command: Command; reason: string };
function draw(seed: number, view: PlayerView, action: LegalAction) {
  let h = (seed ^ view.revision) >>> 0;
  const value = view.me + "|" + action.id;
  for (let i = 0; i < value.length; i++)
    h = Math.imul(h ^ value.charCodeAt(i), 16777619) >>> 0;
  return h;
}
export function strategyChoice(
  view: PlayerView,
  strategy: StrategyDef,
  seed: number,
  book?: StrategyBook,
  module?: string,
): Pick | undefined {
  const me = view.players.find((p) => p.id === view.me);
  if (!me || !view.actions.length) return;
  const turn = [
    view.round,
    view.lap,
    view.active,
    view.stage?.name,
    view.stage?.lap,
  ].join("/");
  const previous = book?.get(view.me);
  const revisions =
    previous?.turn === turn
      ? previous.revisions.filter((n) => n < view.revision)
      : [];
  const pending = view.decision?.kind === "mod-target";
  const legal = view.actions.filter(
    (a) =>
      a.command.type !== "undo" &&
      !(pending && a.command.optionId?.startsWith("back-")),
  );
  const stop = legal.find(
    (a) =>
      a.command.type === "end" ||
      ["pass", "skip"].includes(a.command.optionId ?? ""),
  );
  // Only workshop prices are declared in full. Do not infer unrelated
  // payments from labels, or allow the default planner to reselect a blocked order.
  const pool = legal.filter((a) => {
    const order = a.workshopOrder;
    return (
      !order ||
      resources.every((k) => {
        const cost = order.cost[k] ?? 0;
        return cost <= 0 || me.wallet[k] - cost >= (strategy.reserve?.[k] ?? 0);
      })
    );
  });
  const limited = !pending && revisions.length >= strategy.limit;
  const byId = new Map(view.modEntities?.map((e) => [e.id, e]));
  const areas = new Map(
    [...view.board.nodes, ...view.board.roads].map((s) => [s.id, s.region]),
  );
  const paths = new Map<string, ReturnType<typeof routes>>();
  let best:
    | {
        action: LegalAction;
        priority: number;
        score: number;
        rule: BehaviorRule;
        tie: number;
      }
    | undefined;
  if (!limited)
    for (const r of strategy.rules) {
      if (
        view.round < (r.from ?? 1) ||
        view.round > (r.through ?? 999) ||
        (r.stage && view.stage?.name !== r.stage) ||
        (r.resource && me.wallet[r.resource] < (r.minimum ?? 0))
      )
        continue;
      for (const a of pool) {
        const o = a.workshopOrder;
        if (o && module && o.module !== module) continue;
        const source = o?.source ? byId.get(o.source) : undefined;
        const kind = r.kind;
        if (
          !(kind === "custom"
            ? !!o
            : kind === "move" || kind === "strike"
              ? o?.order === kind
              : kind === "main" || kind === "quick"
                ? a.group === kind
                : a.command.type === kind)
        )
          continue;
        if (
          (r.command && r.command !== o?.commandId) ||
          (r.entity && r.entity !== source?.type) ||
          (r.hp !== undefined && (!source || source.stats.hp > r.hp))
        )
          continue;
        const other = o?.targetUnit ? byId.get(o.targetUnit) : undefined;
        const site =
          o?.site ??
          a.target ??
          view.players.find((p) => p.id === o?.targetOwner)?.city;
        let score = r.score;
        if (r.prefer === "weak" && other)
          score +=
            1000 - Math.min(999, other.stats.hp + (other.duty?.shield ?? 0));
        if (r.prefer === "strong" && other) score += other.profile?.attack ?? 0;
        if (r.prefer === "self" && o?.targetOwner === me.id) score += 100;
        if (r.prefer === "other" && o?.targetOwner && o.targetOwner !== me.id)
          score += 100;
        if (r.prefer === "region" && site && areas.get(site) === r.region)
          score += 100;
        const origin = source?.site ?? me.city;
        if ((r.prefer === "near" || r.prefer === "far") && origin && site) {
          if (!paths.has(origin)) paths.set(origin, routes(view, origin, []));
          const distance = paths.get(origin)?.get(site)?.cost;
          if (distance !== undefined)
            score +=
              r.prefer === "near" ? 1000 - Math.min(999, distance) : distance;
        }
        const tie = draw(seed, view, a);
        if (
          !best ||
          r.priority > best.priority ||
          (r.priority === best.priority &&
            (score > best.score || (score === best.score && tie < best.tie)))
        )
          best = { action: a, rule: r, priority: r.priority, score, tie };
      }
    }
  function select(a: LegalAction, reason: string): Pick {
    if (!pending && book && revisions.length < strategy.limit)
      book.set(view.me, { turn, revisions: [...revisions, view.revision] });
    return { command: a.command, reason };
  }

  if (best)
    return select(
      best.action,
      best.rule.name +
        " · 优先 " +
        best.priority +
        " · " +
        best.score +
        " 分 · " +
        preferences[best.rule.prefer],
    );
  const blocked = pool.length !== legal.length;
  if (stop && (limited || blocked || strategy.fallback === "pass"))
    return {
      command: stop.command,
      reason: limited
        ? "达到每轮策略预算"
        : blocked
          ? "保留资源，跳过本次指令"
          : "无命中，停手",
    };
  if (!pool.length) return;
  if (!pending && !blocked && (limited || strategy.fallback !== "seed")) return;
  const candidates = pool.filter((a) => a !== stop);
  const next = (candidates.length ? candidates : pool)
    .slice()
    .sort((a, b) => draw(seed, view, a) - draw(seed, view, b))[0];
  return select(next, blocked ? "保留资源后选择可用指令" : "同种子选择合法项");
}
