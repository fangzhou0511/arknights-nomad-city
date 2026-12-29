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
/** Public facts about a workshop command, never the pending effects or hand identities. */
export type WorkshopOrder = {
  module: string;
  commandId: string;
  source?: string;
  order?: "move" | "strike";
  cost: Reward;
  goods: Record<string, number>;
  targetUnit?: string;
  targetOwner?: string;
  site?: string;
};
export type Option = {
  workshopOrder?: WorkshopOrder;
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
  /** "together" is a question a scenario puts to several at once. */
  kind: "select-role" | "harvest" | "together";
  /** For "together": what it is about, and what goes on with the answers. */
  title?: string;
  then?: Step;
  as?: string;
  order: string[];
  players: Record<
    string,
    {
      revision: number;
      ready: boolean;
      decision: Decision | null;
      queue: Step[];
      effects: Step[];
      answer?: unknown;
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
  /** What beginning here gives, on a map of a scenario's own. */
  start?: NodeStart;
};
export type NodeStart = {
  gain?: Reward;
  /** Nobody may begin here in games of this many players. */
  closed?: number[];
};
export type RoadDef = {
  id: string;
  region: string;
  nodes: string[];
  x: number;
  y: number;
  slots: number;
};
export type BoardDef = {
  nodes: NodeDef[];
  roads: RoadDef[];
  image: string;
  /** Set for a map of a scenario's own. */
  own?: boolean;
};
export type MapPoint = [number, number];
/** Exactly where a place is drawn; its usual shape stands around x, y. */
export type SiteShape = {
  frame: { x: number; y: number; w: number; h: number };
  resource?: { x: number; y: number; w: number; h: number };
  slots: { x: number; y: number }[];
};
export type MapNode = Omit<NodeDef, "region"> & { shape?: SiteShape };
export type MapRoad = Omit<RoadDef, "region"> & {
  shape?: SiteShape;
  /** The way from each place to the toll box, where it is not straight. */
  paths?: Record<string, MapPoint[]>;
};
/** A piece of scenery; only for the eye. */
export type MapProp = {
  kind: string;
  /** The picture of a piece of the author's own, of the kind `own`. */
  image?: string;
  /** Which of the pictures of its kind; the first if none. */
  look?: number;
  x: number;
  y: number;
  /** In hundredths of its usual size. */
  size?: number;
  /** In degrees, clockwise. */
  turn?: number;
  flip?: boolean;
};
/** A map of a scenario's own. The letter of a place's id is its region. */
export type MapDef = {
  /** The player counts it is for. */
  seats: number[];
  name?: string;
  /** The picture below, over the whole 1000 × 1000 the places stand on. */
  image?: string;
  /** The picture already shows the places and roads. */
  printed?: boolean;
  view?: { x: number; y: number; w: number; h: number };
  regions?: Record<string, { name?: string; color?: string; ground?: string }>;
  /** The ground beyond the places, such as a sea; land everywhere if none. */
  around?: string;
  /** Another shape for the coasts and borders between grounds. */
  grain?: number;
  /** What the board is cut out to; all of the view if none. */
  edge?: string;
  /** How much stands about on the ground by itself, from 1 to 3. */
  decor?: number;
  /** The kinds that do; what nature grows on each ground if none. */
  grows?: string[];
  /** Another way to scatter them. */
  scatter?: number;
  /** Scenery the author put somewhere. */
  props?: MapProp[];
  nodes: MapNode[];
  roads: MapRoad[];
  /** The outline of the dust over the red places; drawn around them if none. */
  fog?: string;
};
export type Site = {
  modClosed?: boolean;
  modLocked?: boolean;
  modBuilding?: {name:string;resource:Resource;count:number};
  resource: Resource | null;
  amount: number;
  slots: (string | null)[];
  publicRoad?: boolean;
  /** A scenario's own resources gathered here on top, by id. */
  goods?: Record<string, number>;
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
  /** Uses of a scenario's own actions, by how long they count. */
  scriptUses?: Partial<
    Record<"turn" | "round" | "game", Record<string, number>>
  >;
  /** A scenario's own resources, by id. */
  goods?: Record<string, number>;
  economyCaps?: Record<string, number>;
  economyDebt?: Record<string, number>;
  /** Notes kept by card packs, by module and name. */
  fanState?: Record<string, Record<string, unknown>>;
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
  /** The phase of a scenario's own it was written in, by name. */
  stage?: string;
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
  /** A card pack's sound to play with the entry, as `<pack>/<name>`. */
  sound?: string;
};
export type ScoreLine = {
  playerId: string;
  ongoing: number;
  expert?: Record<string, number>;
  /** The scenario's own score items, by name. */
  script?: Record<string, number>;
  regions: Record<string, number>;
  resources: Reward;
  total: number;
};
/** Five and six only on a scenario's own map. */
export type SeatCount = 2 | 3 | 4 | 5 | 6;
/** What a table plays differently from the printed rules; see scenario.ts. */
export type TableRules = {
  rounds?: number;
  /** Turns each player takes in a round. */
  laps?: number;
  tokens?: number;
  /** Facilities laid out for sale. */
  supply?: number;
  /** 源石 paid for moving the city as a main action. */
  cityCost?: number;
  /** 金券 paid for a road that is not one's own. */
  toll?: number;
  /** How often everybody gathers in a round; 0 leaves the harvest out. */
  harvests?: number;
  /** The rounds the four dilemmas are chosen in; 0 leaves one out. */
  dilemmas?: [number, number, number, number];
  /** Level 1 and level 2 city patterns in play with the expansion. */
  patterns?: [number, number];
  /** Starting 金券 by player count, in turn order. */
  funds?: Partial<Record<SeatCount, number[]>>;
  /** The round the red zone opens in, by player count. */
  redZone?: Partial<Record<SeatCount, number>>;
  /** Official cards that stay in the box. */
  banned?: string[];
  /** How many of a resource make a point at the end; 0 scores nothing. */
  rates?: Partial<Record<ScoredResource, number>>;
  /** Points for the most influence in a region, by region. */
  regionPoints?: Record<string, number>;
  /** What a tie for the most gives: nobody, everyone tied, or half each. */
  ties?: "none" | "all" | "half";
  /** What decides between equal totals, first to last. */
  tieBreak?: TieBreak[];
};
export type ScoredResource = "rock" | "ore" | "iron" | "prime" | "cash";
export type TieBreak = ScoredResource | "facilities" | "claims" | "influence";
export type GameState = {
  modRules?: import("./mods/overrides.ts").RuleSource[];
  commandSources?: string[];
  entitySources?: {id:string; entities:import("./mods/entities.ts").EntityDef[]}[];
  modEntitySerial?: number;
  modEntities?: import("./mods/entities.ts").EntityInstance[];
  statusSources?: {id:string;statuses:import("./mods/status.ts").StatusDef[]}[];
  economies?: {id:string;economy:import("./mods/economy.ts").Economy}[];
  modReactions?: import("./mods/reactions.ts").ActiveRule[];
  modDelayed?: Step[];
  /** Only enabled workshop cards participating in a shared variable or event. */
  modLinks?: { id: string; listen: string[]; shared: string[] }[];
  /** Absent in games played by the printed rules. */
  rules?: TableRules;
  /** The card pack module whose scenario this table plays; see fan/script.ts. */
  script?: string;
  /** A phase of the scenario's own while it runs, beside the printed one. */
  stage?: { name: string; note?: string; lap: number; passed: string[] };
  regionWarnings?: { region: string; owner: string; role: string }[];
  /** Where cards have put a figure of their own on the map. */
  placeMarks?: { place: string; owner: string; role: string }[];
  /** Official cards left in the box because a fan card takes their place. */
  replacedCards?: string[];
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
  /** Replay only: reconstruct choices before the phone settlement corrections. */
  legacyPhoneEffects?: boolean;
  /** Reproduce pre-ruling research and instruction placements in replay only. */
  legacyPhonePlacement?: boolean;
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
  /**
   * Set only while replaying commands recorded before "v0.34-settle", when a
   * command or a placement could use a removed marker whose place had not been
   * chosen yet. Never saved.
   */
  legacySettle?: boolean;
  /** Replay commands recorded before the 0.32.1 card corrections. */
  legacyCards032?: boolean;
  /**
   * The fan branch had settled part of `legacyCards032` earlier: 拓荒企业家's
   * 1B first, then also 银灰's 制衡战略. Only 艾格尼丝's 5B and 1B were left.
   */
  settled032?: "pioneer" | "silverash";
  /**
   * Set only while replaying a game in which someone stepped back: until
   * v0.34.0 a covered card just turned up could be taken back too. Never saved.
   */
  legacyReveal?: boolean;
  /** Replay commands recorded while the second seat had to place at setup. */
  legacySecondSeat?: boolean;
  players: Player[];
  board: BoardDef;
  sites: Record<string, Site>;
  /** Kinds of special influence cards may put on this map; see fan/pieces.ts. */
  pieceKinds?: string[];
  /** Slots with a special piece: its kind, and whose it is or who placed it. */
  pieces?: Record<string, { kind: string; by: string }>;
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
  /** How a game played against the scenario's goal, not each other, ended. */
  outcome?: { won: boolean; text: string };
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
  workshopOrder?: WorkshopOrder;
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
      /** Special pieces of card packs among those, by name. */
      pieces?: { site: string; label: string }[];
      city: string | null;
      bonuses: { name: string; value: number }[];
    };
  }[];
  /** Everyone tied for the most, when that is above zero. */
  leaders: string[];
  /** Who scores the region now: the sole leader, or a tie-breaker. */
  winner: string | null;
  /** Who shares the points of a tie, where the table's rules give any. */
  shared?: string[];
  /** What the winner, or each one sharing, would score at the end, as things stand. */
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
  | "entitySources"
  | "modEntitySerial"
> & {
  commandIssues?: {module:string;id:string;label:string;reason:string}[];
  /** The action this player may still step back out of. */
  undo?: { label: string } | null;
  companyStocks?: Record<string, Record<number, number>>;
  parallel?: {
    id: string;
    kind: ParallelPhase["kind"];
    title?: string;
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
  /** Pieces to choose from when this seat places influence, if not only one. */
  placing?: { label: string; left: number }[];
  actions: LegalAction[];
  deckCounts: { facility: number; operatives: number };
  /** Influence by region and who would score it, from public pieces. */
  regionStandings?: RegionStanding[];
  /** Legal influence slots, only for the player choosing a facility with
   * one of these public entry effects. No hidden steps are sent. */
  buildTargets?: { remove?: string[]; place?: string[]; offers?: string[] };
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
