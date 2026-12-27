/** Pure public map query, shared by target offers, order resolution and route inspection. */
import type { GameState } from "../types.ts";
import { redZoneOpensAt } from "../data.ts";
import { partners } from "../fan/script.ts";
import type { EntityInstance } from "./entities.ts";
import { PackError } from "./formula.ts";
import { override } from "./overrides.ts";
import { safeKey } from "./variable-data.ts";

export const orders = {
  hold: "手动",
  patrol: "巡逻",
  pursue: "追击",
  guard: "驻守",
  haul: "运输",
};
export type Gear = { name: string; attack: number; range: number; ap: number };
export type Tactics = {
  order: keyof typeof orders;
  ap: number;
  attack: number;
  range: number;
  shield: number;
  bag: number;
  gear?: Gear[];
  route?: string[];
  terrain?: { region: string; cost: number }[];
};
export type Duty = {
  spent: number;
  round: number;
  shield: number;
  next: number;
  equipped?: string;
  items?: string[];
};
export type Profile = {
  base: {
    unitAP: number;
    unitAttack: number;
    unitRange: number;
    terrain: Tactics["terrain"];
  };
  ap: number;
  left: number;
  attack: number;
  range: number;
  order: keyof typeof orders;
  terrain: NonNullable<Tactics["terrain"]>;
  waypoint?: string;
};
const int = (n: number, lo: number, hi: number) =>
  Number.isInteger(n) && n >= lo && n <= hi;
const label = (v: string) =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= 80 &&
  !/[\x00-\x1f]/.test(v);
const extra = (v: unknown, names: string[]) =>
  !v ||
  typeof v !== "object" ||
  Array.isArray(v) ||
  Object.keys(v).some((k) => !names.includes(k));
export function tacticalError(v: Tactics, capacity?: number) {
  if (
    extra(v, [
      "order",
      "ap",
      "attack",
      "range",
      "shield",
      "bag",
      "gear",
      "route",
      "terrain",
    ]) ||
    typeof v.order !== "string" ||
    !Object.hasOwn(orders, v.order)
  )
    return "请核对战术配置和自动行为";
  if (
    !int(v.ap, 1, 99) ||
    !int(v.attack, 0, 99) ||
    !int(v.range, 0, 12) ||
    !int(v.shield, 0, 999) ||
    !int(v.bag, 0, 12)
  )
    return "行动力 1～99，攻击 0～99，射程及背包 0～12，护盾 0～999";
  if (v.order === "haul" && !capacity) return "运输需要货舱";
  if ((v.order === "patrol" || v.order === "haul") && !v.route?.length)
    return "巡逻或运输需要至少一个途经地点";
  if (
    v.route !== undefined &&
    (!Array.isArray(v.route) || v.route.length > 16 || !v.route.every(label))
  )
    return "路线最多 16 个地点编号";
  if (
    v.gear !== undefined &&
    (!Array.isArray(v.gear) ||
      v.gear.length > 12 ||
      v.gear.some(
        (g) =>
          extra(g, ["name", "attack", "ap", "range"]) ||
          !safeKey(g.name) ||
          !int(g.attack, 0, 99) ||
          !int(g.ap, 0, 99) ||
          !int(g.range, 0, 12),
      ) ||
      new Set(v.gear.map((g) => g.name)).size !== v.gear.length)
  )
    return "装备上限 12 种，名称不可重复，攻击与行动力加成 0～99，射程加成 0～12";
  if (
    v.terrain !== undefined &&
    (!Array.isArray(v.terrain) ||
      v.terrain.length > 16 ||
      v.terrain.some(
        (t) =>
          extra(t, ["region", "cost"]) ||
          !label(t.region) ||
          !int(t.cost, 1, 99),
      ) ||
      new Set(v.terrain.map((t) => t.region)).size !== v.terrain.length)
  )
    return "最多 16 个不同区域，行动力费用为 1～99";
  return "";
}

export type Ground = Pick<GameState, "round" | "board" | "rules" | "sites"> & {
  players: { id: string }[];
};
export function openGround(s: Ground) {
  const opens = redZoneOpensAt(s.players.length, s.rules);
  const nodes = s.board.nodes.filter(
    (n) => !s.sites[n.id]?.modLocked && (n.tier !== "red" || s.round >= opens),
  );
  const open = new Set(nodes.map((n) => n.id));
  const roads = s.board.roads.filter(
    (r) => !s.sites[r.id]?.modClosed && r.nodes.some((n) => open.has(n)),
  );
  return { nodes, open, roads };
}
export type Route = {
  cost: number;
  path: string[];
  legs: { to: string; cost: number }[];
};
export function routes(s: Ground, origin: string, terrain: Profile["terrain"]) {
  const { nodes, roads, open } = openGround(s);
  const regions = new Map([...nodes, ...roads].map((n) => [n.id, n.region]));
  const result = new Map<string, Route>();
  if (!regions.has(origin)) return result;
  const adj = new Map<string, { to: string; via?: string }[]>();
  function edge(from: string, to: string, via?: string) {
    const next = adj.get(from) ?? [];
    next.push({ to, via });
    adj.set(from, next);
  }
  for (const road of roads) {
    for (const a of road.nodes.filter((n) => open.has(n))) {
      edge(a, road.id);
      if (road.id === origin) edge(road.id, a);
      for (const b of road.nodes)
        if (a !== b && open.has(b)) edge(a, b, road.id);
    }
  }
  for (const neighbors of adj.values())
    neighbors.sort((a, b) =>
      a.to === b.to
        ? (a.via ?? "") < (b.via ?? "")
          ? -1
          : a.via === b.via
            ? 0
            : 1
        : a.to < b.to
          ? -1
          : 1,
    );
  const prices = new Map(terrain.map((t) => [t.region, t.cost]));
  const pending = new Set([origin]);
  result.set(origin, { cost: 0, path: [origin], legs: [] });
  while (pending.size) {
    let at = "";
    for (const id of pending) {
      const here = result.get(at),
        next = result.get(id)!;
      if (
        !here ||
        next.cost < here.cost ||
        (next.cost === here.cost && id < at)
      )
        at = id;
    }
    pending.delete(at);
    const prev = result.get(at)!;
    for (const { to, via } of adj.get(at) ?? []) {
      const rate = (id: string) => prices.get(regions.get(id)!) ?? 1;
      const cost = via ? Math.max(rate(via), rate(to)) : rate(to);
      if (prev.path.includes(to)) continue;
      const sum = cost + prev.cost;
      const old = result.get(to);
      const path = via ? [...prev.path, via, to] : [...prev.path, to];
      if (
        old &&
        (old.cost < sum ||
          (old.cost === sum &&
            JSON.stringify(old.path) <= JSON.stringify(path)))
      )
        continue;
      result.set(to, { cost: sum, path, legs: [...prev.legs, { to, cost }] });
      if (!old || old.cost > sum) pending.add(to);
    }
  }
  return result;
}
export function routeHint(route: Route | undefined, p: Profile) {
  return route
    ? route.path.join(" → ") +
        " · " +
        route.cost +
        " 行动力" +
        (route.cost > p.left ? "（还差 " + (route.cost - p.left) + "）" : "")
    : "不可达 · 查看封路、锁定地点和红区开放回合";
}
export function tactics(s: GameState, e: EntityInstance) {
  return s.entitySources
    ?.find((m) => m.id === e.module)
    ?.entities.find((d) => d.id === e.type)?.tactics;
}
export function profile(s: GameState, e: EntityInstance): Profile | undefined {
  const d = tactics(s, e);
  if (!d) return;
  const gear = d.gear?.find((v) => v.name === e.duty?.equipped);
  const base = {
    unitAP: d.ap + (gear?.ap ?? 0),
    unitAttack: d.attack + (gear?.attack ?? 0),
    unitRange: Math.min(12, d.range + (gear?.range ?? 0)),
    terrain: d.terrain,
  };
  const ap = override(s, "unitAP", base.unitAP, undefined, e);
  const terrain = s.modRules?.some((v) => v.key === "unitStep")
    ? [
        ...new Set([...s.board.nodes, ...s.board.roads].map((v) => v.region)),
      ].map((region) => ({
        region,
        cost: override(
          s,
          "unitStep",
          d.terrain?.find((v) => v.region === region)?.cost ?? 1,
          undefined,
          e,
          region,
        ),
      }))
    : (d.terrain ?? []);
  const spent = e.duty?.round === s.round ? e.duty.spent : 0;
  return {
    ap,
    left: Math.max(0, ap - spent),
    base,
    attack: override(s, "unitAttack", base.unitAttack, undefined, e),
    range: override(s, "unitRange", base.unitRange, undefined, e),
    order: d.order,
    terrain,
    waypoint: d.route?.[e.duty?.next ?? 0],
  };
}
export function debit(s: GameState, e: EntityInstance, cost: number) {
  const p = profile(s, e);
  if (!p || !e.duty || cost < 0 || cost > p.left)
    throw new PackError("实体行动力不足");
  e.duty.spent = (e.duty.round === s.round ? e.duty.spent : 0) + cost;
  e.duty.round = s.round;
}
export function gearChange(
  e: EntityInstance,
  d: Tactics,
  mode: string,
  key: string,
) {
  const duty = e.duty;
  if (!duty) throw new PackError("请先启用战术");
  const items = duty.items ?? [];
  if (mode !== "off" && !d.gear?.some((g) => g.name === key))
    throw new PackError("找不到该装备定义");
  if (mode === "take") {
    if (items.length >= d.bag) throw new PackError("背包已满");
    duty.items = [...items, key];
    return;
  }
  if (mode === "off") {
    if (!duty.equipped) return;
    if (items.length >= d.bag) throw new PackError("背包已满，无法卸下");
    duty.items = [...items, duty.equipped];
    delete duty.equipped;
    return;
  }
  const i = items.indexOf(key);
  if (i < 0) throw new PackError("背包中没有该装备");
  const copy = items.slice();
  copy.splice(i, 1);
  if (mode === "wear") {
    if (duty.equipped) copy.push(duty.equipped);
    duty.equipped = key;
  }
  duty.items = copy;
}
export function hostile(s: GameState, e: EntityInstance, v: EntityInstance) {
  if (v.module !== e.module || e.id === v.id) return false;
  if (
    e.owner &&
    v.owner &&
    (e.owner === v.owner || partners(s, e.owner).includes(v.owner))
  )
    return false;
  if (e.faction && v.faction) return e.faction !== v.faction;
  return e.owner !== v.owner;
}
