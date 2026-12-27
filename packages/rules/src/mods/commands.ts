/** A legal action belongs to one enabled module. Commands never accept caller-
 * supplied costs, hosts, targets or effects. Rebuild the offer before paying. */
import { RESOURCE_NAMES, RESOURCES } from "../data.ts";
import { fanApiFor, fanModule } from "../fan/index.ts";
import type {
  GameState,
  Option,
  Player,
  LegalAction,
  Step,
  Reward,
  Resource,
} from "../types.ts";
import type { ModuleDef } from "./compile.ts";
import { currency, economyGoods } from "./economy.ts";
import {
  checkSelector,
  queryTargets,
  targetSummary,
  type Target,
  type TargetSpec,
} from "./targets.ts";
import { override } from "./overrides.ts";
import { unitOrder } from "./entities.ts";
import { hostile, profile, routes } from "./march.ts";
import { statusStacks } from "./status.ts";
export type CommandDef = {
  id: string;
  label: string;
  icon?: string;
  /** Exactly one source, or none for a table-wide action. */
  card?: string;
  status?: string;
  entity?: string;
  timing: "main" | "quick" | "free";
  unitOrder?: "move" | "strike";
  selector?: TargetSpec;
  target?: "self" | "other" | "any";
  cost?: Record<string, number>;
  cooldown?: number;
  limit: number;
  per: "turn" | "round" | "game";
  visible?: "ready" | "explain";
  reason?: string;
  part: string;
};
const valid = (v: unknown, n: number) =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= n &&
  !/[\x00-\x1f]/.test(v);
const number = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const keys = [
  "id",
  "label",
  "icon",
  "card",
  "status",
  "entity",
  "timing",
  "target",
  "selector",
  "unitOrder",
  "cost",
  "cooldown",
  "limit",
  "per",
  "visible",
  "reason",
  "part",
];
export function checkCommands(
  def: ModuleDef,
  base: string,
  say: (at: string, text: string) => void,
) {
  if (def.commands === undefined) return;
  if (!Array.isArray(def.commands) || def.commands.length > 16)
    return say(base + ".commands", "最多定义 16 个行动");
  const ids = new Set<string>();
  const cards = [def.expert?.id, def.company?.id];
  for (const rows of [def.roles, def.facilities, def.patterns])
    if (Array.isArray(rows)) for (const row of rows) cards.push(row?.id);
  const resources = new Set<string>([...RESOURCES, ...economyGoods(def)]);
  for (const [i, item] of def.commands.entries()) {
    const at = base + ".commands." + i;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      say(at, "请填写行动定义");
      continue;
    }
    for (const key of Object.keys(item))
      if (!keys.includes(key)) say(at + "." + key, "未知行动属性");
    if (
      typeof item.id !== "string" ||
      !/^[a-z][a-z0-9-]{0,31}$/.test(item.id) ||
      ids.has(item.id)
    )
      say(at + ".id", "行动编号须用小写字母开头，最多 32 位，不能重复");
    ids.add(item.id);
    if (!valid(item.label, 24)) say(at + ".label", "请用 1～24 字命名行动");
    if (item.icon !== undefined && !valid(item.icon, 6))
      say(at + ".icon", "图标最多 6 字");
    if (item.reason !== undefined && !valid(item.reason, 80))
      say(at + ".reason", "不可用说明最多 80 字");
    if (!["main", "quick", "free"].includes(item.timing))
      say(at + ".timing", "请选择行动种类");
    if (
      item.target !== undefined &&
      !["self", "other", "any"].includes(item.target)
    )
      say(at + ".target", "请选择目标范围");
    if (item.selector !== undefined) {
      if (item.target !== undefined)
        say(at + ".target", "基础目标与高级目标不能同时设置");
      checkSelector(def, item.selector, at + ".selector", say);
    }
    if (
      item.visible !== undefined &&
      !["ready", "explain"].includes(item.visible)
    )
      say(at + ".visible", "请选择可见性");
    if (
      !number(item.limit, 1, 99) ||
      !["turn", "round", "game"].includes(item.per)
    )
      say(at + ".limit", "每个周期限 1～99 次");
    if (item.cooldown !== undefined && !number(item.cooldown, 0, 99))
      say(at + ".cooldown", "冷却需要 0～99 个回合");
    if (
      typeof item.part !== "string" ||
      !Object.hasOwn(def.parts ?? {}, item.part)
    )
      say(at + ".part", "请选择本卡已有的段落");
    if (
      [item.card, item.status, item.entity].filter((x) => x !== undefined)
        .length > 1
    )
      say(at, "每个行动只能指定一种来源");
    if (
      item.card !== undefined &&
      (typeof item.card !== "string" || !cards.includes(item.card))
    )
      say(at + ".card", "请选择本模块中的牌");
    if (
      item.status !== undefined &&
      (typeof item.status !== "string" ||
        !Array.isArray(def.statuses) ||
        !def.statuses.some((x) => x?.name === item.status))
    )
      say(at + ".status", "找不到这个状态");
    if (
      item.entity !== undefined &&
      (typeof item.entity !== "string" ||
        !Array.isArray(def.entities) ||
        !def.entities.some((x) => x?.id === item.entity))
    )
      say(at + ".entity", "找不到这个实体模板");
    if (item.unitOrder !== undefined) {
      if (
        !item.entity ||
        !Array.isArray(def.entities) ||
        !def.entities.some((v) => v?.id === item.entity && v.tactics)
      )
        say(at + ".unitOrder", "请使用已启用战术的实体来源");
      const q = item.selector;
      if (
        !q ||
        (q.count ?? 1) !== 1 ||
        q.mode === "all" ||
        !(item.unitOrder === "move"
          ? ["node", "road", "city"].includes(q.kind)
          : item.unitOrder === "strike" && q.kind === "entity")
      )
        say(at + ".selector", "移动请选择单个地图地点，攻击请选择单个实体");
    }
    if (item.cost !== undefined) {
      if (
        !item.cost ||
        typeof item.cost !== "object" ||
        Array.isArray(item.cost)
      )
        say(at + ".cost", "请列出资源和数量");
      else
        for (const [key, n] of Object.entries(item.cost))
          if (!resources.has(key) || !number(n, 1, 999))
            say(at + ".cost." + key, "请选择原有资源或本卡货币，数量限 1～999");
    }
  }
}
type Host = { site?: string; id: string; label?: string };
function hosts(s: GameState, p: Player, module: string, d: CommandDef): Host[] {
  if (d.entity)
    return (s.modEntities ?? [])
      .filter(
        (e) =>
          e.module === module &&
          e.type === d.entity &&
          (e.owner === p.id || e.owner === null),
      )
      .map((e) => ({
        id: e.id,
        site: e.site,
        label: e.name + " · " + e.site + " (" + e.id + ")",
      }));
  if (d.status) {
    const records = p.fanState?.[module]?.["status.cells"];
    if (!Array.isArray(records)) return [];
    return records.flatMap((cell) =>
      cell?.name === d.status &&
      typeof cell.host === "string" &&
      statusStacks(s, module, p.id, d.status!, cell.host) > 0
        ? [{ id: cell.host, label: cell.host }]
        : [],
    );
  }
  if (!d.card) return [{ id: "" }];
  const id = d.card;
  const result: Host[] = Object.entries(p.built).flatMap(([cell, building]) =>
    building.cardId === id ? [{ id: cell, label: "设施格 " + cell }] : [],
  );
  if (
    (p.selected === id && p.revealed) ||
    p.persistent.some((v) => v.roleId === id) ||
    p.claims.some((c) => c.patternId === id) ||
    p.oripathy?.entrepreneur === id ||
    (s.activeEnterprises.includes(id) && p.enterprise[id] > 0)
  )
    result.push({ id });
  return result;
}
type Offer = {
  module: string;
  d: CommandDef;
  host: string;
  target: string;
  candidates?: Target[];
  action: LegalAction;
  key: string;
  cost: Reward;
  goods: Record<string, number>;
};
export type CommandIssue = {
  module: string;
  id: string;
  label: string;
  reason: string;
};
export function commandMatches(action: string, module: string, id: string) {
  return ["main", "quick", "free"].some((timing) =>
    action.startsWith("mod-command:" + timing + ":" + module + ":" + id + ":"),
  );
}
const periods = { turn: "本轮行动", round: "本回合", game: "本局" };
function offers(
  s: GameState,
  id: string,
  stage = false,
  revision = s.revision,
) {
  const ready: Offer[] = [];
  const issues: CommandIssue[] = [];
  const result = { ready, issues };
  if (!s.commandSources?.length || s.phase === "finished") return result;
  const p = s.players.find((seat) => seat.id === id);
  if (
    !p ||
    (!stage &&
      (s.phase !== "actions" ||
        s.players[s.active] !== p ||
        s.parallel ||
        s.decision ||
        s.queue.length))
  )
    return result;
  for (const module of s.commandSources) {
    const def = fanModule(module);
    if (!def?.commands) continue;
    for (const d of def.commands) {
      if (stage && d.timing === "main") continue;
      const actionKey = "mod-command:" + d.timing + ":" + module + ":" + d.id;
      const label = (d.icon ? d.icon + " " : "") + d.label;
      const explain = (text: string) => {
        if (d.visible === "explain")
          issues.push({
            module,
            id: d.id,
            label,
            reason: (d.reason ? d.reason + " · " : "") + text,
          });
      };
      const from = hosts(s, p, module, d);
      if (!from.length) {
        explain(
          d.card
            ? "需要持有对应公开牌或设施"
            : d.status
              ? "需要状态「" + d.status + "」"
              : "需要己方或中立实体",
        );
        continue;
      }
      if (d.timing === "main" && (s.mainDone || s.extraOnly)) {
        explain("没有可用的主要行动");
        continue;
      }
      const legacy =
        d.target === "any"
          ? s.players
          : d.target === "other"
            ? s.players.filter((x) => x !== p)
            : [p];
      if (!d.selector && !legacy.length) {
        explain("没有符合条件的目标");
        continue;
      }
      const q = d.selector;
      const byOrigin = new Map<string, Target[]>();
      for (const host of from) {
        const source = d.entity
          ? s.modEntities?.find((e) => e.module === module && e.id === host.id)
          : undefined;
        const info = source && profile(s, source);
        const cost: Reward = {},
          goods: Record<string, number> = {},
          price: string[] = [];
        let missing = false;
        for (const [name, listed] of Object.entries(d.cost ?? {})) {
          const n =
            name === "cash"
              ? override(s, "commandCash", listed, id, source)
              : listed;
          if (!n) continue;
          if (RESOURCES.includes(name as Resource)) {
            cost[name as Resource] = n;
            price.push(n + " " + RESOURCE_NAMES[name as Resource]);
          } else {
            const g = currency(s, name);
            if (!g || (p.goods?.[name] ?? 0) - n < g.min) missing = true;
            goods[name] = n;
            price.push(n + " " + (g?.name ?? name));
          }
        }
        const total = price.join("、");
        if (
          missing ||
          ((cost.score ?? 0) > p.wallet.score && !!cost.score) ||
          (Object.keys(goods).length
            ? RESOURCES.some((r) => !!cost[r] && p.wallet[r] < cost[r]!)
            : Object.keys(cost).length && !fanApiFor(s).canPay(p, cost))
        ) {
          explain("支付不足 · " + total);
          continue;
        }

        const key = info ? actionKey + ":" + host.id : actionKey;
        const count = p.scriptUses?.[d.per]?.[key] ?? 0;
        if (count >= d.limit) {
          explain(periods[d.per] + "次数已用完");
          continue;
        }
        const until = p.scriptUses?.game?.[key + ":ready"] ?? 0;
        if (until > s.round) {
          explain("冷却至第 " + until + " 回合");
          continue;
        }

        let candidates: Target[] | undefined;
        if (q) {
          const origin =
            q.range === undefined ? "" : (host.site ?? p.city ?? "");
          candidates = byOrigin.get(origin);
          if (!candidates) {
            candidates = queryTargets(s, p, module, def, q, host.site);
            byOrigin.set(origin, candidates);
          }
        }
        if (d.unitOrder && candidates) {
          if (!source || !info) {
            explain("行动来源未启用战术");
            continue;
          }
          const moving = d.unitOrder === "move";
          const paths = routes(s, source.site, moving ? info.terrain : []);
          const unit = source;
          candidates = candidates.flatMap((c) => {
            const path = c.site && paths.get(c.site);
            if (!path) return [];
            if (moving) {
              if (c.site === unit.site || path.cost > info.left) return [];
              return [
                {
                  ...c,
                  label:
                    c.label +
                    " · " +
                    path.cost +
                    " 行动力 · " +
                    path.path.join(" → "),
                },
              ];
            }
            const enemy = s.modEntities?.find((v) => v.id === c.id);
            if (
              !enemy ||
              !hostile(s, unit, enemy) ||
              !info.attack ||
              info.left < 1 ||
              path.cost > info.range
            )
              return [];
            return [
              {
                ...c,
                label:
                  c.label +
                  " · 距离 " +
                  path.cost +
                  " · 攻击 " +
                  info.attack +
                  " · 护盾 " +
                  (enemy.duty?.shield ?? 0),
              },
            ];
          });
          if (!candidates.length) {
            explain(
              host.label +
                " · " +
                (moving
                  ? "没有行动力足够的开放路线"
                  : "没有射程内敌人或无法出击") +
                " · 剩 " +
                info.left +
                " 行动力",
            );
            continue;
          }
        }
        let targets: { id: string; name: string }[] = legacy;
        if (q && candidates) {
          const n = q.mode === "all" ? 1 : (q.count ?? 1);
          const detail = [host.label, targetSummary(q)]
            .filter(Boolean)
            .join(" · ");
          if (candidates.length < n) {
            explain(
              detail +
                " · 符合条件的目标 " +
                candidates.length +
                " 个，需要 " +
                n +
                " 个",
            );
            continue;
          }
          if (q.mode === "all" && candidates.length > 64) {
            explain(detail + " · 超过 64 个目标，请缩小范围");
            continue;
          }
          // A public single pick can be sealed together with the stage action.
          targets =
            stage &&
            (q.mode ?? "choose") === "choose" &&
            n === 1 &&
            q.kind !== "hand"
              ? candidates.map((c) => ({ id: c.key, name: c.label }))
              : [{ id: "", name: targetSummary(q) }];
        }
        for (const target of targets) {
          const action =
            actionKey +
            ":" +
            JSON.stringify([
              stage ? "stage" : revision,
              host.id,
              target.id,
              count,
            ]);
          const name = [
            label,
            host.label,
            target === p && d.target !== "any" ? "" : "→ " + target.name,
            total,
          ]
            .filter(Boolean)
            .join(" · ");
          const hint = [
            info ? "行动力 " + info.left + "/" + info.ap : "",
            periods[d.per] + "剩 " + (d.limit - count) + " 次",
            d.cooldown ? "冷却 " + d.cooldown + " 回合" : "",
          ]
            .filter(Boolean)
            .join(" · ");
          const direct = q
            ? candidates?.find((c) => c.key === target.id)
            : undefined;
          ready.push({
            module,
            d,
            key,
            cost,
            goods,
            host: host.id,
            target: target.id,
            candidates,
            action: {
              id: action,
              label: name,
              group: d.timing,
              workshopOrder: {
                module,
                commandId: d.id,
                source: d.entity ? host.id : undefined,
                order: d.unitOrder,
                cost,
                goods,
                targetUnit: q?.kind === "entity" ? direct?.id : undefined,
                targetOwner: q ? direct?.owner : target.id,
                site: direct?.site,
              },
              command: { type: "ability", action },
              hint,
              ...(d.timing === "free" ? { quickBadge: "免费" } : {}),
            },
          });
        }
      }
    }
  }
  return result;
}

export const commandOptions = (s: GameState, id: string): LegalAction[] =>
  offers(s, id).ready.map((item) => item.action);
export const commandIssues = (s: GameState, id: string): CommandIssue[] =>
  offers(s, id).issues;
/** An extra phase owns its decision and action budget. Offers for several seats
 * must remain valid across a different seat's revision until confirmed. */
export const stageCommandOptions = (s: GameState, id: string): LegalAction[] =>
  offers(s, id, true).ready.map((item) => item.action);

type PendingPick = {
  action: string;
  stage: boolean;
  revision: number;
  keys: string[];
};
function commit(
  s: GameState,
  id: string,
  action: string,
  stage: boolean,
  revision = s.revision,
  keys: string[] = [],
) {
  const offer = offers(s, id, stage, revision).ready.find(
    (o) => o.action.id === action,
  );
  if (!offer) return;
  const { d, key, host, cost, goods, module, candidates } = offer;
  const q = d.selector;
  const picked: Target[] = [];
  if (q && candidates) {
    const n = q.count ?? 1;
    if (q.mode === "all") picked.push(...candidates);
    else if (q.mode === "random") {
      const pool = candidates.slice();
      for (let i = 0; i < n; i++) {
        const index = Math.floor(fanApiFor(s).random(s) * pool.length);
        picked.push(pool.splice(index, 1)[0]);
      }
    } else {
      const saved = offer.target ? [offer.target] : keys;
      if (saved.length > n || new Set(saved).size !== saved.length) return;
      for (const k of saved) {
        const t = candidates.find((c) => c.key === k);
        if (!t) return;
        picked.push(t);
      }
      if (picked.length < n) {
        // No cost, usage, cooldown, main action or quick reaction until complete.
        const step = (next: string[]): Step => ({
          kind: "mod-target-pick",
          actor: id,
          data: { action, stage, revision, keys: next },
        });
        const options: Option[] = candidates
          .filter((c) => !saved.includes(c.key))
          .map((c, i) => ({
            id: "pick-" + s.revision + "-" + i,
            label: c.label,
            workshopOrder: {
              module,
              commandId: d.id,
              source: d.entity ? host : undefined,
              order: d.unitOrder,
              cost,
              goods,
              targetUnit: q.kind === "entity" ? c.id : undefined,
              targetOwner: c.owner,
              site: c.site,
            },
            steps: [step([...saved, c.key])],
            ...(["node", "road", "city", "entity"].includes(q.kind) && c.site
              ? { target: c.site }
              : {}),
          }));
        if (saved.length)
          options.push({
            id: "back-" + s.revision,
            label: "撤销上一个 · " + picked[picked.length - 1].label,
            steps: [step(saved.slice(0, -1))],
          });
        options.push({ id: "skip", label: "取消行动 · 不扣费", steps: [] });
        s.decision = {
          kind: "mod-target",
          playerId: id,
          private: true,
          title:
            d.label +
            " · " +
            targetSummary(q) +
            "（已选 " +
            picked.length +
            "/" +
            n +
            "，选满即确认）",
          options,
        };
        return;
      }
    }
  }
  const target = picked[0]?.id ?? offer.target;
  const p = s.players.find((v) => v.id === id)!;
  const source = d.unitOrder
    ? s.modEntities?.find((e) => e.module === module && e.id === host)
    : undefined;
  if (d.unitOrder && !source) return;
  const effects =
    d.unitOrder && source ? unitOrder(s, source, id, d.unitOrder, target) : [];
  const counts: NonNullable<Player["scriptUses"]> = (p.scriptUses ??= {});
  const uses: Record<string, number> = (counts[d.per] ??= {});
  uses[key] = (uses[key] ?? 0) + 1;
  if (d.cooldown) {
    const game: Record<string, number> = (counts.game ??= {});
    game[key + ":ready"] = s.round + d.cooldown;
  }
  const steps: Step[] = [];
  if (Object.keys(goods).length)
    steps.push({ kind: "economy-payment", actor: id, data: { goods, cost } });
  else if (Object.keys(cost).length)
    steps.push({ kind: "pay", actor: id, data: { cost } });
  steps.push(...effects);
  steps.push({
    kind: "fan:" + module + ":run",
    actor: id,
    data: {
      f: [{ p: "parts." + d.part, i: 0 }],
      v: {
        param: target,
        commandTarget: target,
        ...(q
          ? {
              commandKind: q.kind,
              commandTargets: picked.map((t) => t.id),
              commandOwner: picked[0].owner ?? "",
              commandOwners: picked.map((t) => t.owner ?? ""),
              commandSite: picked[0].site ?? "",
              commandSites: picked.map((t) => t.site ?? ""),
              commandCard: picked[0].card ?? "",
              commandCards: picked.map((t) => t.card ?? ""),
              commandTargetHost: picked[0].host ?? "",
              commandHosts: picked.map((t) => t.host ?? ""),
            }
          : {}),
        commandHost: host,
        commandId: d.id,
        ...(d.entity ? { entity: host } : {}),
        ...(d.status ? { statusName: d.status, statusHost: host } : {}),
      },
    },
  });
  return { steps, stage, timing: d.timing, label: offer.action.label };
}
export function useCommand(s: GameState, id: string, action: string) {
  const result = commit(s, id, action, false);
  if (!result && !s.decision)
    throw Error("行动来源、目标或费用已变化，请重新选择");
  return result;
}
export function resumeCommand(s: GameState, id: string, step?: Step) {
  if (step?.kind !== "mod-target-pick" || step.actor !== id || !step.data)
    return;
  const { action, stage, revision, keys } = step.data as PendingPick;
  return commit(s, id, action, stage, revision, keys);
}
export function useStageCommand(s: GameState, id: string, action: string) {
  return commit(s, id, action, true)?.steps;
}
