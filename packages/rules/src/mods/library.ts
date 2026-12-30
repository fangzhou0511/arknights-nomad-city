/**
 * Everything a card pack's formulas can read from the table, with the words
 * the editor shows for it. Nothing here changes the game.
 */
import { BASIC, lastRound, RESOURCE_NAMES, RESOURCES } from "../data.ts";
import { pieceAt, piecesLeft, piecesOf } from "../fan/pieces.ts";
import { partners, teamOf } from "../fan/script.ts";
import type { FanApi } from "../fan/types.ts";
import type { GameState, Player, Resource, Reward } from "../types.ts";
import {
  evaluate,
  formula,
  PackError,
  LIST_LIMIT as LIMIT,
  type Fuel,
  type Lambda,
  type Library,
} from "./formula.ts";

import {
  holder,
  readVariable,
  variableHome,
  type Variable,
} from "./variables.ts";
import { hideComparison } from "./trace.ts";
export type ZoneDef = {
  variable?: Variable;
  /** Shown on the owner's card; without it the note is only kept, not shown. */
  label?: string;
  start?: unknown;
  /** Who may read it. A hidden one shows only how much there is. */
  see?: "all" | "self";
  /** Player markers kept here still count as used. */
  markers?: boolean;
  /** Facilities kept here still count as owned. */
  facilities?: boolean;
  /** Cleared when a round ends. */
  round?: boolean;
  note?: string;
};
export type Env = {
  s: GameState;
  id: string;
  me: Player;
  api: FanApi;
  /** The module's own id, under which its notes are kept. */
  module: string;
  /** From a name in the pack to the id the game uses. */
  cards: Record<string, string>;
  zones: Record<string, ZoneDef>;
  /** Names of this card's kinds of special influence. */
  pieces?: readonly string[];
  /** Formulas the pack named, to be used like the ones below. */
  formulas: Record<string, string>;
  /** The role card this effect belongs to. */
  self?: string;
  fuel: Fuel;
};

type Value = { label: string; run: (env: Env) => any };
type Prop = { of: string; label: string; run: (env: Env, v: any) => any };
type Func = { label: string; use: string; run: (env: Env, ...a: any[]) => any };

const seat = (env: Env, id: unknown): Player => {
  // The engine may ask about a player as they would be after paying.
  if (env.me && id === env.me.id) return env.me;
  const p = env.s.players.find((v) => v.id === id);
  if (!p) throw new PackError("这里应该是一名玩家");
  return p;
};
const who = (env: Env, id: unknown) =>
  id === undefined || id === null ? env.me : seat(env, id);
const list = (v: unknown): any[] => {
  if (Array.isArray(v)) return v;
  throw new PackError("这里应该是一组东西");
};
const fn = (v: unknown): Lambda => {
  if (typeof v === "function") return v as Lambda;
  throw new PackError("这里应该写成「x => 条件」");
};
const turn = (s: GameState, from: number) =>
  s.players.map((_, i) => s.players[(from + i) % s.players.length].id);
const parts = (slot: unknown): [string, number] => {
  const text = String(slot);
  const cut = text.lastIndexOf(":");
  return [text.slice(0, cut), Number(text.slice(cut + 1))];
};
const node = (env: Env, id: unknown) =>
  env.s.board.nodes.find((v) => v.id === id);
const road = (env: Env, id: unknown) =>
  env.s.board.roads.find((v) => v.id === id);
const lasting = (p: Player, role: unknown) =>
  p.persistent.find((v) => v.roleId === role);
export const unlockedLevels = (env: Env, p: Player, company: string) =>
  Array.from(
    { length: env.api.triggerLevel(p, company) },
    (_, i) => i + 1,
  ).filter((level) => env.api.unlocked(company, level));
export const zoneValue = (env: Env, p: Player, name: string): any => {
  const def = env.zones[name];
  if (!def || !Object.hasOwn(env.zones, name))
    throw new PackError(`没有叫「${name}」的记录`);
  if (def.variable) {
    if (def.see === "self") {
      hideComparison();
      if (p.id !== env.id) throw new PackError("只能读取自己的私密变量");
    }
    const target = holder(env.s, p, def.variable);
    return readVariable(
      env.s,
      def,
      target.fanState?.[variableHome(env.s, env.module, name, def.variable)]?.[
        name
      ],
      env.module,
    );
  }
  const kept = p.fanState?.[env.module]?.[name];
  if (kept !== undefined) return kept;
  return def.start === undefined ? 0 : def.start;
};
const reward = (v: unknown): Reward => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new PackError("这里应该是一份资源，比如 {cash: 3}");
  return Object.fromEntries(
    RESOURCES.flatMap((r) => {
      const n = Number((v as Reward)[r] ?? 0);
      return n ? [[r, n]] : [];
    }),
  );
};
const without = (from: any[], gone: any[]) => {
  const left = [...from];
  for (const v of gone) {
    const i = left.indexOf(v);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
};
/** A kind of special influence of this card, as the table names it. */
export const kindOf = (env: Env, name: unknown) => {
  if (!env.pieces?.includes(String(name)))
    throw new PackError(`没有叫「${name}」的特殊影响力`);
  return `${env.module}/${name}`;
};
/** The slots with pieces of a kind: one's own, anybody's or those of one. */
export const ownPieces = (env: Env, name: unknown, whose: unknown = "self") => {
  const kind = kindOf(env, name);
  if (whose === "any") return piecesOf(env.s, undefined, kind);
  if (whose === "opponent")
    return piecesOf(env.s, undefined, kind).filter(
      (slot) => pieceAt(env.s, slot)!.by !== env.id,
    );
  return piecesOf(env.s, whose === "self" ? env.id : who(env, whose).id, kind);
};
/** Named cards are offered without being in the market or the deck. */
export const buildFrom = (v: any) =>
  v?.cards
    ? { ...v, source: "special", cards: list(v.cards).map((c) => `${c}@0`) }
    : (v ?? {});
const sized = (v: any[]) => {
  if (v.length > LIMIT) throw new PackError("一组里的东西太多");
  return v;
};

export const VALUES: Record<string, Value> = {
  me: { label: "我", run: (e) => e.id },
  others: {
    label: "所有对手",
    run: (e) => e.s.players.filter((p) => p.id !== e.id).map((p) => p.id),
  },
  teammates: { label: "队友（不算我）", run: (e) => partners(e.s, e.id) },
  otherTeams: {
    label: "别的队的玩家",
    run: (e) => {
      const own = partners(e.s, e.id);
      return e.s.players
        .map((p) => p.id)
        .filter((id) => id !== e.id && !own.includes(id));
    },
  },
  players: { label: "所有玩家", run: (e) => e.s.players.map((p) => p.id) },
  turnOrder: {
    label: "所有玩家，从起始玩家开始",
    run: (e) => turn(e.s, e.s.first),
  },
  fromMe: { label: "所有玩家，从我开始", run: (e) => turn(e.s, e.me.seat) },
  self: { label: "这张角色牌", run: (e) => e.self ?? null },
  round: { label: "现在是第几回合", run: (e) => e.s.round },
  totalRounds: { label: "一共几回合", run: (e) => lastRound(e.s) },
  playerCount: { label: "玩家人数", run: (e) => e.s.players.length },
  activePlayer: {
    label: "正在行动的玩家",
    run: (e) => e.s.players[e.s.active].id,
  },
  startPlayer: {
    label: "起始玩家",
    run: (e) => e.s.players[e.s.first].id,
  },
  expansion: { label: "开了企业扩展", run: (e) => e.s.expansion },
  infected: { label: "开了感染者之城", run: (e) => !!e.s.oripathy },
  roleBlocked: { label: "本轮禁用角色", run: (e) => e.s.roleBlocked },
  basics: { label: "三种基础资源", run: () => [...BASIC] },
  nodes: { label: "所有资源点", run: (e) => e.s.board.nodes.map((v) => v.id) },
  roads: { label: "所有航道", run: (e) => e.s.board.roads.map((v) => v.id) },
  sites: {
    label: "所有资源点和航道",
    run: (e) => [...e.s.board.nodes, ...e.s.board.roads].map((v) => v.id),
  },
  regions: {
    label: "所有区块",
    run: (e) => e.api.regions(e.s).map((v) => v.region),
  },
  companies: { label: "场上的企业", run: (e) => [...e.s.activeEnterprises] },
  allCompanies: {
    label: "这局可能出现的全部企业",
    run: (e) => [...new Set(e.api.companies)],
  },
  market: {
    label: "供应区的设施",
    run: (e) => e.s.market.map((v) => v.split("@")[0]),
  },
  patterns: { label: "场上的城市样式", run: (e) => [...e.s.patterns] },
};

/**
 * Added after packs were already going round: one that gave a formula of its
 * own such a name stays good, and its own formula is the one that counts.
 */
export const LATER = new Set([
  "teammates",
  "otherTeams",
  "goods",
  "chose",
  "pieces",
  "piecesLeft",
  "height",
  "held",
  "levels",
  "canSpecial",
  "nextTo",
  "guests",
  "kept",
  "markedPlace",
  "canExplore",
  "canMoveCity",
]);

const P = (label: string, run: (p: Player, env: Env) => any): Prop => ({
  of: "玩家",
  label,
  run: (env, v) => run(seat(env, v), env),
});
export const PROPS: Record<string, Prop> = {
  ...Object.fromEntries(
    RESOURCES.map((r) => [r, P(RESOURCE_NAMES[r], (p) => p.wallet[r])]),
  ),
  basicTotal: P("基础资源合计", (p) =>
    BASIC.reduce((n, r) => n + p.wallet[r], 0),
  ),
  name: P("名字", (p) => p.name),
  team: P("第几队（没有分队时是 0）", (p, e) => (teamOf(e.s, p.id) ?? -1) + 1),
  total: P(
    "终局总分（算完分之前是现在的分数）",
    (p, e) =>
      e.s.finalScores.find((v) => v.playerId === p.id)?.total ?? p.wallet.score,
  ),
  stock: P("手里剩的玩家标记", (p, e) => e.api.stock(e.s, p.id)),
  city: P("城市停在哪里", (p) => p.city),
  hand: P("手牌", (p) => [...p.hand]),
  discard: P("弃牌", (p) => [...p.discard]),
  recallable: P("能收回的弃牌", (p, e) => e.api.recallable(p)),
  field: P("留场的角色", (p) => p.persistent.map((v) => v.roleId)),
  removed: P("移出游戏的角色", (p) => [...p.removed]),
  selected: P("本回合盖放的角色", (p) => p.selected),
  covered: P("额外盖放的牌", (p) => [...(p.coveredFlows ?? [])]),
  cells: P("建了设施的城市格", (p) => Object.keys(p.built)),
  facilities: P("城市里的设施", (p) =>
    Object.values(p.built).map((v) => v.cardId),
  ),
  plans: P("自己的图纸（设施）", (p) =>
    (p.oripathy?.blueprint ?? []).map((v) => v.split("@")[0]),
  ),
  stacks: P("叠建过的城市格", (p) =>
    Object.keys(p.built).filter((cell) => p.built[cell].layers?.length),
  ),
  claims: P("宣告过的样式（宣告几次算几个）", (p) =>
    p.claims.map((v) => v.patternId),
  ),
  roleUsed: P("本轮用过角色", (p) => p.roleUsedThisTurn),
  turnBlocked: P("本轮不能用角色", (p) => !!p.oripathy?.turnBlocked),
  cityRemovals: P(
    "本回合移动城市移除了几个影响力",
    (p) => p.fanCityRemovals ?? 0,
  ),
  removedBy: P("本回合移除过我影响力的对手", (p) => [...(p.removedBy ?? [])]),
  bannedTactics: P("不能再用计谋的角色", (p, e) => [
    ...new Set([
      ...(p.disabledTactics ?? []),
      ...[
        ...p.hand,
        ...p.discard,
        ...p.persistent.map((v) => v.roleId),
        ...(p.coveredFlows ?? []),
      ].filter((r) => e.api.tacticBanned(p, r)),
    ]),
  ]),
  expertMarks: P("企业家牌上的标记", (p) => p.oripathy?.markers ?? 0),

  site: { of: "影响力格子", label: "在哪个位置", run: (_, v) => parts(v)[0] },
  owner: {
    of: "影响力格子",
    label: "是谁的影响力",
    run: (e, v) => {
      const [site, index] = parts(v);
      return e.s.sites[site]?.slots[index] ?? null;
    },
  },
  slotText: {
    of: "影响力格子",
    label: "格子的叫法",
    run: (e, v) => e.api.slotText(String(v)),
  },
  ownedText: {
    of: "影响力格子",
    label: "格子的叫法，带上是谁的",
    run: (e, v) => e.api.ownedSlotText(e.s, String(v)),
  },
  security: {
    of: "影响力格子",
    label: "是不是岩蹄安保",
    run: (e, v) => !!e.s.oripathy?.security.includes(String(v)),
  },
  piece: {
    of: "影响力格子",
    label: "是哪一种特殊影响力（普通的是空）",
    run: (e, v) => {
      const kind = pieceAt(e.s, String(v))?.kind;
      if (!kind) return "";
      return kind.startsWith(`${e.module}/`)
        ? kind.slice(e.module.length + 1)
        : kind;
    },
  },

  resource: {
    of: "位置",
    label: "产出哪种资源",
    run: (e, v) => e.s.sites[String(v)]?.resource ?? null,
  },
  amount: {
    of: "位置",
    label: "产出几个",
    run: (e, v) => e.s.sites[String(v)]?.amount ?? 0,
  },
  region: {
    of: "位置",
    label: "在哪个区块",
    run: (e, v) => (node(e, v) ?? road(e, v))?.region ?? null,
  },
  isRoad: { of: "位置", label: "是不是航道", run: (e, v) => !!road(e, v) },
  publicRoad: {
    of: "位置",
    label: "是不是公路",
    run: (e, v) => !!e.s.sites[String(v)]?.publicRoad,
  },
  roadsOf: {
    of: "位置",
    label: "相邻的航道",
    run: (e, v) =>
      e.s.board.roads.filter((r) => r.nodes.includes(v)).map((r) => r.id),
  },
  ends: {
    of: "位置",
    label: "航道连着的资源点",
    run: (e, v) => [...(road(e, v)?.nodes ?? [])],
  },
  owners: {
    of: "位置",
    label: "这里有谁的影响力",
    run: (e, v) => [
      ...new Set((e.s.sites[String(v)]?.slots ?? []).filter(Boolean)),
    ],
  },

  regionSites: {
    of: "区块",
    label: "区块里的位置",
    run: (e, v) => e.api.regions(e.s).find((r) => r.region === v)?.sites ?? [],
  },
  leaders: {
    of: "区块",
    label: "影响力最多的玩家",
    run: (e, v) =>
      e.api.regions(e.s).find((r) => r.region === v)?.leaders ?? [],
  },
  controller: {
    of: "区块",
    label: "现在归谁控制",
    run: (e, v) =>
      e.api.regions(e.s).find((r) => r.region === v)?.winner ?? null,
  },

  roleName: {
    of: "角色",
    label: "角色名",
    run: (e, v) => e.api.roleCard(v)?.name ?? String(v),
  },
  roleImage: {
    of: "角色",
    label: "角色牌图",
    run: (e, v) => e.api.roleCard(v)?.image,
  },
  isStarting: {
    of: "角色",
    label: "是不是初始角色",
    run: (e, v) => e.api.startingRole(v),
  },
  canRetire: {
    of: "角色",
    label: "能不能退役",
    run: (e, v) => e.api.canRetire(v),
  },

  facilityName: {
    of: "设施",
    label: "设施名",
    run: (e, v) => e.api.facility(v)?.name ?? String(v),
  },
  facilityImage: {
    of: "设施",
    label: "设施牌图",
    run: (e, v) => e.api.facility(v)?.image,
  },
  points: {
    of: "设施",
    label: "设施分数",
    run: (e, v) => e.api.facility(v)?.points ?? 0,
  },
  color: {
    of: "设施",
    label: "设施颜色",
    run: (e, v) => e.api.facility(v)?.color ?? null,
  },
  unique: {
    of: "设施",
    label: "是不是唯一设施",
    run: (e, v) => !!e.api.facility(v)?.unique,
  },
  cashCost: {
    of: "设施",
    label: "牌面上的金券造价",
    run: (e, v) => e.api.facility(v)?.cashCost ?? 0,
  },
  exclusive: {
    of: "设施",
    label: "是不是专属设施",
    run: (e, v) => !!e.api.facility(v)?.special,
  },
  hasEntry: {
    of: "设施",
    label: "有没有入场效果",
    run: (e, v) => (e.api.facility(v)?.effect ?? "none") !== "none",
  },

  companyName: {
    of: "企业",
    label: "企业名",
    run: (e, v) => e.api.enterpriseName(v),
  },
  companyImage: {
    of: "企业",
    label: "企业牌图",
    run: (e, v) => e.api.enterpriseImage(e.s, v),
  },
  levelLimit: {
    of: "企业",
    label: "现在最高能到几级",
    run: (e, v) => e.api.companyLimit(v),
  },

  patternName: {
    of: "城市样式",
    label: "样式名",
    run: (e, v) => e.api.pattern(v)?.name ?? String(v),
  },
  patternImage: {
    of: "城市样式",
    label: "样式牌图",
    run: (e, v) => e.api.pattern(v)?.image,
  },
  patternLevel: {
    of: "城市样式",
    label: "样式等级",
    run: (e, v) => e.api.pattern(v)?.level ?? 0,
  },

  resourceName: {
    of: "资源",
    label: "资源名",
    run: (_, v) => RESOURCE_NAMES[v as Resource] ?? String(v),
  },
};

import { entityFunctions } from "./entities.ts";
import { deckFunctions } from "./decks.ts";
import { statusStacks } from "./status.ts";
export const FUNCS: Record<string, Func> = {
  ...entityFunctions,
  ...deckFunctions,
  stacks: {
    label: "状态层数",
    use: "stacks('名称', 玩家?, 宿主?)",
    run: (env, name, p, host) =>
      statusStacks(
        env.s,
        env.module,
        who(env, p).id,
        String(name),
        host === undefined ? undefined : String(host),
      ),
  },
  count: { label: "有几个", use: "count(一组)", run: (_, v) => list(v).length },
  any: {
    label: "有没有",
    use: "any(一组, x => 条件)",
    run: (_, v, f) => (f ? list(v).some((x) => fn(f)(x)) : list(v).length > 0),
  },
  all: {
    label: "是不是全都",
    use: "all(一组, x => 条件)",
    run: (_, v, f) => list(v).every((x) => fn(f)(x)),
  },
  filter: {
    label: "挑出",
    use: "filter(一组, x => 条件)",
    run: (_, v, f) => list(v).filter((x) => fn(f)(x)),
  },
  map: {
    label: "逐个换成",
    use: "map(一组, x => 算式)",
    run: (_, v, f) => list(v).map((x) => fn(f)(x)),
  },
  flat: {
    label: "把几组合成一组",
    use: "flat(一组, x => 一组)",
    run: (_, v, f) => {
      const result: any[] = [];
      for (const x of list(v)) {
        const part = f ? list(fn(f)(x)) : x;
        if (Array.isArray(part)) result.push(...part);
        else result.push(part);
        sized(result);
      }
      return result;
    },
  },
  sum: {
    label: "加起来",
    use: "sum(一组, x => 数)",
    run: (_, v, f) => list(v).reduce((n, x) => n + Number(f ? fn(f)(x) : x), 0),
  },
  unique: {
    label: "去掉重复的",
    use: "unique(一组)",
    run: (_, v) => [...new Set(list(v))],
  },
  without: {
    label: "拿掉",
    use: "without(一组, 要拿掉的)",
    run: (_, v, gone) => without(list(v), Array.isArray(gone) ? gone : [gone]),
  },
  tally: {
    label: "同样的有几个",
    use: "tally(一组, 哪个)",
    run: (_, v, x) => list(v).filter((y) => y === x).length,
  },
  first: {
    label: "第一个",
    use: "first(一组)",
    run: (_, v) => list(v)[0] ?? null,
  },
  at: {
    label: "第几个（从 0 数），或记录里的某一项",
    use: "at(一组, 0)",
    run: (_, v, i) =>
      Array.isArray(v)
        ? (v[Number(i)] ?? null)
        : v && typeof v === "object" && Object.hasOwn(v, String(i))
          ? v[String(i)]
          : null,
  },
  put: {
    label: "改记录里的某一项",
    use: "put(记录, 名字, 值)",
    run: (_, v, key, value) => {
      if (Array.isArray(v))
        return v.map((x, i) => (i === Number(key) ? value : x));
      if (String(key) === "__proto__") throw new PackError("名字不能这样写");
      return { ...(v && typeof v === "object" ? v : {}), [String(key)]: value };
    },
  },
  range: {
    label: "从几到几",
    use: "range(1, 5)",
    run: (_, a, b) =>
      sized(
        Array.from(
          {
            length: Math.min(LIMIT, Math.max(0, Number(b) - Number(a) + 1)),
          },
          (_x, i) => Number(a) + i,
        ),
      ),
  },
  copies: {
    label: "同样的来几个",
    use: "copies(哪个, 几个)",
    run: (_, v, n) =>
      Array(Math.min(LIMIT, Math.max(0, Math.floor(Number(n) || 0)))).fill(v),
  },
  amounts: {
    label: "几个常用数量加最大值",
    use: "amounts(最多)",
    run: (_, most) =>
      [1, 2, 3, 4, 5, Number(most)].filter(
        (n, i, every) => n > 0 && n <= Number(most) && every.indexOf(n) === i,
      ),
  },
  min: {
    label: "最小的",
    use: "min(a, b)",
    run: (_, ...v) => Math.min(...v.flat().map(Number)),
  },
  max: {
    label: "最大的",
    use: "max(a, b)",
    run: (_, ...v) => Math.max(...v.flat().map(Number)),
  },
  some: {
    label: "某种资源几个",
    use: "some('rock', 2)",
    run: (_, key, n) => reward({ [String(key)]: Number(n) }),
  },

  influence: {
    label: "场上的影响力",
    use: "influence('any'／'self'／'opponent'／玩家, 位置)",
    run: (e, whose = "any", sites) =>
      e.api.occupied(e.s, String(whose), e.id, sites && list(sites)),
  },
  pieces: {
    label: "场上的特殊影响力",
    use: "pieces('名字', 'self'／'any'／'opponent'／玩家)",
    run: (e, name, whose = "self") => ownPieces(e, name, whose),
  },
  piecesLeft: {
    label: "特殊影响力还能放几个",
    use: "piecesLeft('名字', 玩家)",
    run: (e, name, p) => piecesLeft(e.s, who(e, p).id, kindOf(e, name)),
  },
  height: {
    label: "城市格里叠了几层设施",
    use: "height(格, 玩家)",
    run: (e, cell, p) => {
      const built = who(e, p).built[String(cell)];
      return built ? 1 + (built.layers?.length ?? 0) : 0;
    },
  },
  emptySlots: {
    label: "能放影响力的格子",
    use: "emptySlots(玩家, 位置)",
    run: (e, p, sites) =>
      e.api.emptySlots(e.s, who(e, p).id, sites && list(sites)),
  },
  moveTargets: {
    label: "这个影响力能移到哪些格子",
    use: "moveTargets(格子)",
    run: (e, slot) => {
      const [site, index] = parts(slot);
      const owner = e.s.sites[site]?.slots[index];
      return owner ? e.api.destinations(e.s, owner, String(slot)) : [];
    },
  },
  canMove: {
    label: "有没有能移动的影响力",
    use: "canMove(玩家)",
    run: (e, p) => e.api.canMoveInfluence(e.s, who(e, p).id),
  },
  canPay: {
    label: "付不付得起",
    use: "canPay({cash: 3}, 玩家)",
    run: (e, cost, p) => e.api.canPay(who(e, p), reward(cost)),
  },
  canBuild: {
    label: "有没有能建的设施",
    use: "canBuild({basicDiscount: 2})",
    run: (e, options = {}, without_) => {
      let table = e.s;
      if (without_) {
        const [site, index] = parts(without_);
        table = structuredClone(e.s);
        table.sites[site].slots[index] = null;
      }
      return e.api.buildOptions(table, e.id, buildFrom(options)).length > 0;
    },
  },
  held: {
    label: "某种资源有几个",
    use: "held('rock', 玩家)",
    run: (e, key, p) => who(e, p).wallet[String(key) as Resource] ?? 0,
  },
  levels: {
    label: "能触发哪几级特效",
    use: "levels(企业, 玩家)",
    run: (e, c, p) => unlockedLevels(e, who(e, p), String(c)),
  },
  canSpecial: {
    label: "样式有没有特殊行动，而且付得起",
    use: "canSpecial(样式)",
    run: (e, key) =>
      !!e.api.pattern(String(key)) && e.api.specialReady(e.me, String(key)),
  },
  nextTo: {
    label: "上下左右挨着的城市格",
    use: "nextTo(格)",
    run: (_, cell) => {
      const at = Number(cell);
      const [row, col] = [Math.floor(at / 3), at % 3];
      return Array.from({ length: 12 }, (_x, i) => i)
        .filter(
          (i) =>
            Math.abs(Math.floor(i / 3) - row) + Math.abs((i % 3) - col) === 1,
        )
        .map(String);
    },
  },
  guests: {
    label: "对手放在这张留场牌上的标记（是谁的）",
    use: "guests(角色, 玩家)",
    run: (e, role, p) => [
      ...(lasting(who(e, p), role ?? e.self)?.owners ?? []),
    ],
  },
  kept: {
    label: "留场牌记住的设施，拆掉了就是空",
    use: "kept(角色, 玩家)",
    run: (e, role, p) => {
      const owner = who(e, p);
      const v = lasting(owner, role ?? e.self);
      if (!v?.cell || (!owner.built[v.cell] && v.cell !== "instruction"))
        return null;
      return v.mortgageCardId ?? owner.built[v.cell].cardId;
    },
  },
  markedPlace: {
    label: "这张牌的指示物在哪个资源点",
    use: "markedPlace(角色, 玩家)",
    run: (e, role, p) =>
      e.s.placeMarks?.find(
        (v) => v.owner === who(e, p).id && v.role === (role ?? e.self),
      )?.place ?? null,
  },
  canExplore: {
    label: "有没有付得起路费的地方可以探索",
    use: "canExplore(玩家)",
    run: (e, p) => e.api.canExplore(e.s, who(e, p).id),
  },
  canMoveCity: {
    label: "城市有没有地方可以免费移动过去",
    use: "canMoveCity(玩家)",
    run: (e, p) => e.api.canMoveCity(e.s, who(e, p).id),
  },
  level: {
    label: "企业合作等级",
    use: "level(企业, 玩家)",
    run: (e, c, p) => who(e, p).enterprise[String(c)] ?? 0,
  },
  canTrigger: {
    label: "有特效能触发的企业",
    use: "canTrigger(玩家)",
    run: (e, p) =>
      e.s.activeEnterprises.filter(
        (c) => unlockedLevels(e, who(e, p), c).length > 0,
      ),
  },
  canUpgrade: {
    label: "还能提升的企业",
    use: "canUpgrade(玩家)",
    run: (e, p) =>
      e.s.activeEnterprises.filter(
        (c) => who(e, p).enterprise[c] < e.api.companyLimit(c),
      ),
  },
  marks: {
    label: "留场角色牌上的标记",
    use: "marks(角色, 玩家)",
    run: (e, role, p) => lasting(who(e, p), role ?? e.self)?.markers ?? 0,
  },
  inPlay: {
    label: "角色是不是留场",
    use: "inPlay(角色, 玩家)",
    run: (e, role, p) => !!lasting(who(e, p), role ?? e.self),
  },
  usedThisRound: {
    label: "这张留场牌本回合用过了",
    use: "usedThisRound(角色)",
    run: (e, role) => lasting(e.me, role ?? e.self)?.usedRound === e.s.round,
  },
  markCap: {
    label: "这张牌最多放几个标记",
    use: "markCap(角色)",
    run: (e, role) => e.api.markerCap(String(role)),
  },
  leavesWhenEmpty: {
    label: "没有标记时会不会离场",
    use: "leavesWhenEmpty(角色)",
    run: (e, role) => e.api.discardWhenEmpty(String(role)),
  },
  note: {
    label: "自己定的记录",
    use: "note('名字', 玩家)",
    run: (e, name, p) => zoneValue(e, who(e, p), String(name)),
  },
  goods: {
    label: "剧本自定的资源有几个",
    use: "goods('编号', 玩家)",
    run: (e, id, p) => who(e, p).goods?.[String(id)] ?? 0,
  },
  chose: {
    label: "一起选择时选了这一项的玩家",
    use: "chose(answers, '选项的名字')",
    run: (e, answers, value) =>
      e.s.players
        .map((p) => p.id)
        .filter(
          (id) =>
            answers &&
            typeof answers === "object" &&
            Object.hasOwn(answers, id) &&
            answers[id] === value,
        ),
  },
  card: {
    label: "本卡的另一张牌，或卡包里的企业",
    use: "card('名字')",
    run: (e, name) => {
      const id = e.cards[String(name)];
      if (!id) throw new PackError(`卡包里没有叫「${name}」的牌`);
      return id;
    },
  },
  canPlay: {
    label: "这张角色牌现在能不能用",
    use: "canPlay(角色, 'strategy', 玩家)",
    run: (e, role, side, p) =>
      e.api.canPlayRole(who(e, p).id, String(role), String(side)),
  },
  facilityAt: {
    label: "城市格里是哪张设施",
    use: "facilityAt(格, 玩家)",
    run: (e, cell, p) => who(e, p).built[String(cell)]?.cardId ?? null,
  },
  canDeclare: {
    label: "能不能宣告这个样式",
    use: "canDeclare(样式, 玩家)",
    run: (e, key, p) => e.api.canDeclare(who(e, p), String(key)),
  },
  canDock: {
    label: "城市能不能停到这里",
    use: "canDock(资源点)",
    run: (e, place) => e.api.canDock(e.s, e.id, String(place)),
  },
  side: {
    label: "某回合的抉择选了哪面",
    use: "side(3, 玩家)",
    run: (e, round, p) =>
      who(e, p).oripathy?.dilemmas.find((d) => d.round === Number(round))
        ?.side ?? null,
  },
  ready: {
    label: "某回合抉择的行动还没用",
    use: "ready(3, 玩家)",
    run: (e, round, p) => {
      const d = who(e, p).oripathy?.dilemmas.find(
        (v) => v.round === Number(round),
      );
      return !!d && d.marker && !d.used;
    },
  },
};

const named = (env: Env, name: string, args: any[]) => {
  const found = evaluate(formula(env.formulas[name]), {}, env, library);
  return typeof found === "function" ? found(...args) : found;
};
export const library: Library<Env> = {
  value(env, name) {
    if (Object.hasOwn(env.formulas ?? {}, name)) return named(env, name, []);
    if (name === "param") return 0;
    if (!Object.hasOwn(VALUES, name))
      throw new PackError(`没有叫「${name}」的东西`);
    return VALUES[name].run(env);
  },
  get(env, target, name) {
    if (Array.isArray(target) && (name === "count" || name === "length"))
      return target.length;
    if (!Object.hasOwn(PROPS, name))
      throw new PackError(`没有叫「${name}」的属性`);
    if (target === null || target === undefined) return null;
    return PROPS[name].run(env, target);
  },
  call(env, name, args) {
    if (Object.hasOwn(env.formulas ?? {}, name)) return named(env, name, args);
    if (!Object.hasOwn(FUNCS, name))
      throw new PackError(`没有叫「${name}」的算法`);
    return FUNCS[name].run(env, ...args);
  },
};
export { list as asList, reward as asReward, who as seatOf };
