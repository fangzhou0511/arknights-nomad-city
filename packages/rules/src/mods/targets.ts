/** A command targets public objects, or the acting seat's own hand. Queries
 * are read-only. A stable key identifies the instance across a saved decision. */
import { ENTERPRISE_NAMES, FACILITY_BY_ID, ROLE_BY_ID } from "../data.ts";
import { openGround } from "./march.ts";
import { partners } from "../fan/script.ts";
import type { FanModule } from "../fan/types.ts";
import type { GameState, Player } from "../types.ts";
import type { ModuleDef } from "./compile.ts";
import { statusStacks } from "./status.ts";

export const targetKinds = {
  player: "玩家",
  role: "公开角色",
  facility: "设施格",
  company: "合作企业",
  node: "节点",
  road: "道路",
  region: "区域",
  city: "城市",
  entity: "实体",
  status: "状态",
  equipment: "装备状态",
  hand: "自己的手牌",
  deck: "自定义牌堆",
  discard: "公开弃牌",
};
export const relations = {
  any: "不限",
  own: "自己",
  other: "其他玩家",
  ally: "队友",
  enemy: "敌方",
  neutral: "中立",
};
export type TargetSpec = {
  kind: keyof typeof targetKinds;
  mode?: "choose" | "random" | "all";
  count?: number;
  relation?: keyof typeof relations;
  range?: number;
  faction?: string;
  region?: string;
  template?: string;
};
export const hasOwner = (kind: TargetSpec["kind"]) =>
  !["company", "node", "road", "region", "hand", "deck"].includes(kind);
export const hasLocation = (kind: TargetSpec["kind"]) =>
  !["company", "deck"].includes(kind);
export function templateGroup(
  kind: TargetSpec["kind"],
): "entities" | "decks" | "statuses" | undefined {
  if (kind === "entity") return "entities";
  if (kind === "deck") return "decks";
  if (kind === "status" || kind === "equipment") return "statuses";
}
export function checkSelector(
  def: ModuleDef,
  q: TargetSpec,
  at: string,
  say: (at: string, text: string) => void,
) {
  if (
    !q ||
    typeof q !== "object" ||
    Array.isArray(q) ||
    typeof q.kind !== "string" ||
    !Object.hasOwn(targetKinds, q.kind)
  )
    return say(at, "请选择目标类型");
  for (const key of Object.keys(q))
    if (
      ![
        "kind",
        "mode",
        "count",
        "relation",
        "range",
        "faction",
        "region",
        "template",
      ].includes(key)
    )
      say(at + "." + key, "未知目标条件");
  if (q.mode !== undefined && !["choose", "random", "all"].includes(q.mode))
    say(at + ".mode", "请选择指定、随机或全部");
  if (
    q.count !== undefined &&
    (!Number.isSafeInteger(q.count) ||
      q.count < 1 ||
      q.count > 8 ||
      q.mode === "all")
  )
    say(at + ".count", "指定和随机可选 1～8 个目标，全部无需填数量");
  if (
    q.relation !== undefined &&
    (!hasOwner(q.kind) ||
      typeof q.relation !== "string" ||
      !Object.hasOwn(relations, q.relation) ||
      (q.relation === "neutral" && q.kind !== "entity"))
  )
    say(at + ".relation", "该目标不支持此归属条件");
  if (
    q.range !== undefined &&
    (!hasLocation(q.kind) ||
      !Number.isSafeInteger(q.range) ||
      q.range < 0 ||
      q.range > 12)
  )
    say(at + ".range", "距离应为 0～12 格且目标须有位置");
  for (const key of ["region", "faction", "template"] as const) {
    const v = q[key];
    if (
      v !== undefined &&
      (typeof v !== "string" ||
        !v.trim() ||
        v.length > 80 ||
        /[\x00-\x1f]/.test(v))
    )
      say(at + "." + key, "请填写 1～80 字的筛选条件");
  }
  if (q.region !== undefined && !hasLocation(q.kind))
    say(at + ".region", "目标没有地图位置");
  if (q.faction !== undefined && q.kind !== "entity")
    say(at + ".faction", "只有实体可以筛选阵营");
  if (q.template !== undefined || q.kind === "equipment") {
    const group = templateGroup(q.kind);
    const exists =
      group === "statuses"
        ? Array.isArray(def.statuses) &&
          def.statuses.some((d) => d?.name === q.template)
        : group &&
          Array.isArray(def[group]) &&
          def[group].some((d) => d?.id === q.template);
    if (!q.template || !exists)
      say(at + ".template", "请指定本模块已有的实体、牌堆或装备状态");
  }
}
export type Target = {
  key: string;
  id: string;
  label: string;
  owner?: string;
  site?: string;
  card?: string;
  host?: string;
};
export function targetSummary(q: TargetSpec) {
  return (
    (q.mode === "all"
      ? "全部"
      : (q.mode === "random" ? "随机" : "选择") + (q.count ?? 1) + " 个") +
    (q.relation && q.relation !== "any" ? relations[q.relation] : "") +
    targetKinds[q.kind] +
    (q.range !== undefined ? " · " + q.range + " 格内" : "") +
    (q.region ? " · " + q.region : "") +
    (q.faction ? " · " + q.faction : "") +
    (q.template ? " · " + q.template : "")
  );
}
/** One road traversal is one step. An incident road is also one step away.
 * Locked nodes and closed roads can never bridge two reachable sites. */
function geography(s: GameState, origin: string | null, q: TargetSpec) {
  const { nodes, open, roads } = openGround(s);
  const regions = new Map([...nodes, ...roads].map((n) => [n.id, n.region]));
  const dist = new Map<string, number>();
  if (q.range !== undefined && origin && regions.has(origin)) {
    dist.set(origin, 0);
    for (const n of roads.find((r) => r.id === origin)?.nodes ?? [])
      if (open.has(n)) dist.set(n, 1);
    for (let i = 0; i < q.range; i++) {
      for (const r of roads) {
        if (!r.nodes.some((n) => dist.get(n) === i)) continue;
        if (!dist.has(r.id)) dist.set(r.id, i + 1);
        for (const n of r.nodes)
          if (open.has(n) && !dist.has(n)) dist.set(n, i + 1);
      }
    }
  }
  const eligible = (site: string) =>
    regions.has(site) &&
    (!q.region || regions.get(site) === q.region) &&
    (q.range === undefined || (dist.get(site) ?? Infinity) <= q.range);
  return { nodes, roads, eligible };
}

export function queryTargets(
  s: GameState,
  actor: Player,
  module: string,
  def: FanModule,
  q: TargetSpec,
  sourceSite?: string,
) {
  const list: Target[] = [];
  const allies = partners(s, actor.id);
  const { nodes, roads, eligible } = geography(s, sourceSite ?? actor.city, q);
  const add = (t: Omit<Target, "key">, instance?: number) => {
    const own = t.owner === actor.id,
      ally = !!t.owner && allies.includes(t.owner);
    if (
      (q.relation === "own" && !own) ||
      (q.relation === "other" && (!t.owner || own)) ||
      (q.relation === "ally" && !ally) ||
      (q.relation === "enemy" && (!t.owner || own || ally)) ||
      (q.relation === "neutral" && t.owner)
    )
      return;
    if (
      q.kind !== "region" &&
      (q.range !== undefined || q.region) &&
      (!t.site || !eligible(t.site))
    )
      return;
    const key = JSON.stringify([
      t.owner,
      t.id,
      t.site,
      t.card,
      t.host,
      instance,
    ]);
    list.push({ ...t, key });
  };
  switch (q.kind) {
    case "node":
    case "road":
      for (const { id, region } of q.kind === "node" ? nodes : roads)
        add({ id, site: id, label: region + " · " + id });
      break;
    case "region":
      for (const id of new Set(
        [...nodes, ...roads].filter((n) => eligible(n.id)).map((n) => n.region),
      ))
        add({ id, label: id });
      break;
    case "company":
      for (const id of s.activeEnterprises)
        add({ id, label: ENTERPRISE_NAMES[id] ?? id, card: id });
      break;
    case "deck":
      for (const d of def.decks ?? [])
        if (!q.template || q.template === d.id)
          add({ id: d.id, label: d.name + " · " + d.id });
      break;
    case "entity":
      for (const e of s.modEntities ?? []) {
        if (
          e.module !== module ||
          !eligible(e.site) ||
          (q.template && q.template !== e.type) ||
          (q.faction && e.faction !== q.faction)
        )
          continue;
        add({
          id: e.id,
          label: e.name + " · " + e.site + " · " + e.id,
          owner: e.owner ?? undefined,
          site: e.site,
        });
      }
      break;
    default:
      for (const p of s.players) {
        const owner = p.id,
          site = p.city ?? undefined;
        const base = { owner, site };
        const prefix = p.name + " · ";
        switch (q.kind) {
          case "player":
            add({ ...base, id: owner, label: p.name });
            break;
          case "city":
            if (site && eligible(site))
              add({ ...base, id: site, label: prefix + site });
            break;
          case "facility":
            for (const [id, { cardId }] of Object.entries(p.built))
              add({
                ...base,
                id,
                card: cardId,
                label:
                  prefix +
                  (FACILITY_BY_ID[cardId]?.name ?? cardId) +
                  " · " +
                  id,
              });
            break;
          case "role":
          case "discard":
          case "hand": {
            if (q.kind === "hand" && p !== actor) break;
            const cards =
              q.kind === "hand"
                ? p.hand
                : q.kind === "discard"
                  ? p.discard
                  : [
                      ...new Set([
                        ...(p.selected && p.revealed ? [p.selected] : []),
                        ...p.persistent.map((r) => r.roleId),
                        ...(p.played ?? []).map((r) => r.role),
                      ]),
                    ];
            const copies = new Map<string, number>();
            for (const id of cards) {
              const copy = (copies.get(id) ?? 0) + 1;
              copies.set(id, copy);
              add(
                {
                  ...base,
                  id,
                  card: id,
                  label:
                    prefix +
                    (ROLE_BY_ID[id]?.name ?? id) +
                    (copy > 1 ? " · " + copy : ""),
                },
                copy,
              );
            }
            break;
          }
          case "status":
          case "equipment": {
            const cells = p.fanState?.[module]?.["status.cells"];
            if (!Array.isArray(cells)) break;
            for (const c of cells) {
              if (
                !c ||
                typeof c.name !== "string" ||
                typeof c.host !== "string" ||
                (q.template && q.template !== c.name) ||
                !statusStacks(s, module, owner, c.name, c.host)
              )
                continue;
              add({
                ...base,
                id: c.name,
                host: c.host,
                label: prefix + c.name + (c.host ? " · " + c.host : ""),
              });
            }
            break;
          }
        }
      }
  }
  return list;
}
