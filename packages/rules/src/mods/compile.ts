/**
 * Turns one module of a card pack, which is only data, into the same kind of
 * module the cards written in code are. The engine cannot tell them apart.
 */
import { watchBlock, noteFailure, tracing, tag } from "./trace.ts";
import { publicGoal, publicBonuses, publicGrants } from "./public-goals.ts";
import { startGain } from "../board-map.ts";
import {
  fanApiFor,
  indexWorkshopSkills,
} from "../fan/index.ts";
import type {
  FanApi,
  FanContext,
  FanEvent,
  FanFacility,
  FacilityEffect,
  FanModule,
  FanPiece,
  FanPattern,
  FanRole,
  FanScenario,
  TableEvent,
  TableMoment,
} from "../fan/types.ts";
import type {
  Facility,
  GameState,
  MapDef,
  Player,
  Resource,
  Reward,
  Step,
  TableRules,
} from "../types.ts";
import {
  answered,
  ask,
  askExchange,
  coverAt,
  coverPick,
  coverTaker,
  letAt,
  letOver,
  letRole,
  askTogether,
  blank,
  BLOCKS,
  usesSharedEffects,
  openBids,
  raiseBid,
  Run,
  startAuction,
  value,
  words,
  type Block,
  type Field,
  type Frame,
  type RunData,
} from "./blocks.ts";
import { questEnding, questNotes, questSteps, questZones, resolveQuest, type QuestDef } from "./quests.ts";
import { bindInputs, typedValue } from "./inputs.ts";
import { receiveSignal } from "./signals.ts";
import { entitySteps } from "./entities.ts";
import { deckSteps } from "./decks.ts";
import { hasStage, stageSteps } from "./stages.ts";
import { PackError, type Scope } from "./formula.ts";
import { expertFace } from "./faces.ts";
import { EXPERT_EVENTS } from "./moments.ts";
import { asList, asReward, type Env, type ZoneDef } from "./library.ts";

/**
 * How the creator draws a card. The table only ever shows the finished
 * picture; this stays with the pack so that the card can be changed later.
 */
/** In units of a card 1200 wide and 1700 high; the rest finds its own place. */
export type FacePlace = {
  /** Corner and side of the head. */
  head?: [x: number, y: number, size: number];
  /** Corner and width of the box with the story. */
  story?: [x: number, y: number, w: number];
  /** Where the white paper begins; it goes up by itself for a long text. */
  paper?: number;
};
export type FaceStyle = {
  design?: import("./design.ts").Design;
  layout?: import("./faces.ts").FreeLayout;
  /** Dilemma sides override the original shared layout independently. */
  layoutA?: import("./faces.ts").FreeLayout;
  layoutB?: import("./faces.ts").FreeLayout;
  /** The illustration: a picture of the pack or one of the game's own. */
  art?: string;
  /** A plain figure or view in place of an illustration. */
  figure?: string;
  /** Moved by a share of its frame, made larger or turned round. */
  fit?: { x?: number; y?: number; zoom?: number; flip?: boolean };
  /** `#rrggbb` for a plain figure. */
  ink?: string;
  /** `#rrggbb` for titles and labels; the kind's own colour when left out. */
  tint?: string;
  /** Beside the name, or the one line an entrepreneur is known by. */
  sub?: string;
  /** Words that have no effect. */
  story?: string;
  /**
   * What the figure or head stands before: `dossier`, `desk`, one of the
   * game's views, or a picture of the pack.
   */
  scene?: string;
  /** Where things stand on the two sides of a dilemma. */
  place?: { A?: FacePlace; B?: FacePlace };
  /** Order of the skills on a side, or of the entrepreneur's `own`. */
  order?: Partial<Record<"A" | "B" | "own", string[]>>;
  /** Up to three letters in the small shield. */
  badge?: string;
  /** Big pale letters behind the illustration. */
  mark?: string;
  /** Where the rule text stands; the printed way when left out. */
  align?: "left" | "center";
  /** Print the words as they are, without signs. */
  plain?: boolean;
  /** Printed in place of the rule text, by part of the card. */
  print?: Record<string, string>;
};
/** `"original"` keeps what the replaced official card does. */
export type Effect = Block[] | "original";
export type RoleDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  image: string;
  strategyText: string;
  tacticText: string;
  skills?: [string, string];
  strategy: Effect;
  tactic: Effect;
  canStrategy?: Field;
  canTactic?: Field;
  dice?: { text: string; side: "strategy" | "tactic" };
  details?: string[];
  /** Starts in the box; an effect hands it out, to be covered beside a role. */
  extra?: boolean;
  lasting?: {
    status?: string;
    cap?: Field;
    discardAtZero?: boolean;
    cleanup?: Block[];
    cleanupText?: string;
    on?: Partial<Record<FanEvent["kind"], Block[]>>;
    cityMove?: { oreDiscount: number; placeRoad: boolean };
    /** Markers on it may pay for basic resources, so many in one payment. */
    paysBasics?: number;
    /** The next role is used on both sides; this one leaves then. */
    dual?: boolean;
  };
};
export type FacilityDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  image: string;
  color: Facility["color"];
  cost: Reward;
  cashCost: number;
  points: number;
  copies: number;
  unique?: boolean;
  special?: boolean;
  text?: string;
  note?: string;
  entry?: Effect;
  /** New prices by resource; may use the printed price and the city. */
  price?: Partial<Record<Resource, Field>>;
  /** Once it was used to declare a pattern. */
  used?: Block[];
};
export type PatternDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  image: string;
  level: 1 | 2;
  score: number;
  shape: [number, number, Facility["color"]][];
  description: string;
  cost?: Reward;
  special?: Effect;
  specialText?: string;
  declaredText?: string;
  afterCityMove?: Block[];
  /** Right after declaring it. */
  declared?: Block[];
  /** Level Ⅱ: the special action does not rule out using a role. */
  keepsRoles?: boolean;
};
export type CompanyDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  image: string;
  text: string;
  limit?: Field;
  /** What each unlocked level does when triggered. */
  effects: Record<string, Effect>;
  /** What reaching a level gives, once. */
  rewards?: Record<string, Effect>;
  decks?: Record<string, { label: string; roles: string[] }>;
};
export type DilemmaDef = {
  face?: FaceStyle;
  image: string;
  /** The side for choice B; without it both sides show the same picture. */
  back?: string;
  a: string;
  b: string;
  /** Which sides take a marker for an action of their own. */
  marked?: ("A" | "B")[];
};
export type ActionDef = {
  id: string;
  label: string;
  /** Whose button it is, the entrepreneur's own when left out. */
  who?: "opponent" | "any";
  timing: "main" | "quick" | "free";
  when?: Field;
  /** The dilemma this action comes from, used up for the round. */
  uses?: number;
  /** Only with this side of that dilemma. */
  side?: "A" | "B";
  /** Can be used again and again, without the dilemma's marker. */
  again?: boolean;
  /**
   * Once a round by itself: neither needs nor takes the dilemma's marker, so
   * one side may have several actions.
   */
  own?: boolean;
  /**
   * With `own`, on a side of a dilemma: a player marker of its own lies on
   * the card from the moment the side is chosen, 未使用 or 已使用 by itself.
   */
  stamp?: boolean;
  /** Once in the whole game. */
  once?: boolean;
  /** Another kind of action while `when` holds; the first that does counts. */
  turns?: { when: Field; timing: "main" | "quick" | "free" }[];
  do: Block[];
};
export type ExpertDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  image: string;
  avatar?: string;
  bust?: string;
  dilemmas: [DilemmaDef, DilemmaDef, DilemmaDef, DilemmaDef];
  actions?: ActionDef[];
  on?: Record<string, Block[]>;
  guest?: { label: string; when?: Field; do: Block[] };
  convert?: {
    label: string;
    when: Field;
    required: number;
    forced?: boolean;
    badge?: string;
    do: Block[];
  };
  onMain?: { when?: Field; do: Block[] };
  /** The level `actor` may use of `company`. */
  sharedLevel?: Field;
  scores?: { name: string; points: Field; when?: Field; others?: boolean }[];
  /** Points gained or lost become something else while `when` holds. */
  scoreChange?: { when: Field; do: Block[]; text: string };
  banTactic?: Field;
  keepOnce?: Field;
  blocksCity?: Field;
  /** How much more influence the own city counts for in its region. */
  cityInfluence?: Field;
  /** Controls a region shared for the most influence, for 2 points less. */
  winsTies?: Field;
  tracksHarvest?: Field;
  extraSite?: {
    when: Field;
    zone: string;
    name: string;
    label: string;
    hint: string;
  };
  patternNote?: { when: Field; label: string; source: string; lines: string[] };
  attached?: string[];
  back?: { label: string };
  handLabel?: string;
  counter?: {
    label: string;
    note: string;
    /** How many are on it from the start. */
    start?: number;
    /** One's own influence taken off the map may be kept on the card. */
    keepsRemoved?: boolean;
  };
  /** Attached cards come back to the owner once all of them are discarded. */
  attachedReturn?: string;
  /** Private facilities at the start: cards of the pack or official ones. */
  plans?: { card: string; copies: number }[];
  /** Building over one's own facilities. */
  stack?: {
    when?: Field;
    /** How the new facility's points compare to those of the one below. */
    points: "more" | "same" | "any";
    /** Takes one of one's own influence off the map besides the price. */
    influence?: boolean;
  };
  /** Others may pay 1 金券 in place of one basic resource when building. */
  subsidy?: Field;
  /** Facilities may be paid for in other ways. */
  swaps?: PaySwapDef[];
};
/** 「对手建设时，可以用 1 金券代替 1 个基础资源」, with everything to set. */
export type PaySwapDef = PayPartDef & {
  /** Only the author sees it. */
  name?: string;
  /** Who may pay this way, opponents when left out. */
  who?: "opponent" | "self" | "any";
  when?: Field;
  /** More of the kind in the same skill; they work together. */
  also?: PayPartDef[];
  /** Done once the facility stands, however it was paid for. */
  after?: Block[];
};
export type PayPartDef = {
  pay: Reward;
  /** What it stands in for; `basic` is any of the three. */
  for: Reward & { basic?: number };
  /** How many times in one build, once when left out. */
  most?: number;
  /** What is paid goes to the owner instead of the bank. */
  toOwner?: boolean;
  /** What the owner does each time somebody has paid this way. */
  do?: Block[];
};
/** A kind of special influence. Names of its rules are those of FanPiece. */
export type PieceDef = {
  label: string;
  note?: string;
  color: string;
  /** One letter on the piece; the first of its name when left out. */
  sign?: string;
  /** The most one player has on the map. */
  cap: number;
  marker?: boolean;
  neutral?: boolean;
  /** How much influence it counts for, one when left out. */
  weight?: number;
  offered?: Field;
  only?: Field;
  free?: Field;
  safe?: Field;
  fixed?: Field;
  regionBonus?: Field;
  regionPoints?: Field;
  on?: Partial<Record<"placed" | "moved" | "removed", Block[]>>;
};
export type EventDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  tier: TableEvent["tier"];
  resource: TableEvent["resource"];
  amount: number;
  /** How many join the deck, one when left out. */
  copies?: number;
  /** Left out below four players unless there would be too few cards. */
  fourOnly?: boolean;
  /** The scenario's own resources gathered here with the printed one. */
  goods?: Record<string, number>;
  image?: string;
  options: {
    label: string;
    when?: Field;
    cost?: Reward;
    gain?: Reward;
    /** Runs after paying and gaining; `place` is the place explored. */
    do?: Block[];
  }[];
};
export type AwardDef = {
  face?: FaceStyle;
  id: string;
  name: string;
  /** What it does, for the players to read. */
  text: string;
  image?: string;
  /** As soon as it is taken. */
  take?: Block[];
  /** Every cleanup while its owner has it. */
  cleanup?: Block[];
  /** Given up for this as a quick action. */
  use?: { label: string; when?: Field; do: Block[] };
  /** Points at the end while its owner still has it. */
  points?: Field;
};
export type MomentDef = {
  name: string;
  at: TableMoment;
  /** Every player in turn, or only once with the starting player as 我. */
  once?: boolean;
  when?: Field;
  text: string;
  do: Block[];
};
/** A phase of the scenario's own, put between those of the printed round. */
export type PhaseDef = {
  name: string;
  /** What it is for in a few words, shown beside the name. */
  note?: string;
  at: PhaseTime;
  /** Asked for the starting player: whether there is one this round. */
  when?: Field;
  /** In turn order, or a single time with the starting player as 我. */
  how: "turns" | "once" | "together";
  /** Parts played once as the starting player, bracketing all laps. */
  enter?: string;
  exit?: string;
  /** Checked at a lap boundary, before offering another turn. */
  until?: Field;
  /** Offer these parts alongside the default effect. */
  choices?: { label: string; part: string; when?: Field }[];
  /** Include eligible quick/free commands from the player's own sources. */
  commands?: boolean;
  /** How many turns everybody gets, at most when they may stop. */
  laps?: number;
  /** Asks first; who stops is not asked again in this phase. */
  pass?: boolean;
  /** Asked whenever a player's turn comes: whether they take it. */
  join?: Field;
  text: string;
  do: Block[];
};
export type PhaseTime = Exclude<TableMoment, "turn" | "cleanup">;
export { PHASE_LAPS, PHASE_CHOICES } from "./stages.ts";
export type TableActionDef = {
  id: string;
  label: string;
  timing: "main" | "quick" | "free";
  when?: Field;
  /** Uses allowed in each `per`; one a turn when left out. */
  limit?: number;
  per?: "turn" | "round" | "game";
  text: string;
  do: Block[];
};
export type TeamsDef = {
  /** One team is everybody together, against the goal. */
  count: number;
  names?: string[];
  score?: "sum" | "lowest";
  /** Only for one team: when they win, asked after the last round. */
  goal?: { when: Field; text: string };
  roads?: boolean;
  safe?: boolean;
  regions?: boolean;
};
export type GoodDef = {
  icon?: string;
  id: string;
  name: string;
  color?: string;
  image?: string;
  start?: number;
  max?: number;
  rate?: number;
};
/** A scenario: what everybody at the table plays differently. */
export type ScenarioDef = {
  quests?: QuestDef[];
  rules?: TableRules;
  /** How often a player gathers, asked every round before the harvest. */
  harvest?: { times: Field; text: string };
  phases?: PhaseDef[];
  moments?: MomentDef[];
  actions?: TableActionDef[];
  scores?: { name: string; points: Field; when?: Field; text: string }[];
  /** Asked at the end of every round, before the last one too. */
  end?: { when: Field; text: string };
  events?: { only?: boolean; cards: EventDef[] };
  awards?: { only?: boolean; cards: AwardDef[] };
  /** Boards of its own, each for the player counts it names. */
  maps?: MapDef[];
  teams?: TeamsDef;
  goods?: GoodDef[];
};
export const GOOD_MAX = 99;
const teamsText = ({ count, score, roads, safe, regions }: TeamsDef) =>
  [
    ...(count > 1
      ? [
          `按座位轮流分成 ${count} 队`,
          score === "lowest"
            ? "队里最低的分数算作全队的分数"
            : "全队分数相加，高的一队获胜",
        ]
      : ["所有玩家在同一队"]),
    ...(roads ? ["经过队友的航道不付路费"] : []),
    ...(safe ? ["不能移除、替换队友的影响力"] : []),
    ...(regions ? ["队友的影响力在区块里合起来算"] : []),
    "牌面上的「对手」仍包括队友",
  ].join("；") + "。";
const TIMING_NAMES = { main: "主要行动", quick: "快速行动", free: "自由行动" };
/** A scenario in words, for everybody at the table to read. */
export const scenarioNotes = (
  e: ScenarioDef,
  say: (text: string) => string = (text) => text,
): FanScenario["notes"] => [
  ...(e.maps ?? []).map((m) => {
    const starts = m.nodes.flatMap((n) => {
      const gain = startGain(n.start?.gain);
      return gain ? [`在 ${n.id} 起步获得 ${gain}`] : [];
    });
    return {
      title: "地图",
      name: m.name || "自制地图",
      text: `${m.seats.join("、")} 人用，${m.nodes.length} 个资源点、${m.roads.length} 条航道${starts.length ? `；${starts.join("；")}` : ""}。`,
    };
  }),
  ...(e.teams
    ? [
        {
          title: e.teams.count > 1 ? "组队" : "合作",
          name: e.teams.count > 1 ? `${e.teams.count} 队对抗` : "全员合作",
          text: teamsText(e.teams),
        },
      ]
    : []),
  ...(e.teams?.goal
    ? [
        {
          title: "目标",
          name: "共同目标",
          text: `${e.teams.goal.text}。终局时达成就一起获胜，没达成就一起失败。${e.quests?.some(q=>q.ending||q.defeat)?"如触发任务结局，以结局成败为准。":""}`,
        },
      ]
    : []),
  ...(e.goods ?? []).map((v) => ({
    title: "资源",
    name: v.name,
    text: `开局有 ${v.start ?? 0} 个，最多 ${v.max ?? GOOD_MAX} 个；${v.rate ? `终局每 ${v.rate} 个 1 分` : "终局不计分"}。`,
  })),
  ...(e.harvest
    ? [{ title: "采集", name: "采集次数", text: e.harvest.text }]
    : []),
  ...(e.phases ?? []).map((v) => ({
    title: "新阶段",
    name: v.note ? `${v.name}（${v.note}）` : v.name,
    text: `${PHASE_TIMES[v.at]}，${phaseTurns(v)}。${v.text}`,
  })),
  ...(e.moments ?? []).map((v) => ({
    title: MOMENTS[v.at],
    name: v.name,
    text: v.text,
  })),
  ...(e.actions ?? []).map((v) => ({
    title: TIMING_NAMES[v.timing],
    name: say(v.label),
    text: v.text,
  })),
  ...questNotes(e.quests),
  ...(e.scores ?? []).map((v) => ({
    title: "终局计分",
    name: v.name,
    text: v.text,
  })),
  ...(e.end ? [{ title: "提前结束", name: "提前结束", text: e.end.text }] : []),
];
export const MOMENTS: Record<TableMoment, string> = {
  round: "回合开始",
  covered: "盖放角色之后",
  turn: "每人每轮行动结束",
  reap: "采集之前",
  harvest: "采集之后",
  cleanup: "收尾开始",
  end: "回合结束",
};
/** Where a phase of one's own can go, said by what is around it. */
export const PHASE_TIMES: Record<PhaseTime, string> = {
  round: "盖放角色之前",
  covered: "行动之前",
  reap: "行动之后、采集之前",
  harvest: "采集之后、收尾之前",
  end: "收尾之后",
};
export const phaseTurns = (
  v: Pick<PhaseDef, "how" | "laps" | "pass" | "until" | "commands">,
) => {
  if (v.how === "once") return "只做一次";
  if (v.how === "turns" && !v.commands && blank(v.until))
    return v.pass
      ? `每人轮流，可以停手，最多 ${v.laps ?? 1} 轮`
      : `每人轮流 ${v.laps ?? 1} 轮`;
  const order = v.how === "together" ? "同时密选，按座次结算" : "每人轮流";
  const limit = v.pass || !blank(v.until) ? "最多 " : "";
  return [
    order,
    v.pass && "可以停手",
    v.commands && "可用快速及免费行动",
    limit + (v.laps ?? 1) + " 轮",
  ].filter(Boolean).join("，");
};
export type ModuleDef = {
  id: string;
  kind:
    "role" | "facility" | "pattern" | "company" | "entrepreneur" | "scenario";
  name: string;
  note?: string;
  image?: string;
  /** The official card that stays out of the game while this one is in. */
  replaces?: string;
  roles?: RoleDef[];
  facilities?: FacilityDef[];
  patterns?: PatternDef[];
  company?: CompanyDef;
  expert?: ExpertDef;
  scenario?: ScenarioDef;
  /** Pieces of an effect that several places use. */
  parts?: Record<string, Block[]>;
  components?: Record<string, import("./components.ts").LogicComponent>;
  signals?: import("./signals.ts").SignalDef[];
  triggers?: import("./signals.ts").TriggerDef[];
  listen?: string[];
  statuses?: import("./status.ts").StatusDef[];
  reactions?: import("./reactions.ts").Reaction[];
  overrides?: import("./overrides.ts").OverrideDef[];
  /** Local trial / campaign preference only, never compiled into an online game. */
  strategy?: import("./strategy.ts").StrategyDef;
  commands?: import("./commands.ts").CommandDef[];
  entities?: import("./entities.ts").EntityDef[];
  decks?: import("./decks.ts").DeckDef[];
  panel?: import("./panel.ts").PanelDef;
  economy?: import("./economy.ts").Economy;
  zones?: Record<string, ZoneDef>;
  /** Kinds of special influence, by name. */
  pieces?: Record<string, PieceDef>;
  /** Formulas with a name of their own, such as `(p) => p.cash >= 3`. */
  formulas?: Record<string, string>;
};
export type CompileOptions = {
  /** The id the module has in the catalogue and in a room's settings. */
  module: string;
  /** From a card's name in the pack to the id the rules use. */
  id: (name: string) => string;
  /** Companies of the whole pack, which every card may speak of. */
  companies?: readonly string[];
  image?: (path: string) => string;
};
/** Told about every effect that had to stop, for the test bench. */
export const packTrouble = new Set<
  (where: string, message: string, data?: RunData) => void
>();

/** An official effect speaks of its own card; here that is the stand-in. */
function renamed<T>(v: T, from: string, to: string): T {
  if (v === from) return to as T;
  if (Array.isArray(v)) return v.map((x) => renamed(x, from, to)) as T;
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, renamed(x, from, to)]),
    ) as T;
  return v;
}

/** Events told to everybody who waits for them, whoever caused them. */
export const isWatched = (name: string) =>
  /^(?:gained|paid|placed|explored|own[A-Z]\w+|rival[A-Z]\w+|any[A-Z]\w+)$/.test(
    name,
  );
/** The moment that follows a build, by who the build has to be of. */
const BUILT = { self: "built", opponent: "rivalBuilt", any: "anyBuilt" };
type Spread = PaySwapDef & { group?: number };
/**
 * A skill about building says in one place what it does to the price and what
 * comes afterwards; the rules ask for the two at different times.
 */
function spread(def: ModuleDef): ModuleDef {
  const swaps = def.expert?.swaps;
  if (!swaps?.some((v) => v.also?.length || v.after?.length)) return def;
  const on = { ...def.expert!.on };
  for (const { who = "opponent", when, after } of swaps)
    if (after?.length) {
      const key = BUILT[who] as "built";
      on[key] = [
        ...(on[key] ?? []),
        // One's own builds are told without a name for who it was.
        ...(who === "self" ? [{ do: "set", name: "actor", to: "me" }] : []),
        { do: "if", if: blank(when) ? "true" : when, then: after },
      ];
    }
  return {
    ...def,
    expert: {
      ...def.expert!,
      on,
      // Those that were there first keep their numbers.
      swaps: [
        ...swaps.map(({ also, after: _, ...v }, group): Spread =>
          also?.length ? { ...v, group } : v,
        ),
        ...swaps.flatMap(({ also, who, when }, group) =>
          (also ?? []).map((v): Spread => ({ ...v, who, when, group })),
        ),
      ],
    },
  };
}
const FUEL = 60_000;
/** Longest effect: with this many steps a card only goes round in circles. */
const STEPS = 400;
let nesting = 0;

/** Recognize only a complete sequence of literal, self-directed effects.
 * A formula, condition or restricted target makes the whole preview opaque.
 * The pack runner remains the authority for actually resolving the steps. */
function entryEffects(blocks: Block[]): FacilityEffect[] | undefined {
  const effects: FacilityEffect[] = [];
  const literal = (v: unknown) =>
    (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) &&
    Number.isSafeInteger(Number(v)) &&
    Number(v) >= 0;
  for (const b of blocks) {
    if (!blank(b.when) || !blank(b.who)) return;
    if (b.do === "gain") {
      if (b.harvest || !b.res || typeof b.res !== "object") return;
      const reward: Reward = {};
      for (const [k, n] of Object.entries(b.res)) {
        if (
          !["cash", "rock", "iron", "ore", "prime", "score"].includes(k) ||
          !literal(n)
        )
          return;
        reward[k as Resource] = Number(n);
      }
      effects.push({ kind: "gain", reward });
      continue;
    }
    if (!blank(b.count) && !literal(b.count)) return;
    const count = blank(b.count) ? 1 : Number(b.count);
    if (!blank(b.at)) return;
    if (b.do === "remove") {
      const who = blank(b.whose) ? "any" : b.whose;
      if (!["any", "self", "opponent"].includes(who)) return;
      effects.push({ kind: "remove", count, who });
    } else if (b.do === "place" && !b.ordinary) {
      effects.push({ kind: "place", count });
    } else if (b.do === "upgrade" && !b.all && blank(b.except)) {
      effects.push({ kind: "upgrade", count });
    } else return;
  }
  return effects;
}

export function compile(card: ModuleDef, options: CompileOptions): FanModule {
  const def = spread(card);
  const picture = options.image ?? ((v: string) => v);
  const names = [
    ...(def.roles ?? []),
    ...(def.facilities ?? []),
    ...(def.patterns ?? []),
    ...(def.company ? [def.company] : []),
    ...(def.expert ? [def.expert] : []),
    ...(def.scenario?.events?.cards ?? []),
    ...(def.scenario?.awards?.cards ?? []),
  ].map((v) => v.id);
  const cards = Object.fromEntries(
    [...(options.companies ?? []), ...names].map((v) => [v, options.id(v)]),
  );
  const zones = def.zones ?? {};
  const pieceNames = Object.keys(def.pieces ?? {});
  const roleIndex = Object.fromEntries(
    (def.roles ?? []).map((r, i) => [r.id, i]),
  );

  const env = (
    s: GameState,
    id: string,
    api: FanApi = fanApiFor(s),
    self?: string,
    me?: Player,
  ): Env => ({
    s,
    id,
    me: me ?? s.players.find((p) => p.id === id)!,
    api,
    module: options.module,
    cards,
    zones,
    pieces: pieceNames,
    formulas: def.formulas ?? {},
    self: self === undefined ? undefined : cards[self],
    fuel: { left: FUEL },
  });
  const trouble = (error: unknown, data?: RunData) => {
    const message = error instanceof Error ? error.message : String(error);
    for (const tell of packTrouble) tell(def.name, message, data);
    return message;
  };
  /** A question a rule asks a card; a mistake in it counts as `fallback`. */
  function look<T>(fallback: T, run: () => T): T {
    if (nesting > 6) return fallback;
    nesting++;
    try {
      return run();
    } catch (error) {
      trouble(error);
      return fallback;
    } finally {
      nesting--;
    }
  }
  /** For what regions are counted by: asking about regions there ends here. */
  let counting = false;
  function regional<T>(fallback: T, run: () => T): T {
    if (counting) return fallback;
    counting = true;
    try {
      return look(fallback, run);
    } finally {
      counting = false;
    }
  }
  const at = (path: string): any =>
    path
      .split(".")
      .reduce<any>(
        (v, key) => (v && Object.hasOwn(v, key) ? v[key] : undefined),
        def,
      );

  /** Runs blocks until the engine has something to do or the effect ends. */
  function run(ctx: FanContext) {
    const data = ctx.data as RunData & { ids?: string[] };
    const vars: Scope = { ...data.v };
    if (data.ids) {
      const rates = (vars.rates ?? {}) as Reward;
      const gained: Reward = {};
      for (const key of data.ids as Resource[])
        gained[key] = (gained[key] ?? 0) + (rates[key] ?? 0);
      vars.spent = data.ids.length;
      vars.gained = gained;
      delete vars.rates;
    }
    const setting = env(ctx.state, ctx.id, ctx.api, data.c);
    try {
      if ((data.n ?? 0) > STEPS) throw new PackError("效果一直重复，已经停下");
      go(ctx, setting, vars, data);
    } catch (error) {
      const why = trouble(error, data);
      noteFailure(why);
      ctx.api.log(
        ctx.state,
        ctx.id,
        `【${def.name}】的效果写得有问题，剩下的部分跳过：${why}`,
      );
    }
  }
  function go(ctx: FanContext, setting: Env, vars: Scope, data: RunData) {
    const { api, state } = ctx;
    let frames: Frame[] = data.f.map((f) => ({ ...f }));
    const runner = new Run(ctx, setting, vars, frames, data, def);
    function restoreScope(next: Scope) {
      for (const key of Object.keys(vars)) delete vars[key];
      Object.assign(vars, next);
    }
    function leaveFrame(frame: Frame) {
      if (frame.component) {
        const { name, caller, as } = frame.component;
        const out = def.components?.[name]?.output;
        const result = out && runner.val(out.value);
        if (out && !typedValue(out.type, result, state, options.module))
          throw new PackError("组件「" + name + "」输出类型不符");
        restoreScope(caller);
        if (as && out) vars[as] = result;
      }
      if (!frame.restoreArg) return;
      if (frame.restoreArg.value === undefined) delete vars.param;
      else vars.param = frame.restoreArg.value;
    }
    while (frames.length) {
      if (--setting.fuel.left < 0) throw new PackError("要算的东西太多");
      const frame = frames[0];
      const list: Block[] = at(frame.p) ?? [];
      const block = list[frame.i];
      if (!block) {
        leaveFrame(frame);
        if (frame.each?.rest.length) {
          const [next, ...rest] = frame.each.rest;
          const { as, no } = frame.each;
          vars[as] = next;
          vars[`${as}No`] = no + 1;
          frames = [
            { ...frame, i: 0, each: { as, rest, no: no + 1 } },
            ...frames.slice(1),
          ];
        } else if (frame.while && runner.yes(at(frame.while).while))
          frames = [{ ...frame, i: 0 }, ...frames.slice(1)];
        else frames = frames.slice(1);
        continue;
      }
      runner.frames = frames;
      const row = tracing()
        ? watchBlock(
            def.name,
            frame.p + "." + frame.i,
            block.do,
            state.round,
            state.phase,
            ctx.player.name,
            state,
            options.module,
            frames,
          )
        : undefined;
      if (!runner.yes(block.when)) {
        if (row) {
          row.note = "前置条件不符";
          row.skipped = true;
        }
        frames = runner.after();
        continue;
      }
      const loop = (field: string, extra: Partial<Frame>) => [
        { ...runner.inside(field), ...extra },
        ...runner.after(),
      ];
      switch (block.do) {
        case "if": {
          const side = runner.yes(block.if) ? "then" : "else";
          const every =
            side === "then" && block.every ? runner.num(block.every, 1) : 1;
          if (row) {
            row.note =
              side === "then"
                ? "条件成立"
                : block.else?.length
                  ? "条件不符，执行否则"
                  : "条件不符";
            row.skipped = side === "else";
          }
          if (every > 1) {
            const notes = ((ctx.player.fanState ??= {})[options.module] ??= {});
            const key = countKey(`${frame.p}.${frame.i}`);
            const n = Number(notes[key] ?? 0) + 1;
            notes[key] = n >= every ? 0 : n;
            if (row) {
              row.threshold = every;
              row.hit = n >= every;
              row.progress = n >= every ? 0 : n;
              row.skipped = !row.hit;
              row.note =
                "累计 " +
                (n - 1) +
                " → " +
                row.progress +
                " / " +
                every +
                (row.hit ? "，触发一次" : "，次数不足");
            }
            if (n < every) {
              frames = runner.after();
              continue;
            }
          }
          frames = block[side]?.length ? loop(side, {}) : runner.after();
          continue;
        }
        case "repeat":
        case "each": {
          const items =
            block.do === "each"
              ? asList(runner.val(block.in))
              : Array.from(
                  {
                    length: Math.min(200, Math.max(0, runner.num(block.times))),
                  },
                  (_, i) => i + 1,
                );
          const as = String(block.as || "time");
          if (row) {
            row.note = "循环 " + items.length + " 次";
            row.skipped = !items.length;
          }
          if (!items.length) {
            frames = runner.after();
            continue;
          }
          vars[as] = items[0];
          vars[`${as}No`] = 0;
          frames = loop("body", { each: { as, rest: items.slice(1), no: 0 } });
          continue;
        }
        case "while":
          frames = runner.yes(block.while)
            ? loop("body", { while: `${frame.p}.${frame.i}` })
            : runner.after();
          continue;
        case "invoke": {
          const name = String(block.name);
          const component = def.components?.[name];
          if (!component || !Object.hasOwn(def.parts ?? {}, name))
            throw new PackError("找不到组件「" + name + "」");
          if (frames.length > 60 || frames.filter((f) => f.component).length >= 8 ||
              frames.some((f) => f.component?.name === name))
            throw new PackError("组件循环调用或超过 8 层");
          const args = bindInputs(
            component.args,
            blank(block.args) ? undefined : runner.val(block.args),
            state,
            options.module,
          );
          const called: Frame = {
            p: "parts." + name,
            i: 0,
            component: { name, caller: { ...vars }, ...(block.as ? { as: block.as } : {}) },
          };
          restoreScope({ args });
          if (row) row.note = component.summary + " · 第 " + component.version + " 版";
          frames = [called, ...runner.after()];
          continue;
        }
        case "call": {
          const name = String(block.name);
          if (!Object.hasOwn(def.parts ?? {}, name))
            throw new PackError(`没有叫「${name}」的一段`);
          if (frames.length > 60) throw new PackError("一段套一段，套得太深");
          const called: Frame = { p: "parts." + name, i: 0 };
          if (!blank(block.argument)) {
            const value = runner.val(block.argument);
            if (!Number.isSafeInteger(value))
              throw new PackError("段落参数需要整数");
            called.restoreArg =
              vars.param === undefined ? {} : { value: vars.param };
            vars.param = value;
          }
          frames = [called, ...runner.after()];
          continue;
        }
        case "letDo": {
          const ids = runner.whom(block.who);
          vars.host ??= ctx.id;
          const rest = runner.after();
          if (!block.body?.length || !ids.length) {
            frames = rest;
            continue;
          }
          if (ids.length === 1 && ids[0] === ctx.id) {
            frames = loop("body", {});
            continue;
          }
          api.prepend(state, [
            // From here on 「我」 is whoever does it.
            ...ids.map((actor) => ({
              ...runner.resume([runner.inside("body")]),
              actor,
            })),
            ...(pending(rest) ? [runner.resume(rest)] : []),
          ]);
          return;
        }
        case "together":
        case "auction":
          api.prepend(
            state,
            block.do === "auction"
              ? startAuction(runner, block)
              : askTogether(runner, block),
          );
          return;
        case "choose":
          if (ask(runner, block)) {
            if (row) row.note = "等待选择";
            return;
          }
          if (row) {
            row.note = block.none?.length
              ? "没有可用选项，执行备选效果"
              : "没有可用选项";
            row.skipped = true;
          }
          frames = block.none?.length ? loop("none", {}) : runner.after();
          continue;
      }
      const found = Object.hasOwn(BLOCKS, block.do)
        ? BLOCKS[block.do]
        : undefined;
      if (!found?.run) throw new PackError(`没有叫「${block.do}」的积木`);
      const outcome = found.run(runner, block);
      if (outcome === "stop") {
        if (row) {
          row.skipped = true;
          if (row.note === "执行")
            row.note = block.do === "pay" ? "资源不足" : "停止后续效果";
        }
        return;
      }
      if (outcome === "break") {
        const i = frames.findIndex((f) => f.each || f.while || f.component);
        if (frames[i]?.component) throw new PackError("不能从组件跳出外层循环");
        for (const f of frames.slice(0, i < 0 ? frames.length : i + 1))
          leaveFrame(f);
        frames = i < 0 ? [] : frames.slice(i + 1);
        continue;
      }
      frames = runner.after();
      if (!outcome || (Array.isArray(outcome) && !outcome.length)) continue;
      if (row)
        for (const step of Array.isArray(outcome) ? outcome : [outcome])
          if (typeof step === "object") tag(step, row);
      const more = pending(frames) ? [runner.resume(frames)] : [];
      api.prepend(state, [...(Array.isArray(outcome) ? outcome : []), ...more]);
      return;
    }
  }
  /** Whether anything is left to do, so finished effects leave nothing queued. */
  const pending = (frames: Frame[]) =>
    frames.some(
      (f) => f.component || f.while || f.each?.rest.length || (at(f.p) ?? []).length > f.i,
    );

  // Opt in at module level so calls through parts cannot run before other seats finish.
  const deferCovered =
    def.roles?.some((r) => r.lasting?.on?.covered?.length) &&
    usesSharedEffects(def);
  const start = (
    ctx: FanContext,
    path: string,
    self?: string,
    vars: Scope = {},
  ): Step[] =>
    at(path)?.length
      ? [
          ctx.step("run", {
            f: [{ p: path, i: 0 }],
            v: vars,
            ...(deferCovered && path.endsWith(".lasting.on.covered")
              ? { deferCovered: true }
              : {}),
            ...(self === undefined ? {} : { c: self }),
          }),
        ]
      : [];
  /** Runs blocks that only change notes, inside another rule's own step. */
  const atOnce = (s: GameState, p: Player, path: string, vars: Scope) => {
    const data: RunData = { f: [{ p: path, i: 0 }], v: vars };
    const setting = env(s, p.id);
    const ctx: FanContext = {
      state: s,
      id: p.id,
      player: p,
      data,
      api: { ...setting.api, prepend: () => {}, decide: () => {} },
      step: (_, with_) => ({ kind: "none", actor: p.id, data: with_ }),
    };
    const runner = new Run(ctx, setting, vars, data.f, data, def);
    for (const [i, block] of (at(path) as Block[]).entries()) {
      runner.frames = [{ p: path, i }];
      if (runner.yes(block.when)) BLOCKS[block.do]?.run?.(runner, block);
    }
  };
  const plain = (text: string | undefined, vars: Scope) =>
    look(text ?? "", () =>
      words(text ?? "", vars, { fuel: { left: 2000 } } as Env),
    );

  const role = (r: RoleDef): FanRole => {
    const i = roleIndex[r.id];
    const base = `roles.${i}`;
    const side = (key: "strategy" | "tactic") => (ctx: FanContext) =>
      r[key] === "original"
        ? ctx.api
            .roleSteps(ctx.state, ctx.id, def.replaces!, key)
            .map((step) => renamed(step, def.replaces!, cards[r.id]))
        : start(ctx, `${base}.${key}`, r.id);
    const can = (field: Field | undefined) =>
      blank(field)
        ? undefined
        : (ctx: FanContext) =>
            look(
              true,
              () => !!value(field, {}, env(ctx.state, ctx.id, ctx.api, r.id)),
            );
    const { lasting } = r;
    return {
      card: {
        id: cards[r.id],
        name: r.name,
        image: picture(r.image),
        strategy: r.strategyText,
        tactic: r.tacticText,
      },
      skills: r.skills ?? [r.name, r.name],
      ...(r.details ? { details: r.details.map((v) => cards[v] ?? v) } : {}),
      ...(r.dice
        ? {
            dice: {
              pattern: new RegExp(
                `^${r.dice.text
                  .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
                  .replace(/\{\w+\}/, "(\\d+)")}$`,
              ),
              side: r.dice.side,
            },
          }
        : {}),
      ...(r.extra ? { extra: true } : {}),
      canStrategy: can(r.canStrategy),
      canTactic: can(r.canTactic),
      strategy: side("strategy"),
      tactic: side("tactic"),
      ...(lasting
        ? {
            lasting: {
              ...(blank(lasting.cap) ? {} : { cap: Number(lasting.cap) }),
              discardAtZero: lasting.discardAtZero,
              status: (e) =>
                plain(lasting.status, {
                  marks: e.markers,
                  guests: e.owners?.length ?? 0,
                  stored: e.stash.length,
                }),
              ...(lasting.paysBasics ? { paysBasics: lasting.paysBasics } : {}),
              ...(lasting.dual ? { dual: true } : {}),
              cleanupText: lasting.cleanupText,
              ...(lasting.cleanup?.length
                ? {
                    cleanup: (ctx: FanContext) =>
                      start(ctx, `${base}.lasting.cleanup`, r.id)[0],
                  }
                : {}),
              ...(Object.values(lasting.on ?? {}).some((v) => v?.length)
                ? {
                    react: (ctx: FanContext, { kind, ...event }: FanEvent) =>
                      start(ctx, `${base}.lasting.on.${kind}`, r.id, event),
                  }
                : {}),
              cityMove: lasting.cityMove,
            },
          }
        : {}),
    };
  };

  const facility = (f: FacilityDef, i: number): FanFacility => ({
    card: {
      id: cards[f.id],
      name: f.name,
      image: picture(f.image),
      color: f.color,
      cost: f.cost,
      cashCost: f.cashCost,
      points: f.points,
      copies: f.copies,
      ...(f.unique ? { unique: true } : {}),
      ...(f.special ? { special: true } : {}),
      expansion: true,
    },
    text: f.text,
    note: f.note,
    ...(f.entry === "original"
      ? officials.facility(def.replaces!) === "none"
        ? {}
        : {
            entry: (ctx) =>
              ctx.api.entrySteps(ctx.state, ctx.id, def.replaces!, ctx.cell),
          }
      : f.entry?.length
        ? {
            entry: Object.assign(
              (ctx: FanContext & { cell: string }) =>
                start(ctx, `facilities.${i}.entry`, undefined, {
                  cell: ctx.cell,
                }),
              { effects: entryEffects(f.entry) },
            ),
          }
        : {}),
    ...(f.used?.length
      ? {
          used: (ctx) =>
            start(ctx, `facilities.${i}.used`, undefined, { cell: ctx.cell }),
        }
      : {}),
    ...(f.price && Object.keys(f.price).length
      ? {
          cost: (cost, city) =>
            look(cost, () => {
              const count = (color: string) =>
                city.filter((v) => v.color === color).length;
              const vars = {
                rock: 0,
                ore: 0,
                iron: 0,
                prime: 0,
                cash: 0,
                score: 0,
                ...cost,
                built: city.length,
                red: count("red"),
                yellow: count("yellow"),
                blue: count("blue"),
                wild: count("wild"),
                wildKinds: new Set(
                  city
                    .filter((v) => v.color === "wild" && !v.special)
                    .map((v) => v.name),
                ).size,
              };
              const setting = { fuel: { left: 2000 } } as Env;
              return asReward({
                ...cost,
                ...Object.fromEntries(
                  Object.entries(f.price!).map(([k, v]) => [
                    k,
                    Math.max(0, Number(value(v, vars, setting))),
                  ]),
                ),
              });
            }),
        }
      : {}),
  });

  const pattern = (p: PatternDef, i: number): FanPattern => {
    const special = p.special;
    return {
      card: {
        id: cards[p.id],
        name: p.name,
        score: p.score,
        level: p.level,
        expansion: true,
        image: picture(p.image),
        shape: p.shape,
        effect:
          special === "original"
            ? officials.pattern(def.replaces!)
            : cards[p.id],
        description: p.description,
      },
      ...(p.cost && special !== "original" ? { cost: p.cost } : {}),
      ...(Array.isArray(special) && special.length
        ? {
            special: (ctx) =>
              start(ctx, `patterns.${i}.special`, undefined, {
                markers: ctx.markers,
              }),
          }
        : {}),
      ...(p.specialText
        ? { specialText: (markers) => plain(p.specialText, { markers }) }
        : {}),
      ...(p.declaredText
        ? { declaredText: (markers) => plain(p.declaredText, { markers }) }
        : {}),
      ...(p.declared?.length
        ? { declared: (ctx) => start(ctx, `patterns.${i}.declared`) }
        : {}),
      ...(p.keepsRoles ? { keepsRoles: true } : {}),
      ...(p.afterCityMove?.length
        ? {
            afterCityMove: (ctx) =>
              start(ctx, `patterns.${i}.afterCityMove`, undefined, {
                markers: ctx.markers,
              }),
          }
        : {}),
    };
  };

  /** Goes on inside an auction, which waits for the others between bids. */
  const bidding = (then: (r: Run) => void) => (ctx: FanContext) => {
    const data = { f: [], ...ctx.data } as unknown as RunData;
    then(
      new Run(
        ctx,
        env(ctx.state, ctx.id, ctx.api, data.c),
        { ...data.v },
        [],
        data,
        def,
      ),
    );
  };
  const steps: NonNullable<FanModule["steps"]> = {
    run,
    "signal-next": (ctx) =>
      receiveSignal(ctx, def, (f, vars) =>
        !!value(f, vars, env(ctx.state, ctx.id, ctx.api)),
      ),
    "signal-over": () => {},
    "status-over": () => {},
    ...entitySteps(def),
    ...deckSteps(def, picture),
    answered,
    bids: bidding(openBids),
    raise: bidding(raiseBid),
    demolish: ({ api, state, id, player, data }) => {
      const cell = String(data.cell);
      const top = player.built[cell];
      if (!top) return;
      api.log(state, id, `拆掉 ${api.facility(top.cardId).name}`);
      if (state.oripathy)
        return api.prepend(state, [api.task("o:demolish-at", id, { cell })]);
      const [next, ...rest] = top.layers ?? [];
      if (next) player.built[cell] = { ...next, layers: rest };
      else delete player.built[cell];
    },
    "plan-drop": ({ api, state, id, player, data }) => {
      const own = player.oripathy!.blueprint;
      const i = own.indexOf(data.plan);
      if (i < 0) return;
      own.splice(i, 1);
      if (data.bottom) state.facilityDeck.push(data.plan);
      api.log(
        state,
        id,
        `${data.bottom ? "把图纸放到牌堆底" : "弃掉图纸"} ${api.facility(String(data.plan).split("@")[0]).name}`,
      );
    },
    exchange: askExchange,
    "cover-role": coverTaker,
    "cover-pick": coverPick,
    "cover-at": coverAt,
    "let-role": letRole,
    "let-at": letAt,
    "let-over": letOver,
    "stack-pay": ({ api, state, id, data }) =>
      api.decide(
        state,
        id,
        `${def.name}叠建：移除一个自己的影响力`,
        api
          .occupied(state, "self", id)
          .map((slot) =>
            api.option(
              slot,
              api.slotText(slot),
              [api.task("remove-at", id, { slot }), data.construct as Step],
              slot.slice(0, slot.lastIndexOf(":")),
            ),
          ),
        "stack-payment",
      ),
  };
  const roles = (def.roles ?? []).map(role);
  const roleNamed = (name: string) => roles[roleIndex[name]];
  const { company, expert } = def;
  const inDecks = new Set([
    ...Object.values(company?.decks ?? {}).flatMap((d) => d.roles),
    ...(expert?.attached ?? []),
    ...(def.roles ?? []).filter((r) => r.extra).map((r) => r.id),
  ]);
  const levels = (table: Record<string, Effect> | undefined, field: string) =>
    Object.fromEntries(
      Object.entries(table ?? {})
        .filter(([, v]) => v === "original" || v.length)
        .map(([level, effect]) => [
          level,
          (ctx: FanContext) =>
            effect === "original"
              ? ctx.api[
                  field === "rewards" ? "officialReward" : "officialCompany"
                ](ctx.state, ctx.id, def.replaces!, Number(level)).map((step) =>
                  renamed(step, def.replaces!, cards[company!.id]),
                )
              : start(ctx, `company.${field}.${level}`, undefined, {
                  company: cards[company!.id],
                  level: Number(level),
                }),
        ]),
    );

  const module: FanModule = {
    id: options.module,
    ...(def.replaces ? { replaces: [def.replaces] } : {}),
    roles: roles.filter((_, i) => !inDecks.has(def.roles![i].id)),
    ...(def.roles?.some((r) => r.extra)
      ? { extras: roles.filter((_, i) => def.roles![i].extra) }
      : {}),
    facilities: (def.facilities ?? []).map(facility),
    patterns: (def.patterns ?? []).map(pattern),
    steps,
  };
  if (company)
    module.company = {
      id: cards[company.id],
      name: company.name,
      image: picture(company.image),
      text: company.text,
      limit: (round) =>
        blank(company.limit)
          ? 5
          : look(5, () =>
              Math.max(
                1,
                Math.min(
                  5,
                  Math.floor(
                    Number(
                      value(company.limit, { round }, {
                        fuel: { left: 2000 },
                      } as Env),
                    ),
                  ),
                ),
              ),
            ),
      decks: Object.fromEntries(
        Object.entries(company.decks ?? {}).map(([level, d]) => [
          level,
          { label: d.label, roles: d.roles.map(roleNamed) },
        ]),
      ),
      effects: levels(company.effects, "effects"),
      rewards: levels(company.rewards, "rewards"),
    };
  if (expert) {
    module.expert = expertOf(expert);
    for (const name of Object.keys(expert.on ?? {}))
      if (expert.on![name].length && isWatched(name)) {
        // What these blocks bring about does not set them off again.
        const busy = `busy:${name}`;
        steps[`watch-${name}`] = (ctx) => {
          const notes = ((ctx.player.fanState ??= {})[options.module] ??= {});
          if (notes[busy]) return;
          // Whoever had no card left did not cover any.
          if (
            /Covered$/.test(name) &&
            !ctx.api.player(ctx.state, ctx.data.actor).selected
          )
            return;
          const own = start(ctx, `expert.on.${name}`, undefined, ctx.data);
          if (!own.length) return;
          notes[busy] = true;
          ctx.api.prepend(ctx.state, [
            ...own,
            ctx.step("watch-over", { busy }),
          ]);
        };
        steps["watch-over"] = (ctx) => {
          delete ctx.player.fanState?.[options.module]?.[ctx.data.busy];
        };
      } else if (expert.on![name].length && name !== "run")
        steps[name] = (ctx) =>
          ctx.api.prepend(
            ctx.state,
            start(ctx, `expert.on.${name}`, undefined, ctx.data),
          );
    const event = (name: string, path: string, on?: { do: Block[] }) => {
      if (on)
        steps[name] = (ctx) =>
          ctx.api.prepend(
            ctx.state,
            start(ctx, `expert.${path}.do`, undefined, ctx.data),
          );
    };
    const apart = (expert.actions ?? []).filter(ownStamp);
    if (apart.length) {
      const then = steps.dilemma;
      steps.dilemma = (ctx) => {
        then?.(ctx);
        ctx.api.prepend(
          ctx.state,
          apart
            .filter(
              (a) =>
                a.uses === ctx.data.round &&
                (!a.side || a.side === ctx.data.side),
            )
            .map((a) => ctx.step("stamp", { key: stampKey(a) })),
        );
      };
      // As for the marker of the dilemma: from the stock, or off the map.
      steps.stamp = (ctx) => {
        const { state, id, player, api, data } = ctx;
        if (api.stock(state, id) > 0) {
          ((player.fanState ??= {})[options.module] ??= {})[data.key] = 1;
          return;
        }
        const gang = player.oripathy?.gangSlots ?? [];
        api.decide(
          state,
          id,
          "本能力需要一个玩家标记：从地图取回一个自己的普通影响力",
          api
            .occupied(state, "self", id)
            .filter((slot) => !gang.includes(slot))
            .map((slot) =>
              api.option(
                slot,
                api.slotText(slot),
                [ctx.step("stamp-from", { key: data.key, slot })],
                slot.slice(0, slot.lastIndexOf(":")),
              ),
            ),
          `fan:${options.module}:stamp`,
        );
      };
      steps["stamp-from"] = (ctx) => {
        const slot = String(ctx.data.slot);
        const cut = slot.lastIndexOf(":");
        const site = ctx.state.sites[slot.slice(0, cut)];
        const index = Number(slot.slice(cut + 1));
        if (site.slots[index] !== ctx.id)
          throw new Error("需要自己的普通玩家标记");
        site.slots[index] = null;
        ((ctx.player.fanState ??= {})[options.module] ??= {})[ctx.data.key] = 1;
      };
    }
    if (expert.swaps?.some((v) => v.do?.length))
      steps["swap-used"] = (ctx) => {
        const { i, ...vars } = ctx.data;
        ctx.api.prepend(
          ctx.state,
          start(ctx, `expert.swaps.${Number(i)}.do`, undefined, vars),
        );
      };
    event("guest", "guest", expert.guest);
    event("convert", "convert", expert.convert);
    event("on-main", "onMain", expert.onMain);
    if (expert.actions?.length) {
      const act = (ctx: FanContext, guest?: string) => {
        // Two sides of one dilemma may share an id; only one was chosen.
        const i = expert.actions!.findIndex(
          (a) =>
            a.id === ctx.data.action &&
            (!guest || !!a.who) &&
            ready(a, ctx.player, ctx.state.round, guest),
        );
        const action = expert.actions![i];
        if (!action) throw new Error("抉择不可用");
        // Everybody it is open to has a turn at it of their own.
        if (action.once || action.own || (action.who && !stamped(action)))
          ((ctx.player.fanState ??= {})[options.module] ??= {})[
            usedKey(action, guest)
          ] = ctx.state.round;
        if (action.uses && !action.again && !action.own)
          ctx.player.oripathy!.dilemmas.find(
            (v) => v.round === action.uses,
          )!.used = true;
        ctx.api.prepend(
          ctx.state,
          start(
            ctx,
            `expert.actions.${i}.do`,
            undefined,
            action.who ? { actor: guest ?? ctx.id } : {},
          ),
        );
      };
      steps.ability = (ctx) => act(ctx);
      steps["guest-act"] = (ctx) => act(ctx, String(ctx.data.actor));
    }
  }

  if (def.scenario) module.scenario = scenarioOf(def.scenario);
  if (def.pieces)
    module.pieces = Object.fromEntries(
      Object.entries(def.pieces).map(([name, v]) => [name, pieceOf(name, v)]),
    );

  function pieceOf(name: string, v: PieceDef): FanPiece {
    // An entrepreneur's pieces follow whoever has that entrepreneur.
    const holds = (p: Player) =>
      !expert || p.oripathy?.entrepreneur === cards[expert.id];
    const ask = (field: Field | undefined) =>
      blank(field)
        ? undefined
        : (s: GameState, p: Player) =>
            holds(p) && look(false, () => !!value(field, {}, env(s, p.id)));
    const count = (field: Field | undefined) =>
      blank(field)
        ? undefined
        : (s: GameState, p: Player) =>
            holds(p)
              ? look(0, () =>
                  Math.max(
                    -20,
                    Math.min(
                      20,
                      Math.floor(Number(value(field, {}, env(s, p.id))) || 0),
                    ),
                  ),
                )
              : 0;
    return {
      label: v.label,
      note: v.note,
      color: v.color,
      sign: v.sign || Array.from(v.label)[0],
      cap: v.cap,
      marker: v.marker,
      neutral: v.neutral,
      weight: v.weight ?? 1,
      offered: ask(v.offered),
      only: ask(v.only),
      free: ask(v.free),
      safe: ask(v.safe),
      fixed: ask(v.fixed),
      regionBonus: count(v.regionBonus),
      regionPoints: count(v.regionPoints),
      ...(Object.values(v.on ?? {}).some((x) => x?.length)
        ? {
            on: (ctx, event, data) =>
              start(ctx, `pieces.${name}.on.${event}`, undefined, data),
          }
        : {}),
    };
  }

  function scenarioOf(e: ScenarioDef): FanScenario {
    const quests = e.quests ?? [];
    const hasEnding = quests.some(q => q.ending || q.defeat);
    const goal = hasEnding
      ? undefined
      : look(undefined, () => publicGoal(e.teams?.goal?.when));
    const bonuses = look(undefined, () => publicBonuses(e));
    const yes = (field: Field | undefined, ctx: FanContext, vars: Scope = {}) =>
      blank(field) ||
      look(false, () => !!value(field!, vars, env(ctx.state, ctx.id, ctx.api)));
    const number = (field: Field, ctx: FanContext) =>
      look(
        0,
        () => Number(value(field, {}, env(ctx.state, ctx.id, ctx.api))) || 0,
      );
    // Match the entire expression. Text, projected scores and partial
    // predicates must never stand in for the actual end condition.
    const end = typeof e.end?.when === "string" && e.end.text ? e.end.when : "";
    const cutoff = /^\s*round\s*>=\s*(\d{1,6})\s*$/.exec(end);
    const race =
      /^\s*any\(\s*players\s*,\s*([a-zA-Z_]\w*)\s*=>\s*\1\.score\s*>=\s*(\d{1,6})\s*\)\s*$/.exec(
        end,
      );
    const publicEnd = cutoff
      ? { round: Number(cutoff[1]) }
      : race
        ? { score: Number(race[2]) }
        : undefined;
    const publicFinish =
      !quests.length &&
      !!bonuses &&
      (!e.end || !!publicEnd) &&
      !e.awards?.cards.length &&
      (!e.teams?.goal || !!goal);
    if (quests.length)
      steps.quest = (ctx) =>
        resolveQuest(
          ctx,
          options.module,
          quests,
          (field) => yes(field, ctx),
          (name) => start(ctx, "parts." + name),
        );
    const moments = e.moments ?? [];
    // Asked when its turn comes: what goes before may change the answer.
    steps.moment = (ctx) => {
      const { i } = ctx.data as { i: number };
      const moment = moments[i];
      if (!moment || !yes(moment.when, ctx)) return;
      ctx.state.cause = { actor: ctx.id, text: moment.name };
      ctx.api.log(ctx.state, ctx.id, `剧本 · ${moment.name}`);
      ctx.api.prepend(ctx.state, [
        ...start(ctx, `scenario.moments.${i}.do`),
        ctx.step("moment-over"),
      ]);
    };
    steps["moment-over"] = (ctx) => {
      ctx.state.cause = null;
    };
    const phases = e.phases ?? [];
    const seats = (s: GameState) =>
      s.players.map((_, i) => s.players[(s.first + i) % s.players.length].id);
    Object.assign(steps, stageSteps(phases, seats, yes, start));
    const { events, awards } = e;
    return {
      ...(e.rules ? { rules: e.rules } : {}),
      ...(publicEnd && !hasEnding ? { publicEnd } : {}),
      publicFinish,
      ...(bonuses?.length ? { publicBonuses: bonuses } : {}),
      ...(e.harvest
        ? {
            harvests: (ctx: FanContext) =>
              look(undefined, () => {
                const n = Number(
                  value(e.harvest!.times, {}, env(ctx.state, ctx.id, ctx.api)),
                );
                return Number.isFinite(n) ? n : undefined;
              }),
          }
        : {}),
      at: (ctx, now) => {
        const order = seats(ctx.state);
        return [
          ...moments.flatMap((moment, i) =>
            moment.at !== now || !moment.do.length
              ? []
              : (now === "turn"
                  ? [ctx.id]
                  : moment.once
                    ? order.slice(0, 1)
                    : order
                ).map((id) => ({ ...ctx.step("moment", { i }), actor: id })),
          ),
          ...phases.flatMap((phase, i) =>
            phase.at === now && hasStage(phase)
              ? [{ ...ctx.step("stage", { i }), actor: order[0] }]
              : [],
          ),
          ...questSteps(ctx, now, quests, order),
        ];
      },
      ...(e.end || hasEnding
        ? {
            ends: (ctx: FanContext) =>
              (hasEnding ? questEnding(ctx.state, options.module, quests)?.text : undefined) ??
              (e.end && look(
                false,
                () => !!value(e.end!.when, {}, env(ctx.state, ctx.id, ctx.api)),
              )
                ? e.end.text
                : undefined),
          }
        : {}),
      actions: (e.actions ?? []).map((a, i) => ({
        id: a.id,
        timing: a.timing,
        per: a.per ?? "turn",
        limit: a.limit ?? 1,
        grants: look(undefined, () => publicGrants(a)),
        label: (ctx) =>
          look(a.label, () =>
            words(a.label, {}, env(ctx.state, ctx.id, ctx.api)),
          ),
        open: (ctx) => yes(a.when, ctx),
        run: (ctx) => start(ctx, `scenario.actions.${i}.do`),
      })),
      scores: (ctx) =>
        Object.fromEntries(
          (e.scores ?? [])
            .filter((v) => yes(v.when, ctx))
            .map((v) => [v.name, number(v.points, ctx)]),
        ),
      ...(events
        ? {
            events: {
              only: !!events.only,
              cards: events.cards.map((card, i) => ({
                id: cards[card.id],
                name: card.name,
                tier: card.tier,
                resource: card.resource,
                amount: card.amount,
                ...(card.goods && Object.values(card.goods).some(Boolean)
                  ? { goods: card.goods }
                  : {}),
                copies: card.copies ?? 1,
                fourOnly: card.fourOnly,
                ...(card.image ? { image: picture(card.image) } : {}),
                options: card.options.map((o, n) => ({
                  label: o.label,
                  cost: o.cost,
                  gain: o.gain,
                  open: (ctx: FanContext, place: string) =>
                    yes(o.when, ctx, { place }),
                  then: (ctx: FanContext, place: string) =>
                    start(
                      ctx,
                      `scenario.events.cards.${i}.options.${n}.do`,
                      undefined,
                      { place },
                    ),
                })),
              })),
            },
          }
        : {}),
      ...(awards
        ? {
            awards: {
              only: !!awards.only,
              cards: awards.cards.map((card, i) => {
                const base = `scenario.awards.cards.${i}`;
                const { use } = card;
                return {
                  id: cards[card.id],
                  name: card.name,
                  detail: card.text,
                  ...(card.image ? { image: picture(card.image) } : {}),
                  kept: !!card.cleanup?.length || !!use || !blank(card.points),
                  take: (ctx: FanContext) => start(ctx, `${base}.take`),
                  ...(card.cleanup?.length
                    ? {
                        cleanup: (ctx: FanContext) =>
                          start(ctx, `${base}.cleanup`),
                      }
                    : {}),
                  ...(use
                    ? {
                        use: {
                          label: use.label,
                          open: (ctx: FanContext) => yes(use.when, ctx),
                          run: (ctx: FanContext) =>
                            start(ctx, `${base}.use.do`),
                        },
                      }
                    : {}),
                  ...(blank(card.points)
                    ? {}
                    : {
                        points: (ctx: FanContext) => number(card.points!, ctx),
                      }),
                };
              }),
            },
          }
        : {}),
      ...(e.maps?.length
        ? {
            maps: e.maps.map((m) => ({
              ...m,
              ...(m.image ? { image: picture(m.image) } : {}),
              ...(m.props
                ? {
                    props: m.props.map((p) =>
                      p.image ? { ...p, image: picture(p.image) } : p,
                    ),
                  }
                : {}),
            })),
          }
        : {}),
      ...(e.teams
        ? {
            teams: {
              count: e.teams.count,
              publicFinish,
              names: e.teams.names ?? [],
              score: e.teams.score ?? "sum",
              roads: !!e.teams.roads,
              safe: !!e.teams.safe,
              regions: !!e.teams.regions,
              ...(e.teams.goal && e.teams.count === 1
                ? {
                    goal: {
                      text: e.teams.goal.text + (hasEnding ? "（如触发任务结局，以结局成败为准）" : ""),
                      ...goal,
                      won: (ctx: FanContext) =>
                        (hasEnding ? questEnding(ctx.state, options.module, quests)?.won : undefined) ??
                        yes(e.teams!.goal!.when, ctx),
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(e.goods?.length
        ? {
            goods: e.goods.map((v) => ({
              id: v.id,
              name: v.name,
              color: v.color ?? "#c98f4a",
              ...(v.icon ? { icon: v.icon } : {}),
              ...(v.image ? { image: picture(v.image) } : {}),
              start: v.start ?? 0,
              max: v.max ?? GOOD_MAX,
              rate: v.rate ?? 0,
            })),
          }
        : {}),
      notes: scenarioNotes(e, (label) => plain(label, {})),
    };
  }
  /** The round an action was last used in is kept under this name. */
  function usedKey(a: ActionDef, guest?: string) {
    // A marker of its own is there once for everybody.
    const by = guest && !ownStamp(a) ? `:${guest}` : "";
    return `used:${a.id}${a.side ?? ""}${by}`;
  }
  /** It has a marker of its own beside that of its dilemma. */
  function ownStamp(a: ActionDef) {
    return !!a.stamp && !!a.own && !!a.uses && !a.again;
  }
  function stampKey(a: ActionDef) {
    return `stamp:${a.id}${a.side ?? ""}`;
  }
  /** It takes the marker of its dilemma, whoever uses it. */
  function stamped(a: ActionDef) {
    return !!a.uses && !a.own && !a.again;
  }
  function ready(a: ActionDef, p: Player, round: number, guest?: string) {
    const last = p.fanState?.[options.module]?.[usedKey(a, guest)];
    if (a.once && last !== undefined) return false;
    if ((a.own || (a.who && !stamped(a))) && !a.again && last === round)
      return false;
    if (!a.uses) return true;
    if (ownStamp(a) && !p.fanState?.[options.module]?.[stampKey(a)])
      return false;
    const d = p.oripathy?.dilemmas.find((v) => v.round === a.uses);
    return (
      !!d &&
      (!a.side || a.side === d.side) &&
      (a.again || a.own || (d.marker && !d.used))
    );
  }
  function expertOf(e: ExpertDef): NonNullable<FanModule["expert"]> {
    const ask_ = (
      field: Field | undefined,
      s: GameState,
      p: Player,
      vars: Scope = {},
      api?: FanApi,
    ) =>
      look(false, () => !!value(field, vars, env(s, p.id, api, undefined, p)));
    const kept = (p: Player) => p.fanState?.[options.module] ?? {};
    const marked = [
      ...Object.keys(zones).filter((k) => zones[k].markers),
      ...(e.actions ?? []).filter(ownStamp).map(stampKey),
    ];
    const stored = Object.keys(zones).filter((k) => zones[k].facilities);
    const items = (p: Player, key: string): any[] => {
      const v = kept(p)[key];
      return Array.isArray(v) ? v : [];
    };
    const dilemma = (round: number) => e.dilemmas[(round - 1) / 2];
    const live = (p: Player) =>
      (e.attached ?? [])
        .map((v) => cards[v])
        .filter((r) => !p.removed.includes(r));
    return {
      id: cards[e.id],
      name: e.name,
      face: expertFace(picture(e.image)) ?? "",
      portraits: {
        ...(e.avatar ? { avatar: picture(e.avatar) } : {}),
        ...(e.bust ? { bust: picture(e.bust) } : {}),
      },
      dilemmas: e.dilemmas.map(
        (d) => expertFace(picture(d.image), d.back && picture(d.back)) ?? "",
      ),
      describe: (round, side) => dilemma(round)?.[side === "A" ? "a" : "b"],
      marked: (round, side) => !!dilemma(round)?.marked?.includes(side as "A"),
      actions(p, add, s, available, canPay, canDock) {
        const api = fanApiFor(s);
        for (const a of e.actions ?? []) {
          if (a.who === "opponent" || !ready(a, p, s.round)) continue;
          const vars: Scope = a.who ? { actor: p.id } : {};
          if (!blank(a.when) && !ask_(a.when, s, p, vars, api)) continue;
          const label = look(a.label, () =>
            words(a.label, vars, env(s, p.id, api, undefined, p)),
          );
          const { timing } =
            a.turns?.find((v) => ask_(v.when, s, p, {}, api)) ?? a;
          if (timing === "quick") add(a.id, label);
          else add(a.id, label, timing === "free" ? "free" : true);
        }
      },
      ...(e.actions?.some((a) => a.who)
        ? {
            guestActions: (s: GameState, owner: Player, actor: Player) => {
              const vars = { actor: actor.id };
              return e.actions!.flatMap((a) =>
                a.who &&
                ready(a, owner, s.round, actor.id) &&
                (blank(a.when) || ask_(a.when, s, owner, vars))
                  ? [
                      {
                        id: a.id,
                        label: `${e.name} · ${look(a.label, () =>
                          words(a.label, vars, env(s, owner.id)),
                        )}`,
                        timing: (
                          a.turns?.find((v) => ask_(v.when, s, owner, vars)) ??
                          a
                        ).timing,
                      },
                    ]
                  : [],
              );
            },
          }
        : {}),
      ...(e.guest
        ? {
            guestAction: (s: GameState, owner: Player, actor: Player) =>
              owner.id !== actor.id &&
              (blank(e.guest!.when) ||
                ask_(e.guest!.when, s, owner, { actor: actor.id }))
                ? look(e.guest!.label, () =>
                    words(
                      e.guest!.label,
                      { actor: actor.id },
                      env(s, owner.id),
                    ),
                  )
                : undefined,
          }
        : {}),
      ...(e.convert
        ? {
            convertSpecial: (p: Player, s?: GameState) =>
              s && ask_(e.convert!.when, s, p)
                ? {
                    label: e.convert!.label,
                    required: e.convert!.required,
                    forced: e.convert!.forced,
                    badge: e.convert!.badge,
                  }
                : undefined,
          }
        : {}),
      ...(e.onMain
        ? {
            onMainAction: (
              ctx: FanContext,
              { actor, action }: { actor: string; action: string },
            ) =>
              blank(e.onMain!.when) ||
              ask_(e.onMain!.when, ctx.state, ctx.player, { actor, action })
                ? [ctx.step("on-main", { actor, action })]
                : [],
          }
        : {}),
      ...(blank(e.sharedLevel)
        ? {}
        : {
            sharedLevel: (
              s: GameState,
              owner: Player,
              actor: Player,
              company: string,
            ) =>
              look(0, () =>
                Math.max(
                  0,
                  Math.min(
                    5,
                    Number(
                      value(
                        e.sharedLevel,
                        { actor: actor.id, company },
                        env(s, owner.id),
                      ),
                    ) || 0,
                  ),
                ),
              ),
          }),
      score: (p, s, api) =>
        Object.fromEntries(
          (e.scores ?? [])
            .filter(
              (v) =>
                !v.others && (blank(v.when) || ask_(v.when, s, p, {}, api)),
            )
            .map((v) => [
              v.name,
              look(
                0,
                () => Number(value(v.points, {}, env(s, p.id, api))) || 0,
              ),
            ]),
        ),
      scoreOther: (owner, p, s) =>
        s && owner.id !== p.id
          ? Object.fromEntries(
              (e.scores ?? [])
                .filter(
                  (v) =>
                    v.others &&
                    (blank(v.when) || ask_(v.when, s, owner, { actor: p.id })),
                )
                .map((v) => [
                  v.name,
                  look(
                    0,
                    () =>
                      Number(
                        value(v.points, { actor: p.id }, env(s, owner.id)),
                      ) || 0,
                  ),
                ]),
            )
          : {},
      ...(e.scoreChange
        ? {
            scoreOverride: (p: Player, _round: number, s?: GameState) =>
              s && ask_(e.scoreChange!.when, s, p)
                ? (n: number, free: number) => {
                    const vars = { n, free };
                    look(undefined, () =>
                      atOnce(s, p, "expert.scoreChange.do", vars),
                    );
                    return look("", () =>
                      words(e.scoreChange!.text, vars, env(s, p.id)),
                    );
                  }
                : undefined,
          }
        : {}),
      ...(blank(e.banTactic)
        ? {}
        : {
            blocksTactic: (p: Player, role: string, s?: GameState) =>
              !!s && ask_(e.banTactic, s, p, { role }),
          }),
      ...(blank(e.keepOnce)
        ? {}
        : {
            keepOnce: (p: Player, s?: GameState) =>
              !!s && ask_(e.keepOnce, s, p),
          }),
      ...(blank(e.blocksCity)
        ? {}
        : {
            blocksCity: (s: GameState, p: Player, node: string) =>
              ask_(e.blocksCity, s, p, { place: node }),
          }),
      ...(blank(e.cityInfluence)
        ? {}
        : {
            cityInfluence: (p: Player, s: GameState) =>
              regional(
                0,
                () => Number(value(e.cityInfluence, {}, env(s, p.id))) || 0,
              ),
          }),
      ...(blank(e.winsTies)
        ? {}
        : {
            winsTies: (p: Player, s: GameState) =>
              regional(false, () => !!value(e.winsTies, {}, env(s, p.id))),
          }),
      ...(blank(e.tracksHarvest)
        ? // A skill that waits for it needs nothing else to be set.
          e.on?.harvested?.length
          ? { tracksHarvest: () => true }
          : {}
        : {
            tracksHarvest: (p: Player, s?: GameState) =>
              !!s && ask_(e.tracksHarvest, s, p),
          }),
      ...(marked.length
        ? {
            storedMarkers: (p: Player, owner: string) =>
              marked.reduce((n, key) => {
                const v = kept(p)[key];
                return (
                  n +
                  (Array.isArray(v)
                    ? v.filter((x) => x === owner).length
                    : owner === p.id
                      ? Number(v) || 0
                      : 0)
                );
              }, 0),
          }
        : {}),
      ...(stored.length
        ? {
            storedFacilities: (p: Player) =>
              stored.flatMap((key) =>
                items(p, key).map((v) => (typeof v === "string" ? v : v.id)),
              ),
          }
        : {}),
      ...(e.extraSite
        ? {
            buildingSlot: (p: Player, s?: GameState) =>
              s && ask_(e.extraSite!.when, s, p)
                ? (id: string, color: Facility["color"]) => {
                    ((p.fanState ??= {})[options.module] ??= {})[
                      e.extraSite!.zone
                    ] = [
                      ...items(p, e.extraSite!.zone),
                      { id, color, turned: false },
                    ];
                  }
                : undefined,
          }
        : {}),
      ...(e.counter?.start ? { startMarkers: e.counter.start } : {}),
      ...(e.counter?.keepsRemoved ? { keepsRemoved: true } : {}),
      ...(e.plans?.length
        ? {
            plans: (p: Player) => {
              const had: Record<string, number> = {};
              return e.plans!.flatMap(({ card, copies }) =>
                Array.from({ length: copies }, () => {
                  const id = cards[card] ?? card;
                  had[id] = (had[id] ?? -1) + 1;
                  return `${id}@${p.id}-${had[id]}`;
                }),
              );
            },
          }
        : {}),
      ...(e.stack
        ? {
            stack: {
              allowed: (
                s: GameState,
                p: Player,
                above: Facility,
                below: Facility,
              ) =>
                (e.stack!.points === "any" ||
                  above.points > below.points ||
                  (e.stack!.points === "same" &&
                    above.points === below.points)) &&
                (!e.stack!.influence ||
                  fanApiFor(s).occupied(s, "self", p.id).length > 0) &&
                (blank(e.stack!.when) ||
                  ask_(e.stack!.when, s, p, {
                    above: above.id,
                    below: below.id,
                  })),
              ...(e.stack.influence ? { note: "移除自己的一个影响力" } : {}),
              steps: (ctx: FanContext, construct: Step) =>
                e.stack!.influence
                  ? [ctx.step("stack-pay", { construct })]
                  : [construct],
            },
          }
        : {}),
      ...(blank(e.subsidy)
        ? {}
        : {
            subsidy: (p: Player, s: GameState) => ask_(e.subsidy, s, p),
          }),
      ...(e.swaps?.length
        ? {
            swaps: (
              owner: Player,
              s: GameState,
              buyer: string,
              facility?: string,
            ) =>
              e.swaps!.flatMap((v: Spread, index) => {
                const mine = owner.id === buyer;
                const who = v.who ?? "opponent";
                if (who === "self" ? !mine : who === "opponent" && mine)
                  return [];
                if (
                  !blank(v.when) &&
                  // Not told which facility: it may well be the right one.
                  (facility || !/\bfacility\b/.test(String(v.when))) &&
                  !ask_(v.when, s, owner, { actor: buyer, facility })
                )
                  return [];
                return [
                  {
                    index,
                    owner: owner.id,
                    source: e.name,
                    pay: v.pay,
                    for: v.for,
                    most: v.most ?? 1,
                    ...(v.toOwner ? { toOwner: true } : {}),
                    ...(v.group === undefined ? {} : { group: v.group }),
                  },
                ];
              }),
          }
        : {}),
      endRound: (p) => {
        const mine = p.fanState?.[options.module];
        for (const key of Object.keys(zones))
          if (zones[key].round && mine) delete mine[key];
        for (const a of e.actions ?? [])
          if (ownStamp(a) && !a.once && mine) delete mine[usedKey(a)];
      },
      ...(e.attached?.length
        ? {
            attached: e.attached.map(roleNamed),
            separateAttachedRecall: true,
            ...(e.back
              ? {
                  back: {
                    id: `fan-${cards[e.id]}` as const,
                    label: e.back.label,
                    short: (name: string) => name.slice(0, 2),
                  },
                }
              : {}),
          }
        : {}),
      ...(e.attachedReturn
        ? {
            reconcile(s: GameState, p: Player, log: FanApi["log"]) {
              const left = live(p);
              if (
                !left.length ||
                !left.every((r) => s.players.some((v) => v.discard.includes(r)))
              )
                return;
              for (const v of s.players)
                v.discard = v.discard.filter((r) => !left.includes(r));
              p.hand.push(...left);
              log(s, p.id, plain(e.attachedReturn, { count: left.length }));
            },
          }
        : {}),
      presentation: {
        handLabel: e.handLabel,
        counter: e.counter && {
          label: e.counter.label,
          note: e.counter.note,
        },
        ...(e.patternNote
          ? {
              patternNote: (p, patternId) =>
                look(undefined, () =>
                  value(
                    e.patternNote!.when,
                    { ...notesOf(p), shown: patternId },
                    { fuel: { left: 2000 } } as Env,
                  )
                    ? {
                        label: e.patternNote!.label,
                        source: e.patternNote!.source,
                        lines: e.patternNote!.lines,
                      }
                    : undefined,
                ),
            }
          : {}),
        ...(e.extraSite
          ? {
              buildSite: {
                name: e.extraSite.name,
                label: e.extraSite.label,
                hint: e.extraSite.hint,
              },
            }
          : {}),
      },
    };
  }
  /** Notes a viewer was sent, by name, for texts worked out on their screen. */
  const notesOf = (p: { fanState?: Player["fanState"] }): Scope => ({
    ...Object.fromEntries(
      Object.entries(zones).map(([k, z]) => [
        k,
        z.start === undefined ? 0 : z.start,
      ]),
    ),
    ...p.fanState?.[options.module],
  });
  module.zones = def.scenario?.quests?.length
    ? { ...zones, ...questZones(def.scenario.quests) }
    : zones;
  if (def.statuses?.length) module.statuses = def.statuses;
  if (def.reactions?.length) module.reactions = def.reactions;
  if (def.overrides?.length) module.overrides = def.overrides;
  if (def.entities?.length) module.entities = def.entities;
  if (def.commands?.length)
    module.commands = def.commands.map((cmd) =>
      cmd.card ? { ...cmd, card: cards[cmd.card] ?? cmd.card } : cmd,
    );
  if (def.decks?.length) module.decks = def.decks;
  if (def.panel) module.panel = def.panel;
  if (def.economy) module.economy = def.economy;
  if (def.signals?.length) module.signals = def.signals;
  if (def.triggers?.length) module.triggers = def.triggers;
  if (def.listen?.length) module.listen = def.listen;
  const stamps = (expert?.actions ?? []).filter(ownStamp);
  if (stamps.length)
    module.stamps = stamps.map((a) => ({
      label: a.label.replace(/\{[^}]*\}/g, "").trim() || "技能",
      key: stampKey(a),
      used: usedKey(a),
    }));
  const counts = Object.entries(expert?.on ?? {}).flatMap(([on, list]) =>
    (Array.isArray(list) ? list : []).flatMap((b, i) =>
      b.do === "if" && !b.off && Number(b.every) > 1
        ? [
            {
              label: EXPERT_EVENTS[on as "placed"] ?? "技能",
              key: countKey(`expert.on.${on}.${i}`),
              every: Number(b.every),
            },
          ]
        : [],
    ),
  );
  if (counts.length) module.counts = counts;
  indexWorkshopSkills(module, roles, def);
  return module;
}

/** Under which note a block counts, by where it stands. */
const countKey = (path: string) => `count:${path}`;

/** Where the effects of replaced official cards are looked up. */
type Officials = {
  pattern: (id: string) => string;
  facility: (id: string) => string;
};
let officials: Officials = { pattern: (id) => id, facility: (id) => id };
export const setOfficials = (found: Officials) => {
  officials = found;
};
