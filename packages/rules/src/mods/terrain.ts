/** A map's printed graph remains immutable. Everything changed during play belongs to the site. */
import { RESOURCES, RESOURCE_NAMES } from "../data.ts";
import type { GameState, Resource, Step } from "../types.ts";
import type { BlockDef, FieldDef, Run } from "./blocks.ts";
import { PackError } from "./formula.ts";
import { describeChange, tracing } from "./trace.ts";

const state: FieldDef = {
  type: "enum",
  label: "状态",
  options: [
    ["close", "关闭"],
    ["open", "开放"],
  ],
  start: "close",
};
const thing: FieldDef = {
  type: "id",
  label: "地图资源点",
  start: "me.city",
  hint: "可选择本包地图的位置或填写位置式子。",
};
const region: FieldDef = { type: "id", label: "区块", start: "me.city.region" };
const change: FieldDef = {
  type: "enum",
  label: "调整",
  options: [
    ["set", "设为"],
    ["add", "增加"],
    ["sub", "减少"],
  ],
  start: "add",
};
const count: FieldDef = { type: "num", label: "数量", start: 1 };
const resource: FieldDef = {
  type: "enum",
  label: "奖励资源",
  options: RESOURCES.map((id) => [id, RESOURCE_NAMES[id]]),
  start: "cash",
};
function here(r: Run, v: unknown) {
  const id = String(r.val(v)),
    s = r.ctx.state;
  const site = s.sites[id];
  if (!site || !s.board.nodes.some((n) => n.id === id))
    throw new PackError("地图中没有这个资源点「" + id + "」");
  return { id, site };
}
function report(r: Run, what: string) {
  r.ctx.api.log(r.ctx.state, r.ctx.id, what);
  if (tracing()) describeChange(what);
}
function quantity(r: Run, value: unknown) {
  const n = r.val(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > 99)
    throw new PackError("地图数量请用 0～99 的整数");
  return n as number;
}
/** routeTo and cheapestRoutes require a connected graph, including the as-yet unexplored nodes. */
function connected(s: GameState, skip: string) {
  const first = s.board.nodes[0];
  if (!first) return false;
  const adj = new Map<string, string[][]>();
  for (const road of s.board.roads) {
    if (road.id === skip || s.sites[road.id]?.modClosed) continue;
    for (const n of road.nodes) {
      if (!adj.has(n)) adj.set(n, []);
      adj.get(n)!.push(road.nodes);
    }
  }
  const todo = [first.id],
    seen = new Set(todo);
  while (todo.length)
    for (const link of adj.get(todo.pop()!) ?? [])
      for (const id of link)
        if (!seen.has(id)) {
          seen.add(id);
          todo.push(id);
        }
  return s.board.nodes.every((n) => seen.has(n.id));
}

export const terrainBlocks: Record<string, BlockDef> = {
  routeGate: {
    label: "开关一条航道",
    group: "城市",
    layer: 2,
    say: "调整航道 [road] 的通行状态 [mode]",
    fields: {
      road: {
        type: "id",
        label: "地图航道",
        start: "",
        hint: "封路不会移除原有影响力。若封路会切断地图则保留原状。",
      },
      mode: state,
    },
    run(r, b) {
      const s = r.ctx.state,
        id = String(r.val(b.road));
      if (!s.board.roads.some((v) => v.id === id))
        throw new PackError("没有航道「" + id + "」");
      if (b.mode === "close") {
        if (!connected(s, id)) {
          report(r, id + " 是必经航道，未关闭");
          return "yield";
        }
        s.sites[id].modClosed = true;
      } else delete s.sites[id].modClosed;
      report(r, id + (b.mode === "close" ? " 已关闭" : " 已通行"));
      return "yield";
    },
  },
  regionGate: {
    label: "开关区块活动",
    group: "城市",
    layer: 2,
    say: "调整区块 [region] 的活动状态 [mode]",
    fields: {
      region,
      mode: {
        ...state,
        hint: "关闭时暂停探索、进城、放置和普通采集，仍可穿行。开放后仍遵守红区规则。",
      },
    },
    run(r, b) {
      const s = r.ctx.state,
        id = String(r.val(b.region));
      const places = [...s.board.nodes, ...s.board.roads].filter(
        (n) => n.region === id,
      );
      if (!places.length) throw new PackError("没有区块「" + id + "」");
      for (const p of places)
        if (b.mode === "close") s.sites[p.id].modLocked = true;
        else delete s.sites[p.id].modLocked;
      report(
        r,
        id + (b.mode === "close" ? " 区暂停活动，仍可穿行" : " 区恢复活动"),
      );
      return "yield";
    },
  },
  siteYield: {
    label: "调整资源点产量",
    group: "城市",
    layer: 2,
    say: "资源点 [place] 产量 [mode] [count]",
    fields: { place: thing, mode: change, count },
    run(r, b) {
      const { site, id } = here(r, b.place);
      if (!site.resource) {
        report(r, id + " 尚未探索，产量不变");
        return "yield";
      }
      const n = quantity(r, b.count);
      site.amount = Math.max(
        0,
        Math.min(
          99,
          b.mode === "set" ? n : site.amount + (b.mode === "add" ? n : -n),
        ),
      );
      report(
        r,
        id + " 产量调整为 " + site.amount + " " + RESOURCE_NAMES[site.resource],
      );
      return "yield";
    },
  },
  siteBuilding: {
    label: "设置地图建筑",
    group: "城市",
    layer: 2,
    say: "设置 [place] 的建筑 [name]，采集者额外获得 [count] [resource]",
    fields: {
      place: thing,
      name: { type: "name", label: "建筑名", start: "补给站" },
      resource,
      count: {
        ...count,
        hint: "每个资源点一座，设为零移除。普通采集时给采集者额外奖励。",
      },
    },
    run(r, b) {
      const { site, id } = here(r, b.place);
      const n = quantity(r, b.count);
      if (!n) {
        delete site.modBuilding;
        report(r, id + " 移除了地图建筑");
        return "yield";
      }
      site.modBuilding = {
        name: String(b.name),
        resource: b.resource as Resource,
        count: n,
      };
      report(
        r,
        id +
          " 建成「" +
          b.name +
          "」，每次采集额外获得 " +
          n +
          " " +
          RESOURCE_NAMES[site.modBuilding.resource],
      );
      return "yield";
    },
  },
  regionGrant: {
    label: "奖励区块控制者",
    group: "城市",
    layer: 2,
    say: "控制 [region] 区块的玩家获得 [res]",
    fields: {
      region,
      res: {
        type: "res",
        label: "奖励",
        start: { cash: 1 },
        hint: "放在每回合只做一次的时机可持续生效，无控制者则跳过。",
      },
    },
    run(r, b) {
      const id = String(r.val(b.region));
      const row = r.ctx.api
        .regions(r.ctx.state)
        .find((item) => item.region === id);
      if (!row) throw new PackError("没有区块「" + id + "」");
      if (!row.winner) {
        report(r, id + " 区没有控制者，跳过奖励");
        return "yield";
      }
      return [r.ctx.api.gain(row.winner, r.res(b.res))];
    },
  },
};
export function buildingBonus(s: GameState, id: string, node: string): Step[] {
  const b = s.sites[node]?.modBuilding;
  return b && !s.sites[node].modLocked
    ? [{ kind: "gain", actor: id, data: { reward: { [b.resource]: b.count } } }]
    : [];
}
