import type { Rollback } from "./rollback.ts";
export type Resource = "rock" | "ore" | "iron" | "prime" | "cash" | "score";
export type Wallet = Record<Resource, number>;
export type Reward = Partial<Wallet>;
export type Color = "red" | "blue" | "yellow" | "wild";
export type Step = {
  kind: string;
  actor: string;
  data?: Record<string, unknown>;
};
export type Option = {
  id: string;
  label: string;
  steps: Step[];
  target?: string;
  image?: string;
};
export type TradePlan = Partial<
  Record<"rock" | "ore" | "iron" | "prime", number>
>;
export type TradeOffers = Partial<
  Record<Resource, { price: number; buy: boolean; sell: number }>
>;
export type Decision = {
  /** Absent on old saves, which still support the original single choices. */
  trade?: TradeOffers;
  exchange?: { batch: BatchChoice; step: Step };
  /** Martin's paid 5B action. Older saves do not carry this flag. */
  blueprintOnly?: boolean;
  playerId: string;
  title: string;
  options: Option[];
  private?: boolean;
  kind: string;
  /** Public geometry of the acting player's unconfirmed collection plan. */
  map?: {
    roads: string[];
    selected: string[];
    free: boolean;
    tollExemptNodes?: string[];
  };
};
/** Private, persisted choices. Only readiness and the viewer's decision are sent. */
export type ParallelPhase = {
  id: string;
  kind: "select-role" | "harvest";
  order: string[];
  players: Record<
    string,
    {
      revision: number;
      ready: boolean;
      decision: Decision | null;
      queue: Step[];
      effects: Step[];
    }
  >;
};
export type ChoicePreview = {
  roads?: string[];
  selected?: string[];
  tolls?: { road: string; amount: number; recipients: string[] }[];
  cells?: string[];
  patternId?: string;
};
export type Facility = {
  id: string;
  name: string;
  special?: boolean;
  color: Color;
  cost: Reward;
  cashCost: number;
  points: number;
  unique?: boolean;
  image: string;
  effect: string;
  copies: number;
  expansion?: boolean;
  index: number;
  oripathy?: boolean;
};
export type Role = {
  id: string;
  name: string;
  image: string;
  strategy: string;
  tactic: string;
  expansion?: boolean;
  operative?: boolean;
  oripathy?: boolean;
};
export type NodeDef = {
  id: string;
  region: string;
  tier: "green" | "yellow" | "red";
  x: number;
  y: number;
  slots: number;
};
export type RoadDef = {
  id: string;
  region: string;
  nodes: string[];
  x: number;
  y: number;
  slots: number;
};
export type BoardDef = { nodes: NodeDef[]; roads: RoadDef[]; image: string };
export type Site = {
  resource: Resource | null;
  amount: number;
  slots: (string | null)[];
  publicRoad?: boolean;
};
export type Built = { cardId: string; used: boolean; layers?: Built[] };
export type PatternClaim = {
  patternId: string;
  cooldown: number;
  uses: number;
  /**
   * The city cells whose facilities formed it, as keys of built ("7");
   * absent in older saves.
   */
  cells?: (string | number)[];
};
export type Persistent = {
  /** Public source of this stay, cleared when the role leaves play. */
  sourceLabel?: string;
  sourceShort?: string;
  usedRound?: number;
  roleId: string;
  markers: number;
  stash: string[];
  once?: boolean;
  owners?: string[];
  node?: string;
  cell?: string;
  mortgageCardId?: string;
};
/** Components on a dilemma, separate from its action marker. */
export type Instruction = {
  owners: string[];
  resources: Resource[];
  roles: string[];
  facilities: { cardId: string; color: Color; inverted: boolean }[];
  spent: Color[];
  company?: string;
  pattern?: string;
  city?: boolean;
};
export type Player = {
  instructions?: Record<number, Instruction>;
  disabledTactics?: string[];
  harvestTrack?: {
    round: number;
    totals: Reward;
    placed: Resource[];
    previous: Resource[];
  };
  freezeRound?: number;

  id: string;
  name: string;
  seat: number;
  wallet: Wallet;
  city: string | null;
  hand: string[];
  discard: string[];
  selected: string | null;
  revealed: boolean;
  built: Record<string, Built>;
  claims: PatternClaim[];
  removedBy?: string[];
  enterprise: Record<string, number>;
  /** Legacy preview field; original departments are shared through GameState.activeLab. */
  lab: number;
  persistent: Persistent[];
  removed: string[];
  privateRemoved: string[];
  tokenLimit: number;
  roleUsedThisTurn: boolean;
  /**
   * The role cards used this round, in order, and how: "strategy", "tactic",
   * "strategy-tactic" or "tactic-strategy". Public once used; cleared each round.
   */
  played?: { role: string; mode: string; hits?: RoleHit[] }[];
  coveredFlows?: string[];
  prediction?: { action: string; label: string; public: boolean };
  fanDual?: { round: number; source: string };
  exclusiveCompany?: string;
  partnership?: boolean;
  convertedSpecial?: boolean;
  singleCovered?: string[];
  revelation?: {
    count: number;
    used?: boolean;
    supply?: number;
    quick?: boolean;
  };
  fanCityRemovals?: number;
  oripathy?: {
    entrepreneur: string | null;
    dilemmas: {
      round: number;
      side: "A" | "B";
      used: boolean;
      marker: boolean;
    }[];
    markers: number;
    gangSlots: string[];
    awards: string[];
    blueprint: string[];
    turnBlocked?: boolean;
  };
};
/**
 * What one side of a role card did to another player, summed while the card
 * resolves. A record for the table to read; no rule depends on it.
 */
export type RoleHit = {
  side: "strategy" | "tactic";
  target: string;
  /** Net change of their resources and points. */
  wallet?: Reward;
  /** Net change of their cooperation levels, by company. */
  enterprise?: Record<string, number>;
  /** Sites they lost an influence marker from. */
  removed?: string[];
  moved?: { from: string; to: string }[];
  /** The unlocked enterprise effect of theirs that was triggered. */
  borrowed?: { company: string; level: number };
  /** Given the card itself, or asked to put a marker on it. */
  given?: "card" | "marker";
};
export type GameEvent = {
  seq: number;
  round: number;
  actor: string | null;
  text: string;
  visibility?: string[];
  /** The phase the entry was written in; absent in older saves. */
  phase?: GameState["phase"];
  /** In the action phase, which of the round's two turns: 1 or 2. */
  lap?: number;
  /**
   * Balances of the players whose resources changed since the last public
   * entry, as they stand after it. Resource counters are public information.
   */
  wallets?: Record<string, Wallet>;
  /**
   * For a choice, where the chosen option starts in the text: the part
   * before it is the question. Absent when the option says it all, and in
   * older saves.
   */
  answer?: number;
};
export type ScoreLine = {
  playerId: string;
  ongoing: number;
  expert?: Record<string, number>;
  regions: Record<string, number>;
  resources: Reward;
  total: number;
};
export type GameState = {
  regionWarnings?: { region: string; owner: string; role: string }[];
  rulesVersion: string;
  expansion: boolean;
  trackFanCityRemovals?: boolean;
  oripathy?: {
    expert: boolean;
    entrepreneurs: string[];
    security: string[];
    contracts: string[];
    awards: string[];
    /** Who took each 授勋 card, by card; absent in older saves. */
    awardsTaken?: Record<string, string>;
    flows: string[];
    lock: { owner: string; turn: number; region: string } | null;
    gavial: { owner: string; node: string } | null;
    /**
     * Trial rulings awaiting the co-authors' decision (see pendingRulings in
     * engine.ts): 阿米娅's 合作协议 used when its owner chooses, 缪尔赛思
     * discarded once its flows are spent, 百炼嘉维尔's move limited to one
     * road. Absent or false keeps the earlier readings.
     */
    pendingRulings?: boolean;
    /**
     * Set only while replaying commands recorded before v0.29, when any
     * 建设 could also build straight from 马丁's blueprints. Never saved.
     */
    openBlueprints?: boolean;
    turn: number;
    marketUnder: Record<string, string[]>;
  };
  revision: number;
  phase: "setup" | "select" | "actions" | "harvest" | "cleanup" | "finished";
  round: number;
  lap: number;
  first: number;
  active: number;
  mainDone: boolean;
  mainRemaining: number;
  /** Non-special credits within mainRemaining; absent in older saves. */
  ordinaryMainRemaining?: number;
  extraOnly: boolean;
  roleBlocked: boolean;
  roleDualThisTurn: boolean;
  /**
   * The action now resolving and who took it (「W · 策略」, 「城市移动」), so a
   * player whose influence it removes is told why. Absent in older saves.
   */
  cause?: {
    actor: string;
    text: string;
    /** While a role card resolves: which of its sides. */
    side?: RoleHit["side"];
  } | null;
  /**
   * Set only while replaying commands recorded when 动员配套体系 placed an
   * influence instead of replacing one. Never saved.
   */
  mobilizePlaces?: boolean;
  legacyShift?: boolean;
  /**
   * Set only while replaying commands recorded before "v0.32.1-cleanup", when
   * the cleanup order also listed effects that could do nothing. Never saved.
   */
  listIdleCleanup?: boolean;
  /**
   * Set only while replaying commands recorded before "v0.33-cards", when
   * 城市化区域 yellow gave points, 岩蹄安保 4 placed an influence instead of
   * replacing one and 艾格尼丝 got no command in the covering of round 1.
   * Never saved.
   */
  legacyCards?: boolean;
  /**
   * Set only while replaying commands recorded before "v0.33-fan", when
   * 赫德雷's tactic was paid before his strategy's 金券 arrived and 伊万's
   * 「意义」 counted his own 启示 as an opponent's. Never saved.
   */
  legacyFan?: boolean;
  /** Replay commands recorded before the 0.32.1 card corrections. */
  legacyCards032?: boolean;
  /**
   * The fan branch had settled part of `legacyCards032` earlier: 拓荒企业家's
   * 1B first, then also 银灰's 制衡战略. Only 艾格尼丝's 5B and 1B were left.
   */
  settled032?: "pioneer" | "silverash";
  /** Replay commands recorded while the second seat had to place at setup. */
  legacySecondSeat?: boolean;
  players: Player[];
  board: BoardDef;
  sites: Record<string, Site>;
  market: string[];
  facilityDeck: string[];
  extensions: string[];
  eventDecks: Record<string, string[]>;
  activeEnterprises: string[];
  /** Optional for existing preview saves; null when Rhine Lab is not in the game. */
  activeLab?: number | null;
  enterpriseDeck: string[];
  operativeDeck: string[];
  companyDecks?: Record<string, Record<number, string[]>>;
  patterns: string[];
  randomState: number;
  queue: Step[];
  scheduled: { at: string; step: Step }[];
  decision: Decision | null;
  /** Absent in older saves. Independent choices share one completion barrier. */
  parallel?: ParallelPhase | null;
  log: GameEvent[];
  /** Each player's balance at the last public log entry that recorded it. */
  logWallets?: Record<string, Wallet>;
  /** The way back out of the action now being chosen; never shown to players. */
  rollback?: Rollback;
  firstOverride: number | null;
  finalScores: ScoreLine[];
  winners: string[];
};
export type Command = {
  type:
    | "choose"
    | "choose-many"
    | "trade"
    | "main"
    | "role"
    | "declare"
    | "special"
    | "ability"
    | "end"
    /** Step back out of an unfinished action (see rollback.ts). */
    | "undo";
  optionId?: string;
  optionIds?: string[];
  trade?: TradePlan;
  action?: string;
  mode?: string;
  patternId?: string;
};
export type LegalAction = {
  quickBadge?: string;
  id: string;
  label: string;
  group: string;
  command: Command;
  target?: string;
  /** A note on the action, read out with it. */
  hint?: string;
  /**
   * Where the action's right comes from, when that matters (strategy and
   * tactic in a row): each source, and whether using the action spends it.
   */
  sources?: ActionSource[];
};
export type ActionSource = {
  name: string;
  /** Short, 「用后弃置」 or 「不消耗」. */
  note: string;
  spent: boolean;
};
export type InfluencePlacement = {
  target: string;
  optionId: string;
  label: string;
};
export type BatchChoice = {
  exchange?: { unit: string; rates: Reward; replaces: string[] };
  count: number;
  label: string;
  limits: Record<string, number>;
};
/** Who holds how much influence in one region, as end-game scoring counts it. */
export type RegionStanding = {
  region: string;
  sites: string[];
  players: {
    playerId: string;
    /** Influence on the region's sites and roads. */
    influence: number;
    /** 2 for a city parked in the region (more with some entrepreneurs). */
    city: number;
    /** Security contracts and gang bonuses. */
    other: number;
    total: number;
    /**
     * Where the count comes from, for the table's hover text: the sites
     * holding this player's influence (a site twice for two pieces), which of
     * those are gang pieces, where the city is parked, and each bonus by name.
     * Absent from callers that predate it.
     */
    detail?: {
      sites: string[];
      gang: string[];
      city: string | null;
      bonuses: { name: string; value: number }[];
    };
  }[];
  /** Everyone tied for the most, when that is above zero. */
  leaders: string[];
  /** Who scores the region now: the sole leader, or a tie-breaker. */
  winner: string | null;
  /** What the winner would score at the end, as things stand. */
  points: number;
};
/** The back of a face-down role card: which of the three decks it came from. */
export type CardBack = "role" | "rhodes" | "flow" | "hat" | `fan-${string}`;
export type PlayerView = Omit<
  GameState,
  | "queue"
  | "scheduled"
  | "decision"
  | "randomState"
  | "facilityDeck"
  | "eventDecks"
  | "enterpriseDeck"
  | "companyDecks"
  | "operativeDeck"
  | "players"
  | "parallel"
  | "rollback"
> & {
  /** The action this player may still step back out of. */
  undo?: { label: string } | null;
  companyStocks?: Record<string, Record<number, number>>;
  parallel?: {
    id: string;
    kind: ParallelPhase["kind"];
    participants: string[];
    ready: string[];
    /** Scoped to this player's pending choice, unchanged by other submissions. */
    choiceToken: string | null;
  } | null;
  players: (Omit<Player, "hand" | "selected" | "privateRemoved" | "lab"> & {
    hand: string[];
    boxedAtSetup?: string[];
    handCount: number;
    selected: string | null;
    availableMarkers: number;
    /** Backs of this player's face-down role cards; backs are public. */
    coveredBacks: CardBack[];
  })[];
  decision:
    | (Omit<Decision, "options"> & {
        batch?: BatchChoice;
        options: (Omit<Option, "steps"> & { preview?: ChoicePreview })[];
      })
    | null;
  me: string;
  actions: LegalAction[];
  deckCounts: { facility: number; operatives: number };
  /** Influence by region and who would score it, from public pieces. */
  regionStandings?: RegionStanding[];
  /** Reachable destinations for a drag preview before starting the city action. */
  cityDestinations?: {
    target: string;
    road: string;
    optionId: string;
    label: string;
  }[];
  /**
   * 复合动力系统 open as this seat's special action and affordable: the 源岩
   * counts it can pay with (the rest in 异铁) and where the free move can go.
   */
  compositeMove?: {
    payments: number[];
    destinations: {
      target: string;
      road: string;
      optionId: string;
      label: string;
    }[];
  };
  /** Legal influence transfers for this seat's current action, without effects. */
  influenceMoves?: { from: string; owner: string; destinations: string[] }[];
  /** Legal slots before choosing deployment as this seat's main action. */
  influencePlacements?: InfluencePlacement[];
  /** Legal exploration choices before starting the current seat's main action. */
  explorationTargets?: { target: string; optionId: string; label: string }[];
};
