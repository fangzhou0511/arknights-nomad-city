/** Map objects are scoped to an enabled module. Saved ids never depend on
 * the array index, ownership or position of an object. */
import type { FanModule } from "../fan/types.ts";
import type { GameState, Step, Reward } from "../types.ts";
import type { Block, BlockDef, Run } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import type { Env } from "./library.ts";
import {
  debit,
  gearChange,
  hostile,
  profile,
  routes,
  tacticalError,
  type Duty,
  type Profile,
  type Tactics,
} from "./march.ts";
import { PackError } from "./formula.ts";

export const entityKinds = {
  unit: "单位",
  convoy: "商队",
  boss: "首领",
  building: "建筑",
} as const;
export const entityHooks = {
  onCreate: "创建时",
  onMove: "移动后",
  onHit: "受到非致命伤害时",
  onDestroy: "摧毁后",
  onRound: "新回合开始时",
} as const;
type Hook = keyof typeof entityHooks;
type Attribute = { name: string; start: number; max: number; hidden?: boolean };
export type EntityDef = {
  id: string;
  name: string;
  kind: keyof typeof entityKinds;
  neutral?: boolean;
  faction?: string;
  icon?: string;
  color?: string;
  cap: number;
  hp: number;
  capacity?: number;
  stats?: Attribute[];
  tactics?: Tactics;
} & Partial<Record<Hook, string>>;
export type EntityInstance = {
  id: string;
  module: string;
  type: string;
  name: string;
  kind: EntityDef["kind"];
  faction?: string;
  icon?: string;
  color?: string;
  owner: string | null;
  site: string;
  stats: Record<string, number>;
  cargo?: Reward;
  capacity?: number;
  checked: number;
  duty?: Duty;
  /** Derived in the seat projection only. */
  profile?: Profile;
};
const whole = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
export const entityName = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[\p{L}\p{N}_-]{1,24}$/u.test(v) &&
  !Object.hasOwn(Object.prototype, v);
const hookNames = Object.keys(entityHooks) as Hook[];
const goods = {
  rock: "源岩",
  ore: "源石",
  iron: "异铁",
  prime: "至纯源石",
  cash: "金券",
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export function checkEntities(
  def: ModuleDef,
  base: string,
  say: (at: string, text: string) => void,
) {
  const list = def.entities === undefined ? [] : def.entities;
  if (!Array.isArray(list) || list.length > 16)
    return say(base + ".entities", "一张卡最多定义 16 种实体");
  const ids = new Set<string>();
  list.forEach((d, i) => {
    const at = base + ".entities." + i;
    if (!record(d)) return say(at, "实体模板不完整");
    for (const key of Object.keys(d))
      if (
        ![
          "id",
          "name",
          "kind",
          "neutral",
          "faction",
          "icon",
          "color",
          "cap",
          "hp",
          "capacity",
          "tactics",
          "stats",
          ...hookNames,
        ].includes(key)
      )
        say(at + "." + key, "未知实体选项");
    if (!entityName(d.id) || ids.has(d.id))
      say(
        at + ".id",
        "实体编号须为 1～24 个文字、数字、下划线或短横线，不能重复或使用保留字",
      );
    ids.add(d.id);
    if (typeof d.name !== "string" || !d.name.trim() || d.name.length > 32)
      say(at + ".name", "请填写 1～32 字的实体名称");
    if (typeof d.kind !== "string" || !Object.hasOwn(entityKinds, d.kind))
      say(at + ".kind", "请选择实体种类");
    if (d.neutral !== undefined && typeof d.neutral !== "boolean")
      say(at + ".neutral", "中立应为开关");
    if (
      d.faction !== undefined &&
      (typeof d.faction !== "string" || d.faction.length > 16)
    )
      say(at + ".faction", "阵营最多 16 字");
    if (
      d.icon !== undefined &&
      (typeof d.icon !== "string" || [...d.icon].length > 4)
    )
      say(at + ".icon", "图标最多 4 个字符");
    if (
      d.color !== undefined &&
      (typeof d.color !== "string" || !/^#[a-f\d]{6}$/i.test(d.color))
    )
      say(at + ".color", "请选择颜色");
    if (!whole(d.cap, 1, 32)) say(at + ".cap", "同模板全场上限为 1～32");
    if (!whole(d.hp, 1, 999)) say(at + ".hp", "耐久应为 1～999");
    if (
      d.capacity !== undefined &&
      (!whole(d.capacity, 0, 99) || (d.neutral && d.capacity))
    )
      say(at + ".capacity", "货舱容量为 0～99，中立实体不能装货");
    if (d.tactics !== undefined) {
      const problem = tacticalError(d.tactics, d.capacity);
      if (problem) say(at + ".tactics", problem);
    }
    for (const key of hookNames) {
      const part = d[key];
      if (
        part !== undefined &&
        (typeof part !== "string" || !Object.hasOwn(def.parts ?? {}, part))
      )
        say(at + "." + key, "没有对应的响应段落");
    }
    if (d.stats !== undefined) {
      if (!Array.isArray(d.stats) || d.stats.length > 12)
        return say(at + ".stats", "最多 12 个额外属性");
      const names = new Set(["hp"]);
      d.stats.forEach((a, j) => {
        const path = at + ".stats." + j;
        if (!record(a)) return say(path, "属性定义不完整");
        if (
          Object.keys(a).some(
            (k) => !["name", "start", "max", "hidden"].includes(k),
          )
        )
          say(path, "未知属性选项");
        if (!entityName(a.name) || names.has(a.name))
          say(path + ".name", "请使用唯一的属性名，hp 为内置耐久");
        names.add(a.name);
        if (!whole(a.max, 1, 999) || !whole(a.start, 0, a.max))
          say(path, "上限为 1～999，初值须介于 0 和上限之间");
        if (
          a.hidden !== undefined &&
          (typeof a.hidden !== "boolean" || (d.neutral && a.hidden))
        )
          say(path + ".hidden", "仅有归属的实体可设置私密属性");
      });
    }
  });
  function visit(v: unknown, at: string, depth: number) {
    if (depth > 64 || !v || typeof v !== "object") return;
    if (
      record(v) &&
      !v.off &&
      v.do === "createEntity" &&
      (!entityName(v.entity) || !ids.has(v.entity))
    )
      say(at + ".entity", "请先在本卡定义实体模板");
    for (const [k, child] of Object.entries(v))
      visit(child, at + "." + k, depth + 1);
  }
  visit(def, base, 0);
}

const template = (s: GameState, module: string, type: string) =>
  s.entitySources
    ?.find((d) => d.id === module)
    ?.entities.find((d) => d.id === type);
const find = (env: Env, id: unknown) =>
  env.s.modEntities?.find((e) => e.module === env.module && e.id === id);
function units(env: Env, type: unknown, owner?: unknown) {
  return (env.s.modEntities ?? []).filter(
    (e) =>
      e.module === env.module &&
      e.type === type &&
      (owner === undefined || owner === (e.owner ?? "")),
  );
}
function visible(
  d: EntityDef | undefined,
  e: EntityInstance,
  viewer: string,
  key: string,
) {
  return (
    key === "hp" ||
    !!d?.stats?.some((a) => a.name === key && (!a.hidden || e.owner === viewer))
  );
}
export function entityView(s: GameState, viewer: string): EntityInstance[] {
  return (s.modEntities ?? []).map((e) => {
    const d = template(s, e.module, e.type);
    const stats = Object.fromEntries(
      Object.entries(e.stats).filter(([k]) => visible(d, e, viewer, k)),
    );
    const publicData: Partial<EntityInstance> = {};
    if (e.duty) {
      const { items, ...duty } = e.duty;
      publicData.duty = {
        ...duty,
        ...(items && (!e.owner || e.owner === viewer)
          ? { items: items.slice() }
          : {}),
      };
      publicData.profile = profile(s, e);
      if (e.owner !== viewer && e.owner && publicData.profile)
        delete publicData.profile.waypoint;
    }
    return {
      ...e,
      stats,
      ...publicData,
      ...(e.cargo ? { cargo: { ...e.cargo } } : {}),
    };
  });
}
const load = (e: EntityInstance) =>
  Object.values(e.cargo ?? {}).reduce<number>((a, b) => a + Number(b ?? 0), 0);
export const entityFunctions = {
  entityCount: {
    label: "本卡实体存量（可再填所有者）",
    use: "entityCount('模板编号')",
    run: (env: Env, type: unknown, owner?: unknown) =>
      units(env, type, owner).length,
  },
  entityIds: {
    label: "本卡在场实例编号列表（可再填所有者）",
    use: "entityIds('模板编号')",
    run: (env: Env, type: unknown, owner?: unknown) =>
      units(env, type, owner).map((e) => e.id),
  },
  entityLive: {
    label: "实体仍在场",
    use: "entityLive(entity)",
    run: (env: Env, id: unknown) => !!find(env, id),
  },
  entityPosition: {
    label: "实体所在地点",
    use: "entityPosition(entity)",
    run: (env: Env, id: unknown) => find(env, id)?.site ?? "",
  },
  entityPlayer: {
    label: "实体所有者（中立为空）",
    use: "entityPlayer(entity)",
    run: (env: Env, id: unknown) => find(env, id)?.owner ?? "",
  },
  entityFaction: {
    label: "实体阵营",
    use: "entityFaction(entity)",
    run: (env: Env, id: unknown) => find(env, id)?.faction ?? "",
  },
  entityStat: {
    label: "实体属性（hp 为耐久，私密或失效返回 0）",
    use: "entityStat(entity, 'hp')",
    run: (env: Env, id: unknown, key: unknown) => {
      const e = find(env, id);
      return e &&
        typeof key === "string" &&
        visible(template(env.s, e.module, e.type), e, env.id, key)
        ? (e.stats[key] ?? 0)
        : 0;
    },
  },
  entityCargo: {
    label: "已装载的总量（可再填资源名）",
    use: "entityCargo(entity)",
    run: (env: Env, id: unknown, key?: unknown) => {
      const e = find(env, id);
      return !e
        ? 0
        : key === undefined
          ? load(e)
          : typeof key === "string" && Object.hasOwn(goods, key)
            ? (e.cargo?.[key as keyof typeof goods] ?? 0)
            : 0;
    },
  },
  entityAP: {
    label: "剩余行动力",
    use: "entityAP(entity)",
    run: (env: Env, id: unknown) => {
      const e = find(env, id);
      return e ? (profile(env.s, e)?.left ?? 0) : 0;
    },
  },
  entityDistance: {
    label: "到地点的行动力费用（不可达为 -1）",
    use: "entityDistance(entity, 'A1')",
    run: (env: Env, id: unknown, site: unknown) => {
      const e = find(env, id),
        p = e && profile(env.s, e);
      return e && p
        ? (routes(env.s, e.site, p.terrain).get(String(site))?.cost ?? -1)
        : -1;
    },
  },
  entityGear: {
    label: "正在穿戴的装备",
    use: "entityGear(entity)",
    run: (env: Env, id: unknown) => find(env, id)?.duty?.equipped ?? "",
  },
  entityShield: {
    label: "剩余护盾",
    use: "entityShield(entity)",
    run: (env: Env, id: unknown) => find(env, id)?.duty?.shield ?? 0,
  },
  entityBag: {
    label: "自己的实体背包",
    use: "entityBag(entity)",
    run: (env: Env, id: unknown) => {
      const e = find(env, id);
      return e && (!e.owner || e.owner === env.id)
        ? (e.duty?.items?.slice() ?? [])
        : [];
    },
  },
  entitySpace: {
    label: "货舱剩余容量",
    use: "entitySpace(entity)",
    run: (env: Env, id: unknown) => {
      const e = find(env, id);
      return e ? (e.capacity ?? 0) - load(e) : 0;
    },
  },
};

function response(
  s: GameState,
  e: EntityInstance,
  d: EntityDef,
  hook: Hook,
  actor: string,
  amount = 0,
): Step[] {
  const part = d[hook];
  if (!part) return [];
  const prefix = "fan:" + e.module + ":";
  // One nested dispatch per template and event, including across different instances.
  if (
    s.queue.some(
      (q) =>
        q.kind === prefix + "entity-over" &&
        q.data?.type === e.type &&
        q.data?.hook === hook,
    )
  )
    throw new PackError("检测到「" + e.name + "」实体响应循环");
  const v = {
    entity: e.id,
    entityOwner: e.owner ?? "",
    entitySite: e.site,
    entityAmount: amount,
    param: amount,
  };
  return [
    {
      kind: prefix + "run",
      actor,
      data: { f: [{ p: "parts." + part, i: 0 }], v },
    },
    { kind: prefix + "entity-over", actor, data: { type: e.type, hook } },
  ];
}
export function entityRound(s: GameState): Step[] {
  const steps: Step[] = [];
  for (const e of s.modEntities ?? []) {
    if (e.checked >= s.round) continue;
    e.checked = s.round;
    const d = template(s, e.module, e.type);
    if (!d?.onRound && (!d?.tactics || d.tactics.order === "hold")) continue;
    const actor = e.owner ?? s.players[s.first]?.id ?? s.players[0]?.id;
    if (actor)
      steps.push({
        kind: "fan:" + e.module + ":entity-round",
        actor,
        data: { module: e.module, id: e.id, round: s.round },
      });
  }
  return steps;
}
export function entitySteps(def: ModuleDef): NonNullable<FanModule["steps"]> {
  return {
    "entity-over": () => {},
    "entity-round": ({ state: s, api, id, data }) => {
      // A previous unit's action can destroy or replace this one before its turn.
      const e = s.modEntities?.find(
        (v) => v.id === data.id && v.module === data.module,
      );
      const d = def.entities?.find((t) => t.id === e?.type);
      if (e && d && data.round === s.round)
        api.prepend(s, [
          ...automate(s, e, d, id, api),
          ...response(s, e, d, "onRound", id),
        ]);
    },
  };
}
/** Commit only to a live target. Decisions and auto orders use the same query. */
export function unitOrder(
  s: GameState,
  e: EntityInstance,
  actor: string,
  mode: "move" | "strike",
  target: string,
): Step[] {
  const d = template(s, e.module, e.type),
    p = profile(s, e);
  if (!p || !d || !e.duty || (e.owner && e.owner !== actor))
    throw new PackError("请选择有战术的己方或中立实体");
  if (mode === "move") {
    if (target === e.site) return [];
    const route = routes(s, e.site, p.terrain).get(target);
    if (!route || route.cost > p.left)
      throw new PackError("路线不可达或行动力不足");
    const steps = response(
      s,
      { ...e, site: target },
      d,
      "onMove",
      actor,
      route.cost,
    );
    debit(s, e, route.cost);
    e.site = target;
    return steps;
  }
  const enemy = s.modEntities?.find((v) => v.id === target && hostile(s, e, v));
  const defender = enemy && template(s, enemy.module, enemy.type);
  if (
    !enemy ||
    !defender ||
    !p.attack ||
    (routes(s, e.site, []).get(enemy.site)?.cost ?? Infinity) > p.range
  )
    throw new PackError("目标不在场、非敌方、没有攻击力或超出射程");
  debit(s, e, 1);
  return hit(s, enemy, defender, actor, p.attack);
}
function automate(
  s: GameState,
  e: EntityInstance,
  d: EntityDef,
  actor: string,
  api: import("../fan/types.ts").FanApi,
) {
  const p = profile(s, e),
    duty = e.duty;
  if (!p || !duty || p.order === "hold") return [];
  const paths = routes(s, e.site, p.terrain);
  const attack = p.order === "guard" || p.order === "pursue";
  if (attack && !p.attack) return [];
  let opponent: EntityInstance | undefined;
  const stops = d.tactics?.route ?? [];
  if (attack) {
    const distance = routes(s, e.site, []);
    const enemies = s.modEntities
      ?.filter((v) => hostile(s, e, v) && paths.has(v.site))
      .sort(
        (a, b) =>
          Number(distance.get(b.site)!.cost <= p.range) -
            Number(distance.get(a.site)!.cost <= p.range) ||
          paths.get(a.site)!.cost - paths.get(b.site)!.cost ||
          (a.id < b.id ? -1 : 1),
      );
    opponent = enemies?.[0];
    if (!opponent) return [];
    if (distance.get(opponent.site)!.cost <= p.range) {
      if (!p.left) return [];
      api.log(s, actor, e.id + " 自动攻击 " + opponent.id);
      return unitOrder(s, e, actor, "strike", opponent.id);
    }
    if (p.order === "guard") return [];
  }
  const dest = opponent?.site ?? stops[duty.next];
  const route = paths.get(dest);
  if (!route) {
    api.log(s, actor, e.name + " 的路线已阻断，原地等待");
    return [];
  }
  let left = p.left,
    last = e.site;
  for (const leg of route.legs.slice(0, 12)) {
    if (left < leg.cost) break;
    left -= leg.cost;
    last = leg.to;
  }
  const out: Step[] = [];
  if (last !== e.site) {
    out.push(...unitOrder(s, e, actor, "move", last));
    api.log(
      s,
      actor,
      e.id + " 自动移动至 " + last + " · 消耗 " + (p.left - left) + " 行动力",
    );
  } else if (dest !== e.site) api.log(s, actor, e.id + " 行动力不足，原地等待");
  if (last === dest && !attack) {
    duty.next = (duty.next + 1) % stops.length;
    if (
      p.order === "haul" &&
      duty.next === 0 &&
      e.owner &&
      e.cargo &&
      load(e)
    ) {
      out.push(api.gain(e.owner, { ...e.cargo }));
      delete e.cargo;
    }
  }
  // Follow-up attacks wait for the next round. A movement hook can change the board.
  return out;
}

function site(s: GameState, key: unknown) {
  if (
    typeof key !== "string" ||
    !Object.hasOwn(s.sites, key) ||
    s.sites[key].modLocked ||
    s.sites[key].modClosed
  )
    throw new PackError("请选择开放的地图地点");
  return key;
}
function create(r: Run, b: Block) {
  const { state: s, id } = r.ctx,
    module = r.env.module;
  const d = template(s, module, b.entity);
  if (!d) throw new PackError("没有对应的实体模板");
  const owner = d.neutral ? null : r.who(b.who);
  const loc = site(
    s,
    b.site === undefined || b.site === "" || b.site === null
      ? s.players.find((p) => p.id === (owner ?? id))?.city
      : r.val(b.site),
  );
  if ((s.modEntities?.length ?? 0) >= 96 || units(r.env, d.id).length >= d.cap)
    throw new PackError(
      "实体数量达到上限（全场 96 个，同模板 " + d.cap + " 个）",
    );
  const serial = (s.modEntitySerial ?? 0) + 1;
  const e: EntityInstance = {
    id: "e" + serial,
    module,
    type: d.id,
    owner,
    site: loc,
    name: d.name,
    kind: d.kind,
    checked: s.round,
    ...(d.tactics
      ? {
          duty: { spent: 0, round: s.round, shield: d.tactics.shield, next: 0 },
        }
      : {}),
    ...(d.icon ? { icon: d.icon } : {}),
    ...(d.faction ? { faction: d.faction } : {}),
    ...(d.color ? { color: d.color } : {}),
    ...(d.capacity ? { capacity: d.capacity } : {}),
    stats: {
      hp: d.hp,
      ...Object.fromEntries((d.stats ?? []).map((a) => [a.name, a.start])),
    },
  };
  const steps = response(s, e, d, "onCreate", owner ?? id);
  s.modEntitySerial = serial;
  (s.modEntities ??= []).push(e);
  r.vars[String(b.as)] = e.id;
  return steps;
}
function cargo(r: Run, b: Block, e: EntityInstance) {
  const { id, player, api } = r.ctx;
  if (e.owner !== id || !e.capacity) throw new PackError("只能装卸自己的货舱");
  const n = r.val(b.count),
    key = b.good as keyof typeof goods;
  if (!Object.hasOwn(goods, key) || !whole(n, 1, 99))
    throw new PackError("请选择资源并填写 1～99 个的数量");
  const carried = e.cargo?.[key] ?? 0;
  if (b.mode === "unload") {
    if (carried < n) throw new PackError("舱内没有足够的" + goods[key]);
    e.cargo![key] = carried - n;
    return [api.gain(id, { [key]: n })];
  }
  if (player.wallet[key] < n || load(e) + n > e.capacity)
    throw new PackError("资源或剩余舱位不足");
  (e.cargo ??= {})[key] = carried + n;
  return [r.task("pay-plain", id, { cost: { [key]: n } })];
}
function change(r: Run, b: Block) {
  const { state: s, id } = r.ctx;
  const e = find(r.env, r.val(b.target));
  if (!e) return;
  const d = template(s, e.module, e.type);
  if (!d) return;
  if (b.do === "cargoEntity") return cargo(r, b, e);
  if (b.do === "gearEntity") {
    if (!d.tactics || (e.owner && e.owner !== id))
      throw new PackError("只能管理己方或中立实体的装备");
    gearChange(e, d.tactics, b.mode, b.gear);
    return;
  }
  if (b.do === "strikeEntity")
    return unitOrder(s, e, id, "strike", String(r.val(b.enemy)));
  if (b.do === "moveEntity") {
    if (e.owner && e.owner !== id)
      throw new PackError("只能移动自己的或中立实体");
    const dest = site(s, r.val(b.site));
    if (dest === e.site) return;
    if (d.tactics) return unitOrder(s, e, id, "move", dest);
    const steps = response(s, { ...e, site: dest }, d, "onMove", id);
    e.site = dest;
    return steps;
  }
  if (b.do === "editEntity") {
    if (e.owner && e.owner !== id)
      throw new PackError("只能修改自己的或中立实体属性");
    const stat = d.stats?.find((a) => a.name === b.stat);
    const n = r.val(b.count);
    if (!stat || !whole(n, -999, 999))
      throw new PackError("请核对属性名和数值");
    const next = b.mode === "set" ? n : e.stats[stat.name] + n;
    if (!whole(next, 0, stat.max)) throw new PackError("实体属性超出范围");
    e.stats[stat.name] = next;
    return;
  }
  const n = b.do === "damageEntity" ? r.val(b.count) : e.stats.hp;
  if (!whole(n, 1, 999)) throw new PackError("伤害量应为 1～999");
  return hit(s, e, d, id, n, b.do === "destroyEntity");
}
function hit(
  s: GameState,
  e: EntityInstance,
  d: EntityDef,
  id: string,
  n: number,
  ignore = false,
) {
  if (!ignore && e.duty) {
    const absorbed = Math.min(e.duty.shield, n);
    e.duty.shield -= absorbed;
    n -= absorbed;
    if (!n) return [];
  }
  if (n < e.stats.hp) {
    const steps = response(s, e, d, "onHit", id, n);
    e.stats.hp -= n;
    return steps;
  }
  const steps = response(s, e, d, "onDestroy", id, e.stats.hp);
  // Invalidate first. A second destroy (also by a callback) cannot pay out again.
  s.modEntities = s.modEntities!.filter((v) => v !== e);
  return steps;
}
const target: BlockDef["fields"] = {
  target: {
    type: "value",
    label: "实例编号",
    start: "entity",
    hint: "填创建时记下的编号变量，或实体响应里的 entity。",
  },
};
const count: BlockDef["fields"] = {
  count: { type: "num", label: "数量", start: 1 },
};
const edit = (
  label: string,
  say: string,
  fields: BlockDef["fields"],
): BlockDef => ({
  label,
  say,
  group: "记录",
  layer: 2,
  fields: { ...target, ...fields },
  run: change,
});
export const entityBlocks: Record<string, BlockDef> = {
  createEntity: {
    label: "创建地图实体",
    group: "记录",
    layer: 2,
    say: "创建「[entity]」并记作 [as]",
    fields: {
      entity: { type: "name", label: "实体模板编号" },
      site: {
        type: "value",
        label: "地点",
        optional: true,
        hint: "地点式子，如 'A1'。留空使用所有者的城市。",
      },
      who: {
        type: "who",
        label: "所有者",
        optional: true,
        hint: "默认自己，中立模板忽略此项。",
      },
      as: { type: "name", label: "实例编号记作", start: "entity" },
    },
    run: create,
  },
  moveEntity: edit("移动地图实体", "将 [target] 移至 [site]", {
    site: {
      type: "value",
      label: "地点",
      hint: "可填写地点编号式子，例如 'A1'。",
    },
  }),
  editEntity: edit("调整实体属性", "调整 [target] 的 [stat] · [count]", {
    stat: { type: "name", label: "属性名" },
    mode: {
      type: "enum",
      label: "方式",
      start: "add",
      options: [
        ["add", "增减"],
        ["set", "设为"],
      ],
    },
    ...count,
  }),
  strikeEntity: edit("实体攻击", "令 [target] 攻击 [enemy]", {
    enemy: { type: "value", label: "敌方实体编号", start: "commandTarget" },
  }),
  gearEntity: edit("管理实体装备", "[target] [mode] [gear]", {
    mode: {
      type: "enum",
      label: "操作",
      options: [
        ["take", "放入背包"],
        ["wear", "穿戴或替换"],
        ["off", "卸回背包"],
        ["drop", "丢弃背包物品"],
      ],
      start: "take",
    },
    gear: {
      type: "name",
      label: "装备名称",
      optional: true,
      hint: "填战术模板中定义的名称，卸下时留空。",
    },
  }),
  damageEntity: edit("实体受损", "对 [target] 造成 [count] 点伤害", count),
  destroyEntity: edit("摧毁实体", "摧毁 [target]", {}),
  cargoEntity: edit("实体装卸货物", "[target] [mode] [count] 个 [good]", {
    mode: {
      type: "enum",
      label: "方向",
      start: "load",
      options: [
        ["load", "装入"],
        ["unload", "卸下"],
      ],
    },
    good: {
      type: "enum",
      label: "货物",
      start: "rock",
      options: Object.entries(goods),
    },
    ...count,
  }),
};
