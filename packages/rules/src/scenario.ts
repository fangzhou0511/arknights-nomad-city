/**
 * What a table may play differently from the printed rules. A scenario only
 * holds data, and only what differs: a game without it is an official one,
 * so older saves and journals need nothing.
 */
import {
  BASE_ROLES,
  boardFor,
  DEFAULT_REGION_POINTS,
  dilemmaRounds,
  FACILITY_BY_ID,
  OFFICIAL_NUMBERS,
  PATTERN_BY_ID,
  redZoneOpensAt,
  RESOURCE_NAMES,
} from "./data.ts";
import { boardFrom, regionOf } from "./board-map.ts";
import { fanContent, fanModule, isFanId } from "./fan/index.ts";
import { scenarioIds, scriptShortages } from "./fan/script.ts";
import { PackError } from "./mods/formula.ts";
import { originals, type Replaceable } from "./mods/originals.ts";
import type {
  BoardDef,
  MapDef,
  ScoredResource,
  SeatCount,
  TableRules,
  TieBreak,
} from "./types.ts";

export const SCENARIO_FORMAT = "nomad-scenario/1";
export type Scenario = {
  format: typeof SCENARIO_FORMAT;
  name: string;
  author?: string;
  note?: string;
  rules: TableRules;
};
export type RuleProblem = { at: string; text: string };
export type RuleDifference = { label: string; from: string; to: string };
export type TableMode = {
  expansion?: boolean;
  oripathy?: boolean;
  expert?: boolean;
  fanCards?: readonly string[];
};
type Seats = SeatCount;
/** What the printed maps are for, and what a map of one's own may be for. */
const SEATS: Seats[] = [2, 3, 4];
export const ALL_SEATS: Seats[] = [2, 3, 4, 5, 6];

/** Lowest and highest value of every number, and how it is said. */
export const RULE_NUMBERS = {
  rounds: { label: "总回合数", unit: " 回合", low: 4, high: 12 },
  laps: { label: "每回合行动", unit: " 轮", low: 1, high: 3 },
  tokens: { label: "每人玩家标记", unit: " 个", low: 10, high: 60 },
  supply: { label: "设施供应区", unit: " 张", low: 3, high: 8 },
  cityCost: {
    label: "城市移动花费",
    unit: ` ${RESOURCE_NAMES.ore}`,
    low: 0,
    high: 9,
  },
  toll: {
    label: "航道路费",
    unit: ` ${RESOURCE_NAMES.cash}`,
    low: 0,
    high: 9,
  },
  harvests: { label: "每回合采集", unit: " 次", low: 0, high: 3 },
} as const;
export const FUNDS_RANGE = [0, 60] as const;
export const RED_RANGE = [1, 12] as const;
export const RATE_RANGE = [0, 50] as const;
export const REGION_RANGE = [0, 20] as const;
export const SCORED: ScoredResource[] = [
  "rock",
  "ore",
  "iron",
  "prime",
  "cash",
];
export const TIES = {
  none: "谁也不得分",
  all: "并列的都得满分",
  half: "并列的各得一半（舍去零头）",
} as const;
export const TIE_BREAKS: Record<TieBreak, string> = {
  cash: "金券",
  prime: "至纯源石",
  rock: "源岩",
  ore: "源石",
  iron: "异铁",
  facilities: "设施数量",
  claims: "宣告样式次数",
  influence: "地图上的影响力",
};
export const PATTERN_RANGE = [
  [1, 8],
  [0, 4],
] as const;
/** A dilemma may be moved to any round, or left out with 0. */
export const DILEMMA_RANGE = [0, 12] as const;
export const DILEMMA_NAMES = ["第一次", "第二次", "第三次", "第四次"];
/** Fewest left of what every game needs. */
const FEWEST = { hand: 3, tiles: 20 };

/** The rules of a table with everything filled in. */
export function rulesFor(rules: TableRules | undefined, players: number) {
  return {
    rounds: rules?.rounds ?? OFFICIAL_NUMBERS.rounds,
    laps: rules?.laps ?? OFFICIAL_NUMBERS.laps,
    tokens: rules?.tokens ?? OFFICIAL_NUMBERS.tokens,
    supply: rules?.supply ?? OFFICIAL_NUMBERS.supply,
    cityCost: rules?.cityCost ?? OFFICIAL_NUMBERS.cityCost,
    toll: rules?.toll ?? OFFICIAL_NUMBERS.toll,
    harvests: rules?.harvests ?? OFFICIAL_NUMBERS.harvests,
    dilemmas: dilemmaRounds(rules),
    patterns: rules?.patterns ?? OFFICIAL_NUMBERS.patterns,
    funds: rules?.funds?.[players as Seats] ?? officialFunds(players),
    redZone: redZoneOpensAt(players, rules),
    banned: rules?.banned ?? [],
    rates: { ...OFFICIAL_NUMBERS.rates, ...rules?.rates },
    regionPoints: { ...OFFICIAL_NUMBERS.regionPoints, ...rules?.regionPoints },
    ties: rules?.ties ?? OFFICIAL_NUMBERS.ties,
    tieBreak: rules?.tieBreak ?? OFFICIAL_NUMBERS.tieBreak,
  };
}
/** The scenario a table's cards bring, with the host's own changes on top. */
export function tableRules(
  rules: TableRules | undefined,
  fanCards: readonly string[] | undefined,
): TableRules | undefined {
  const [script] = scenarioIds(fanCards);
  const own = script && fanModule(script)?.scenario?.rules;
  if (!own || !rules) return own || rules;
  const both: Record<string, unknown> = { ...own, ...rules };
  for (const key of KEYED)
    if (own[key] && rules[key])
      both[key] = Object.assign({}, own[key], rules[key]);
  return both as TableRules;
}
export const officialFunds = (players: number): readonly number[] =>
  OFFICIAL_NUMBERS.funds[players as Seats];

/** Every rule written out as printed; plays exactly like no rules at all. */
export const officialRules = (): Required<TableRules> => ({
  rounds: OFFICIAL_NUMBERS.rounds,
  laps: OFFICIAL_NUMBERS.laps,
  tokens: OFFICIAL_NUMBERS.tokens,
  supply: OFFICIAL_NUMBERS.supply,
  cityCost: OFFICIAL_NUMBERS.cityCost,
  toll: OFFICIAL_NUMBERS.toll,
  harvests: OFFICIAL_NUMBERS.harvests,
  dilemmas: [...OFFICIAL_NUMBERS.dilemmas],
  patterns: [...OFFICIAL_NUMBERS.patterns],
  funds: Object.fromEntries(ALL_SEATS.map((n) => [n, [...officialFunds(n)]])),
  redZone: Object.fromEntries(ALL_SEATS.map((n) => [n, redZoneOpensAt(n)])),
  banned: [],
  rates: { ...OFFICIAL_NUMBERS.rates },
  regionPoints: { ...OFFICIAL_NUMBERS.regionPoints },
  ties: OFFICIAL_NUMBERS.ties,
  tieBreak: [...OFFICIAL_NUMBERS.tieBreak],
});

export type BanKind = keyof ReturnType<typeof originals>;
export const BAN_KINDS: { id: BanKind; name: string }[] = [
  { id: "role", name: "角色" },
  { id: "facility", name: "设施" },
  { id: "pattern", name: "城市样式" },
  { id: "company", name: "合作企业" },
  { id: "entrepreneur", name: "企业家" },
];
/** The regions of the printed maps, or of a scenario's own, in order. */
export const regionNames = (maps?: readonly MapDef[]): string[] =>
  [
    ...new Set(
      maps?.length
        ? maps.flatMap((m) =>
            [...m.nodes, ...m.roads].map((v) => regionOf(v.id)),
          )
        : SEATS.flatMap((n) => boardFor(n).nodes.map((v) => v.region)),
    ),
  ]
    .filter((v) => /^[A-Z]$/.test(v))
    .sort();
/** The maps a table's scenario brings along, if it has any. */
export const ownMaps = (fanCards: readonly string[] | undefined) => {
  const [script] = scenarioIds(fanCards);
  const maps = script ? fanModule(script)?.scenario?.maps : undefined;
  return maps?.length ? maps : undefined;
};
/** The player counts a table with these cards can be opened for. */
export const seatsOf = (fanCards: readonly string[] | undefined): Seats[] => {
  const maps = ownMaps(fanCards);
  const [script] = scenarioIds(fanCards);
  const teams = script ? fanModule(script)?.scenario?.teams?.count : undefined;
  return (
    maps
      ? ALL_SEATS.filter((n) => maps.some((m) => m.seats.includes(n)))
      : SEATS
  ).filter((n) => evenTeams(n, teams));
};
/** Why a table with these cards cannot be for so many players. */
export function seatTrouble(
  players: number,
  fanCards: readonly string[] | undefined,
): string | undefined {
  const seats = seatsOf(fanCards);
  if ((seats as number[]).includes(players)) return undefined;
  const maps = ownMaps(fanCards);
  if (!maps && players > 4) return "5 人以上要有自带地图的剧本";
  const drawn = !maps || maps.some((m) => m.seats.includes(players));
  return `这个剧本${drawn ? "要分队，" : "的地图"}只能 ${seats.join("、")} 人玩`;
}
/** Every team needs as many as the others, and at least two. */
export const evenTeams = (players: number, teams = 1) =>
  teams === 1 || (players % teams === 0 && players > teams);
/** The board of a game; none when the scenario has no map for so many. */
export function boardOf(
  players: number,
  fanCards: readonly string[] | undefined,
): BoardDef | undefined {
  const maps = ownMaps(fanCards);
  if (!maps) return boardFor(players);
  const map = maps.find((m) => m.seats.includes(players));
  return map && boardFrom(map);
}
export const bannable = (kind: BanKind): Replaceable[] => originals()[kind];
const cardOf = (id: string) =>
  BAN_KINDS.map(({ id: kind }) =>
    originals()[kind].find((card) => card.id === id),
  ).find(Boolean);
export const bannedName = (id: string) => cardOf(id)?.name ?? id;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** A problem's place in words, such as 起始金券（3 人局）. */
export function ruleName(at: string): string {
  const [key, seats] = at.split(".");
  const name = Object.hasOwn(RULE_NUMBERS, key)
    ? RULE_NUMBERS[key as keyof typeof RULE_NUMBERS].label
    : {
        dilemmas: "企业家抉择",
        patterns: "城市样式",
        funds: "起始金券",
        redZone: "红区开放",
        banned: "禁用卡",
        rates: "资源换分",
        regionPoints: "区块分数",
        ties: "区块并列",
        tieBreak: "同分时比较",
      }[key];
  if (!name) return "规则";
  if (key === "rates" && seats)
    return `${name}（${RESOURCE_NAMES[seats as ScoredResource] ?? seats}）`;
  if (key === "regionPoints" && seats) return `${name}（${seats} 区）`;
  return ["funds", "redZone"].includes(key) && seats
    ? `${name}（${seats} 人局）`
    : name;
}
/** Lists what is wrong with a set of rules; none means it can be read. */
export function inspectRules(value: unknown): RuleProblem[] {
  const problems: RuleProblem[] = [];
  const say = (at: string, text: string) => void problems.push({ at, text });
  if (!isRecord(value)) return [{ at: "", text: "规则应为一组设置" }];
  const number = (v: unknown, at: string, low: number, high: number) => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < low || v > high)
      say(at, `应为 ${low} 到 ${high} 的整数`);
  };
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (Object.hasOwn(RULE_NUMBERS, key)) {
      const { low, high } = RULE_NUMBERS[key as keyof typeof RULE_NUMBERS];
      number(v, key, low, high);
    } else if (key === "dilemmas") {
      if (!Array.isArray(v) || v.length !== 4)
        say(key, "应为四次抉择各在哪回合");
      else {
        v.forEach((n, i) => number(n, `${key}.${i}`, ...DILEMMA_RANGE));
        const held = v.filter((n) => n !== 0);
        if (held.some((n, i) => i > 0 && n <= held[i - 1]))
          say(key, "后一次抉择要比前一次晚");
      }
    } else if (key === "patterns") {
      if (!Array.isArray(v) || v.length !== 2) say(key, "应为一级和二级各几张");
      else
        v.forEach((n, i) =>
          number(n, `${key}.${i}`, PATTERN_RANGE[i][0], PATTERN_RANGE[i][1]),
        );
    } else if (key === "funds" || key === "redZone") {
      if (!isRecord(v)) {
        say(key, "应按人数分别填写");
        continue;
      }
      for (const [seats, set] of Object.entries(v)) {
        const at = `${key}.${seats}`;
        if (!ALL_SEATS.includes(Number(seats) as Seats))
          say(at, "只有 2 到 6 人局");
        else if (key === "redZone") number(set, at, ...RED_RANGE);
        else if (!Array.isArray(set) || set.length !== Number(seats))
          say(at, `应为 ${seats} 位玩家各自的金券`);
        else set.forEach((n, i) => number(n, `${at}.${i}`, ...FUNDS_RANGE));
      }
    } else if (key === "rates" || key === "regionPoints") {
      if (!isRecord(v)) {
        say(key, "应为一组数");
        continue;
      }
      for (const [name, n] of Object.entries(v)) {
        const at = `${key}.${name}`;
        if (
          key === "rates"
            ? !SCORED.includes(name as ScoredResource)
            : !/^[A-Z]$/.test(name)
        )
          say(key, `没有「${name.slice(0, 20)}」`);
        else {
          const [low, high] = key === "rates" ? RATE_RANGE : REGION_RANGE;
          number(n, at, low, high);
        }
      }
    } else if (key === "ties") {
      if (typeof v !== "string" || !Object.hasOwn(TIES, v))
        say(key, "没有这种算法");
    } else if (key === "tieBreak") {
      if (!Array.isArray(v)) say(key, "应为一组比较项");
      else if (new Set(v).size !== v.length) say(key, "有重复的比较项");
      else if (
        v.some((x) => typeof x !== "string" || !Object.hasOwn(TIE_BREAKS, x))
      )
        say(key, "没有这种比较项");
    } else if (key === "banned") {
      if (!Array.isArray(v)) say(key, "应为一组卡");
      else if (new Set(v).size !== v.length) say(key, "有重复的卡");
      else
        v.forEach((id, i) => {
          if (typeof id !== "string" || !cardOf(id))
            say(`${key}.${i}`, "没有这张官方卡，或不能禁用");
        });
    } else say(key, `没有「${key.slice(0, 40)}」这项规则`);
  }
  return problems;
}

/** Rules kept as a table of their own, where each entry stands alone. */
const KEYED: (keyof TableRules)[] = [
  "funds",
  "redZone",
  "rates",
  "regionPoints",
];
/** Leaves out what is as printed; `undefined` when nothing differs. */
export function tidyRules(rules: TableRules): TableRules | undefined {
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const official = officialRules();
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(official) as (keyof TableRules)[]) {
    const v = rules[key];
    if (v === undefined || same(v, official[key])) continue;
    if (!KEYED.includes(key)) {
      out[key] = structuredClone(v);
      continue;
    }
    const usual = official[key] as Record<string, unknown>;
    const changed = Object.entries(v).filter(
      ([name, set]) =>
        !same(
          set,
          usual[name] ??
            (key === "regionPoints" ? DEFAULT_REGION_POINTS : undefined),
        ),
    );
    if (changed.length) out[key] = structuredClone(Object.fromEntries(changed));
  }
  return Object.keys(out).length ? (out as TableRules) : undefined;
}

/** Why a table cannot be played like this; each line says what is short. */
export function shortages(
  rules: TableRules | undefined,
  mode: TableMode,
  players: number,
): string[] {
  const scripts = scenarioIds(mode.fanCards);
  if (scripts.length > 1) return ["一局只能用一个剧本"];
  const board = boardOf(players, mode.fanCards);
  if (!board)
    return [`这个剧本的地图只能 ${seatsOf(mode.fanCards).join("、")} 人玩`];
  if (!seatsOf(mode.fanCards).includes(players as Seats))
    return [`这个剧本要分队，只能 ${seatsOf(mode.fanCards).join("、")} 人玩`];
  const now = tableRules(rules, mode.fanCards);
  const way = now?.banned?.length
    ? "请少禁用一些"
    : "请减少人数，或加几张同人卡";
  return [
    ...cardShortages(now, mode, players).map((text) => `${text}，${way}`),
    ...(scripts.length
      ? scriptShortages(scripts[0], board.nodes, players)
      : []),
  ];
}
function cardShortages(
  rules: TableRules | undefined,
  mode: TableMode,
  players: number,
): string[] {
  const out: string[] = [];
  if (!rules) return out;
  const expansion = !!mode.expansion || !!mode.oripathy;
  const { banned, patterns } = rulesFor(rules, players);
  const fan = fanContent(mode.fanCards);
  const inGame = (card: Replaceable) =>
    card.needs === null ||
    (card.needs === "expansion" ? expansion : !!mode[card.needs]);
  /** A card of one's own in an official one's place comes in all the same. */
  const left = (kind: BanKind) =>
    originals()
      [kind].filter(inGame)
      .filter((c) => !banned.includes(c.id) || fan.replaced.includes(c.id));
  const starting = left("role").filter((c) =>
    BASE_ROLES.some((r) => r.id === c.id),
  ).length;
  if (starting < FEWEST.hand)
    out.push(`初始角色只剩 ${starting} 张，至少留 ${FEWEST.hand} 张`);
  const tiles = left("facility").reduce(
    (n, c) => n + FACILITY_BY_ID[c.id].copies,
    0,
  );
  if (tiles < FEWEST.tiles)
    out.push(`设施只剩 ${tiles} 张，至少留 ${FEWEST.tiles} 张`);
  const styles = [
    ...left("pattern").map((c) => c.id),
    ...(expansion ? fan.patterns : []),
  ];
  if (!expansion) {
    if (!styles.length) out.push("城市样式至少留 1 张");
  } else
    for (const level of [1, 2] as const) {
      const n = styles.filter((id) => PATTERN_BY_ID[id].level === level).length;
      if (n < patterns[level - 1])
        out.push(
          `${level === 1 ? "一" : "二"}级样式只剩 ${n} 张，要放 ${patterns[level - 1]} 张`,
        );
    }
  if (expansion) {
    const n = left("company").length + fan.companies.length;
    const need = companiesNeeded(players);
    if (n < need) out.push(`合作企业只剩 ${n} 家，至少留 ${need} 家`);
  }
  if (mode.oripathy && mode.expert) {
    const n = left("entrepreneur").length + fan.entrepreneurs.length;
    if (n < players) out.push(`企业家只剩 ${n} 位，至少留 ${players} 位`);
  }
  return out;
}
/** The shortages at any of the player counts a table may still end up with. */
export const tableShortages = (
  rules: TableRules | undefined,
  mode: TableMode,
  players?: number | null,
) => [
  ...new Set(
    (players ? [players] : seatsOf(mode.fanCards)).flatMap((n) =>
      shortages(rules, mode, n),
    ),
  ),
];
/** Two players keep two companies each; at three, one more joins the table. */
const companiesNeeded = (players: number) =>
  players === 2 ? 4 : players === 3 ? 4 : players;
/** How many companies each player chooses from while there are enough. */
export function companiesShown(players: number, deck: number): number {
  const printed = players === 2 ? 4 : 2;
  return Math.min(
    printed,
    Math.floor((deck - (players === 3 ? 1 : 0)) / players),
  );
}

/** What differs from the printed rules, for everybody at the table to read. */
export function ruleDifferences(
  rules: TableRules | undefined,
  players?: number | null,
): RuleDifference[] {
  const changed = rules && tidyRules(rules);
  if (!changed) return [];
  const official = officialRules();
  const out: RuleDifference[] = [];
  for (const [key, { label, unit }] of Object.entries(RULE_NUMBERS)) {
    const v = changed[key as keyof typeof RULE_NUMBERS];
    if (v !== undefined)
      out.push({
        label,
        from: `${official[key as keyof typeof RULE_NUMBERS]}${unit}`,
        to: `${v}${unit}`,
      });
  }
  changed.dilemmas?.forEach((n, i) => {
    const usual = official.dilemmas[i];
    if (n !== usual)
      out.push({
        label: `${DILEMMA_NAMES[i]}抉择`,
        from: `第 ${usual} 回合`,
        to: !n
          ? "不抉择"
          : n > (changed.rounds ?? official.rounds)
            ? "整局轮不到"
            : `第 ${n} 回合`,
      });
  });
  if (changed.patterns)
    (["一级", "二级"] as const).forEach((name, i) => {
      if (changed.patterns![i] !== official.patterns[i])
        out.push({
          label: `${name}城市样式`,
          from: `${official.patterns[i]} 张`,
          to: `${changed.patterns![i]} 张`,
        });
    });
  for (const n of ALL_SEATS) {
    if (players && players !== n) continue;
    const at = players ? "" : `（${n} 人局）`;
    const funds = changed.funds?.[n];
    if (funds)
      out.push({
        label: `起始金券${at}`,
        from: official.funds[n]!.join(" / "),
        to: funds.join(" / "),
      });
    const red = changed.redZone?.[n];
    if (red !== undefined)
      out.push({
        label: `红区开放${at}`,
        from: `第 ${official.redZone[n]} 回合`,
        to:
          red > (changed.rounds ?? official.rounds)
            ? "整局不开放"
            : `第 ${red} 回合`,
      });
  }
  for (const resource of SCORED) {
    const n = changed.rates?.[resource];
    const say = (v: number) =>
      v ? (v === 1 ? "每个 1 分" : `每 ${v} 个 1 分`) : "不计分";
    if (n !== undefined)
      out.push({
        label: `终局${RESOURCE_NAMES[resource]}`,
        from: say(official.rates[resource]!),
        to: say(n),
      });
  }
  for (const [region, n] of Object.entries(changed.regionPoints ?? {}))
    out.push({
      label: `${region} 区分数`,
      from: `${official.regionPoints[region] ?? DEFAULT_REGION_POINTS} 分`,
      to: `${n} 分`,
    });
  if (changed.ties)
    out.push({
      label: "区块并列",
      from: TIES[official.ties],
      to: TIES[changed.ties],
    });
  if (changed.tieBreak) {
    const say = (list: TieBreak[]) =>
      list.map((v) => TIE_BREAKS[v]).join("、") || "并列获胜";
    out.push({
      label: "同分时比较",
      from: say(official.tieBreak),
      to: say(changed.tieBreak),
    });
  }
  if (changed.banned?.length)
    out.push({
      label: "禁用",
      from: "无",
      to: changed.banned.map(bannedName).join("、"),
    });
  return out;
}

export const SCENARIO_LIMITS = { bytes: 64 * 1024, name: 32, note: 600 };
/** Reads a scenario file or throws with the first few things wrong. */
export function readScenario(value: unknown): Scenario {
  let found = value;
  if (typeof found === "string") {
    if (found.length > SCENARIO_LIMITS.bytes)
      throw new PackError("剧本文件太大");
    try {
      found = JSON.parse(found.replace(/^\uFEFF/, ""));
    } catch {
      throw new PackError("这不是剧本文件");
    }
  }
  if (!isRecord(found) || found.format !== SCENARIO_FORMAT)
    throw new PackError(`这不是剧本文件，格式应为 ${SCENARIO_FORMAT}`);
  const extra = Object.keys(found).find(
    (key) => !["format", "name", "author", "note", "rules"].includes(key),
  );
  if (extra) throw new PackError(`剧本里多出了「${extra.slice(0, 40)}」`);
  const text = (key: "name" | "author" | "note", most: number) => {
    const v = (found as Record<string, unknown>)[key];
    if (v === undefined || v === "") return undefined;
    if (typeof v !== "string" || v.length > most)
      throw new PackError(`剧本的文字太长，最多 ${most} 个字`);
    if (/[\p{Cc}\p{Cf}]/u.test(v.replace(/\n/g, "")))
      throw new PackError("剧本里有看不见的特殊字符");
    return v.trim() || undefined;
  };
  const name = text("name", SCENARIO_LIMITS.name);
  if (!name) throw new PackError("剧本还没有名字");
  const problems = inspectRules(found.rules ?? {});
  if (problems.length)
    throw new PackError(
      problems
        .slice(0, 3)
        .map((p) => `${ruleName(p.at)}：${p.text}`)
        .join("；"),
    );
  const author = text("author", SCENARIO_LIMITS.name);
  const note = text("note", SCENARIO_LIMITS.note);
  return {
    format: SCENARIO_FORMAT,
    name,
    ...(author ? { author } : {}),
    ...(note ? { note } : {}),
    rules: tidyRules((found.rules ?? {}) as TableRules) ?? {},
  };
}
/** Cards kept out of a game, unless one of the table's own replaces them. */
export const barred = (
  rules: TableRules | undefined,
  replaced: readonly string[],
) => {
  const ids = new Set(
    (rules?.banned ?? []).filter(
      (id) => !isFanId(id) && !replaced.includes(id),
    ),
  );
  return (id: string) => ids.has(id);
};
