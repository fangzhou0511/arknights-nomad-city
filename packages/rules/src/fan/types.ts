import type { Pattern } from "../data.ts";
import type { PaySwap } from "./swaps.ts";
import type { OripathyRuntime } from "../oripathy-effects.ts";
import type {
  CardBack,
  Facility,
  GameState,
  Instruction,
  PlayerView,
  Persistent,
  Player,
  Resource,
  Reward,
  Role,
  Step,
  MapDef,
  TableRules,
} from "../types.ts";

/** Engine functions a fan card may call. */
export type FanApi = OripathyRuntime & {
  /** The last round of this game, which a scenario may have changed. */
  lastRound: (s: GameState) => number;
  regions: (s: GameState) => import("../types.ts").RegionStanding[];
  destinations: (s: GameState, id: string, from: string) => string[];
  /** `piece` asks where one kind of special influence may go. */
  emptySlots: (
    s: GameState,
    id: string,
    targets?: string[],
    mode?: { normal?: boolean; moving?: boolean; piece?: string },
  ) => string[];
  canRetire: (r: string) => boolean;
  canPlayRole: (id: string, role: string, mode: string) => boolean;
  companyLimit: (c: string) => number;
  markerCap: (role: string) => number;
  discardWhenEmpty: (role: string) => boolean;
  companies: readonly string[];
  pattern: (id: string) => Pattern;
  facility: (id: string) => Facility;
  canDeclare: (p: Player, id: string) => boolean;
  /** Whether a pattern has a special action this player could pay for. */
  specialReady: (p: Player, id: string) => boolean;
  canDock: (s: GameState, id: string, node: string) => boolean;
  /** Whether there is a place this player can pay the way to and explore. */
  canExplore: (s: GameState, id: string) => boolean;
  /** Whether the city could make a free move now. */
  canMoveCity: (s: GameState, id: string) => boolean;

  recallable: (p: Player) => string[];
  enterpriseName: (company: string) => string;
  enterpriseImage: (s: GameState, company: string) => string | undefined;
  ownedSlotText: (s: GameState, slot: string) => string;
  slotText: (slot: string) => string;
  canMoveInfluence: (state: GameState, id: string) => boolean;
  roleCard: (id: string) => Pick<Role, "name" | "image"> | undefined;
  startingRole: (id: string) => boolean;
  /** Whether a card keeps this player from using the role's tactic. */
  tacticBanned: (p: Player, role: string) => boolean;
  /** What an official company's unlocked level does. */
  officialCompany: (
    s: GameState,
    id: string,
    company: string,
    level: number,
  ) => Step[];
  /** What an official company gives a player who reaches a level. */
  officialReward: FanApi["officialCompany"];
};

export type FanContext = {
  state: GameState;
  /** The player carrying out the effect. */
  id: string;
  player: Player;
  /** What the step was queued with. */
  data: Record<string, any>;
  api: FanApi;
  /** Queues one of this card's own `steps`, for effects that ask something. */
  step: (name: string, data?: Record<string, unknown>) => Step;
};

export type FanEvent =
  | { kind: "other-built"; actor: string; cell: string; cardId: string }
  | { kind: "built"; cell: string; cardId: string }
  | { kind: "placed" | "triggered" | "removed" | "quick-used" }
  /** One's own influence left the map; `marker`: a player marker came back. */
  | {
      kind: "lost";
      slot: string;
      actor: string | null;
      marker: boolean;
      /** Who did it with what and where, to put before a question. */
      how: string;
    }
  /** The role for this round is covered; more may be covered beside it. */
  | { kind: "covered"; role: string }
  | { kind: "upgraded"; count: number }
  | { kind: "role-used"; role: string };

export type FanPattern = {
  card: Pattern;
  /**
   * Paid first when the special action starts. A player who cannot pay it is
   * not offered the action.
   */
  cost?: Reward;
  /**
   * The special action, as engine steps in order. Left out when the card has
   * none and only works once declared.
   */
  special?: (ctx: FanContext & { markers: number }) => Step[];
  /** What the special action does this time, for buttons and the journal. */
  specialText?: (markers: number) => string;
  /**
   * After every city move of a player who declared the card, re-docking
   * excepted. `markers` counts that player's own markers on it.
   */
  afterCityMove?: (ctx: FanContext & { markers: number }) => Step[];
  /** Shown beside each declarer when more markers make the action stronger. */
  declaredText?: (markers: number) => string;
  /** Right after the pattern is declared. */
  declared?: (ctx: FanContext) => Step[];
  /** A level Ⅱ card whose special action goes together with a role. */
  keepsRoles?: boolean;
};

/** Public, unconditional entry steps. No game state or plugin code is read
 * when considering an offer. Opaque entries remain ordinary callbacks. */
export type FacilityEffect =
  | { kind: "gain"; reward: Reward }
  | {
      kind: "remove";
      count: number;
      who?: "any" | "self" | "opponent";
      source?: string;
    }
  | { kind: "place" | "upgrade"; count: number };

export type FanFacility = {
  /** The printed card; `copies` is how many join the deck. */
  card: Omit<Facility, "index" | "effect">;
  /** The entry effect, as engine steps in order. */
  entry?: ((ctx: FanContext & { cell: string }) => Step[]) & {
    effects?: readonly FacilityEffect[];
  };
  /** What the entry effect does, for the card details and the journal. */
  text?: string;
  /** A rule that is not an entry effect, shown with the card details. */
  note?: string;
  /**
   * Changes what building costs, for either way of paying. `city` is every
   * facility the player has built, the core tower and buried ones included.
   */
  cost?: (cost: Reward, city: Facility[]) => Reward;
  /** After the facility was used to declare a pattern. */
  used?: (ctx: FanContext & { cell: string }) => Step[];
};

export type FanRole = {
  /**
   * Starts in the box and only comes from an effect. It is covered beside the
   * role of the round, and goes back to the hand when it was not used.
   */
  extra?: boolean;
  details?: string[];
  canStrategy?: (ctx: FanContext) => boolean;
  canTactic?: (ctx: FanContext) => boolean;
  /** The printed card; rules ids start with "fan-". */
  card: Omit<Role, "operative" | "expansion" | "oripathy">;
  /** Strategy and tactic titles, for the public skill banner. */
  skills: [string, string];
  /** The first capture in a public journal entry is the die value. */
  dice?: { pattern: RegExp; side: "strategy" | "tactic" };
  strategy: (ctx: FanContext) => Step[];
  tactic: (ctx: FanContext) => Step[];
  /** Present when the tactic stays in play. */
  lasting?: {
    cap?: number;
    discardAtZero?: boolean;
    status: (effect: Persistent) => string;
    cleanup?: (ctx: FanContext) => Step;
    cleanupText?: string;
    react?: (ctx: FanContext, event: FanEvent) => Step[];
    cityMove?: { oreDiscount: number; placeRoad: boolean };
    /** Markers on it that may pay basic resources, at most so many at once. */
    paysBasics?: number;
    /** The next role is used on both sides, and this one leaves then. */
    dual?: boolean;
  };
};

/** A kind of special influence; see pieces.ts. */
export type FanPiece = {
  label: string;
  note?: string;
  /** `#rrggbb`, the body of the piece on the map. */
  color: string;
  /** One letter on top of it. */
  sign: string;
  /** The most a player has on the map at once. */
  cap: number;
  /** Uses up a player marker instead of coming from a supply of its own. */
  marker?: boolean;
  /** Fills its slot for nobody. */
  neutral?: boolean;
  /** How many influence it counts for in its region. */
  weight: number;
  /** May be used whenever its owner places influence. */
  offered?: (s: GameState, p: Player) => boolean;
  /** Has to be used then. */
  only?: (s: GameState, p: Player) => boolean;
  /** Its owner harvests there without tolls. */
  free?: (s: GameState, p: Player) => boolean;
  /** Effects of others cannot remove, replace or move it. */
  safe?: (s: GameState, p: Player) => boolean;
  /** Nobody can move it. */
  fixed?: (s: GameState, p: Player) => boolean;
  /** More influence in every region with at least one. */
  regionBonus?: (s: GameState, p: Player) => number;
  /** What every region with at least one is worth more, for whoever wins it. */
  regionPoints?: (s: GameState, p: Player) => number;
  on?: (
    ctx: FanContext,
    event: "placed" | "moved" | "removed",
    data: { slot: string; place: string; from?: string; actor: string | null },
  ) => Step[];
};

export type PatternNote = {
  label: string;
  source: string;
  lines: readonly string[];
};

type VisiblePlayer = PlayerView["players"][number];
type ExpertPresentation = {
  /** 本人手牌扇面中，附属角色的来源标签。 */
  handLabel?: string;
  counter?: { label: string; note: string };
  tableMarkers?: (
    player: VisiblePlayer,
  ) => { label: string; value: string; note: string; image?: string }[];
  markers?: (
    player: VisiblePlayer,
  ) => { label: string; value: string; note: string }[];
  patternNote?: (
    player: VisiblePlayer,
    patternId: string,
  ) => PatternNote | undefined;
  buildSite?: { name: string; label: string; hint: string };
  dossier?: {
    title: string;
    slot: (
      player: VisiblePlayer,
      round: number,
      currentRound: number,
    ) =>
      | {
          stock: Instruction;
          active: boolean;
          status: string;
          note?: string;
          disabledTactics?: string[];
        }
      | undefined;
  };
};

/**
 * One selectable fan card. Data and effects live together in one file under
 * fan/cards; the engine only knows the hooks in fan/index.ts.
 * Rules ids start with "fan-", which keeps them off tables without the card.
 */
export type FanCompany = {
  id: string;
  name: string;
  image: string;
  text: string;
  limit: (round: number) => number;
  decks: Record<number, { label: string; roles: FanRole[] }>;
  effects: Record<number, (ctx: FanContext) => Step[]>;
  /** What reaching a level gives once, for levels without a deck. */
  rewards?: Record<number, (ctx: FanContext) => Step[]>;
};
/** Moments of a round at which a scenario may do something. */
export type TableMoment =
  "round" | "covered" | "turn" | "reap" | "harvest" | "cleanup" | "end";
export type TableEvent = {
  id: string;
  name: string;
  tier: "green" | "yellow" | "red";
  resource: Resource;
  amount: number;
  copies: number;
  /** Only comes in with four players, or where cards would run short. */
  fourOnly?: boolean;
  image?: string;
  /** The scenario's own resources gathered here with the printed one. */
  goods?: Record<string, number>;
  options: {
    label: string;
    cost?: Reward;
    gain?: Reward;
    /** Whether the player may pick it, besides being able to pay. */
    open: (ctx: FanContext, node: string) => boolean;
    then: (ctx: FanContext, node: string) => Step[];
  }[];
};
export type TableAward = {
  id: string;
  name: string;
  detail: string;
  image?: string;
  /** Stays with its owner after being taken. */
  kept: boolean;
  take: (ctx: FanContext) => Step[];
  cleanup?: (ctx: FanContext) => Step[];
  use?: {
    label: string;
    open: (ctx: FanContext) => boolean;
    run: (ctx: FanContext) => Step[];
  };
  points?: (ctx: FanContext) => number;
};
/** A resource of the scenario's own, kept beside the six printed ones. */
export type TableGood = {
  icon?: string;
  id: string;
  name: string;
  color: string;
  image?: string;
  /** What everybody begins with. */
  start: number;
  /** The most one can hold. */
  max: number;
  /** How many make a point at the end; 0 scores nothing. */
  rate: number;
};
/** Seats take turns joining the teams, so partners never sit side by side. */
export type TableTeams = {
  /** One team is everybody together, against the goal. */
  count: number;
  names: string[];
  /** Adds the members up, or takes the one who has least. */
  score: "sum" | "lowest";
  /** A simple public total target that a bot can read without running a formula. */
  goal?: {
    text: string;
    won: (ctx: FanContext) => boolean;
    minimumTotal?: number;
    combinedTotal?: number;
  };
  /** No scripted scoring, end test or opaque cooperation goal. */
  publicFinish?: boolean;
  /** No toll on a partner's road. */
  roads: boolean;
  /** Effects cannot remove or replace a partner's influence. */
  safe: boolean;
  /** Partners' influence counts together in every region. */
  regions: boolean;
};
export type PublicBonus = {
  points: number;
  needs: Partial<Record<Resource | "basicTotal", number>>;
  /** Alternative ways to earn this same bonus, never cumulative. */
  alternatives?: PublicBonus["needs"][];
};
/**
 * What a scenario brings to the whole table. Its `ctx` speaks of the player
 * an effect is about; its own steps are the module's, like any card's.
 */
export type FanScenario = {
  rules?: TableRules;
  /** Steps for one moment, for every player concerned, in turn order. */
  at: (ctx: FanContext, moment: TableMoment) => Step[];
  /** How often the player gathers this round; the table's rule if unsaid. */
  harvests?: (ctx: FanContext) => number | undefined;
  /** Why the game ends after this round, if it does. */
  ends?: (ctx: FanContext) => string | undefined;
  /** Exact public subset of the end predicate. The engine still calls ends. */
  publicEnd?: { round: number } | { score: number };
  /** All awards below are independently additive wallet thresholds. */
  publicBonuses?: PublicBonus[];
  /** All finish conditions and scoring formulas have public inputs. */
  publicFinish?: boolean;
  actions: {
    id: string;
    timing: "main" | "quick" | "free";
    per: "turn" | "round" | "game";
    limit: number;
    /** Unconditional menu with a free score fallback and public, fixed grants. */
    grants?: { mate: boolean; cash: number; gain: Reward }[];
    label: (ctx: FanContext) => string;
    open: (ctx: FanContext) => boolean;
    run: (ctx: FanContext) => Step[];
  }[];
  scores: (ctx: FanContext) => Record<string, number>;
  /** `only`: the official ones stay in the box. */
  events?: { only: boolean; cards: TableEvent[] };
  awards?: { only: boolean; cards: TableAward[] };
  /** Boards of its own; the printed ones stay in the box then. */
  maps?: MapDef[];
  teams?: TableTeams;
  goods?: TableGood[];
  /** The scenario in words, for everybody at the table to read. */
  notes: { title: string; name: string; text: string }[];
};
export type FanModule = {
  /** Explicitly subscribed, pack-local event handlers. */
  signals?: import("../mods/signals.ts").SignalDef[];
  triggers?: import("../mods/signals.ts").TriggerDef[];
  listen?: string[];
  statuses?: import("../mods/status.ts").StatusDef[];
  reactions?: import("../mods/reactions.ts").Reaction[];
  overrides?: import("../mods/overrides.ts").OverrideDef[];
  commands?: import("../mods/commands.ts").CommandDef[];
  entities?: import("../mods/entities.ts").EntityDef[];
  decks?: import("../mods/decks.ts").DeckDef[];
  panel?: import("../mods/panel.ts").PanelDef;
  economy?: import("../mods/economy.ts").Economy;
  /** Set for a scenario: rules of the table instead of a card. */
  scenario?: FanScenario;
  /** Official cards that stay in the box while this one is in the game. */
  replaces?: string[];
  /** Skills with a player marker of their own on the card. */
  stamps?: {
    label: string;
    /** The note that is there while the marker lies on the card. */
    key: string;
    /** The note that is there once it was used. */
    used: string;
  }[];
  /** Skills that wait until something has happened a number of times. */
  counts?: { label: string; key: string; every: number }[];
  /** Notes this module keeps on players, by name. */
  zones?: Record<
    string,
    {
      variable?: import("../mods/variables.ts").Variable;
      start?: unknown;
      label?: string;
      note?: string;
      see?: "all" | "self";
      /** Cleared when a round ends. */
      round?: boolean;
    }
  >;
  company?: FanCompany;
  /** Special influence this card brings, by name. */
  pieces?: Record<string, FanPiece>;
  /** Id in the catalogue, packages/shared/fan-cards.ts. */
  id: string;
  patterns?: FanPattern[];
  /** Rhodes Island operatives. */
  roles?: FanRole[];
  /** Roles that start in the box and only come from an effect. */
  extras?: FanRole[];
  facilities?: FanFacility[];
  entrepreneurs?: string[];
  expert?: {
    id: string;
    name: string;
    face: string;
    presentation?: ExpertPresentation;
    portraits?: Partial<Record<"avatar" | "bust", string>>;
    dilemmas: string[];
    describe: (round: number, side: string) => string;
    marked: (round: number, side: string) => boolean;
    actions: (
      p: Player,
      add: (action: string, label: string, timing?: "free" | true) => void,
      state: GameState,
      available: number,
      canPay: FanApi["canPay"],
      canDock: FanApi["canDock"],
      initial: FanApi["startingRole"],
    ) => void;
    /** Public pieces of this module carried by other seats too. Never expose hidden roles. */
    tableState?: (
      p: Player,
    ) => Partial<Pick<VisiblePlayer, "partnership" | "revelation">>;
    guestAction?: (
      s: GameState,
      owner: Player,
      actor: Player,
      initial: FanApi["startingRole"],
    ) => string | undefined;
    /** Actions of this entrepreneur that `actor` may take, by their id. */
    guestActions?: (
      s: GameState,
      owner: Player,
      actor: Player,
    ) => { id: string; label: string; timing: "main" | "quick" | "free" }[];
    convertSpecial?: (
      p: Player,
      s?: GameState,
    ) =>
      | { label: string; required: number; forced?: boolean; badge?: string }
      | undefined;
    sharedLevel?: (
      s: GameState,
      owner: Player,
      actor: Player,
      company: string,
    ) => number;
    onMainAction?: (
      ctx: FanContext,
      event: { actor: string; action: string; steps: readonly Step[] },
    ) => Step[];
    endRound?: (p: Player) => void;
    visibleState?: (
      p: Player,
      viewer: string,
    ) => Partial<
      Pick<
        VisiblePlayer,
        | "instructions"
        | "disabledTactics"
        | "freezeRound"
        | "harvestTrack"
        | "prediction"
        | "exclusiveCompany"
      >
    >;
    tracksHarvest?: (p: Player, s?: GameState) => boolean;
    blocksTactic?: (p: Player, role: string, s?: GameState) => boolean;
    storedMarkers?: (p: Player, owner: string) => number;
    /** Markers on the card from the start. */
    startMarkers?: number;
    /** One's own influence taken off the map may be kept on the card. */
    keepsRemoved?: boolean;
    storedFacilities?: (p: Player) => string[];
    buildingSlot?: (
      p: Player,
      s?: GameState,
    ) => ((id: string, color: Facility["color"]) => void) | undefined;
    keepOnce?: (p: Player, s?: GameState) => boolean;
    /** Private facilities this entrepreneur starts with. */
    plans?: (p: Player) => string[];
    /** Building over a facility of one's own city. */
    stack?: {
      /** Whether `above` may be built on `below` now, the payment included. */
      allowed: (
        s: GameState,
        p: Player,
        above: Facility,
        below: Facility,
      ) => boolean;
      /** Said beside the price, what it takes besides. */
      note?: string;
      /** What comes between paying and the construction itself. */
      steps: (ctx: FanContext, construct: Step) => Step[];
    };
    /** Others may pay 1 金券 in place of one basic resource when building. */
    subsidy?: (p: Player, s: GameState) => boolean;
    /** Other ways to pay for a facility that `buyer` has now. */
    swaps?: (
      owner: Player,
      s: GameState,
      buyer: string,
      /** Left out where only their being there matters. */
      facility?: string,
    ) => PaySwap[];
    blocksCity?: (s: GameState, p: Player, node: string) => boolean;
    /** How much more influence the own city counts for in its region. */
    cityInfluence?: (p: Player, s: GameState) => number;
    /** Controls a region shared for the most influence, for 2 points less. */
    winsTies?: (p: Player, s: GameState) => boolean;
    scoreOther?: (
      owner: Player,
      actor: Player,
      s?: GameState,
    ) => Record<string, number>;
    score?: (p: Player, s: GameState, api: FanApi) => Record<string, number>;
    scoreOverride?: (
      p: Player,
      round: number,
      s?: GameState,
    ) => ((delta: number, stock: number) => string) | undefined;
    attached?: FanRole[];
    /** 附属牌单独循环，回合开始时不阻止普通角色回收。 */
    separateAttachedRecall?: boolean;
    back?: {
      id: Exclude<CardBack, "role" | "rhodes" | "flow">;
      label: string;
      short: (name: string) => string;
    };
    reconcile?: (s: GameState, p: Player, log: FanApi["log"]) => void;
  };
  /**
   * The card's own steps. A queued step is saved with the game, so renaming
   * one breaks games that are waiting on it.
   */
  steps?: Record<string, (ctx: FanContext) => void>;
};
