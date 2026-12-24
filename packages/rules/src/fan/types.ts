import type { Pattern } from "../data.ts";
import type { OripathyRuntime } from "../oripathy-effects.ts";
import type {
  CardBack,
  Facility,
  GameState,
  Instruction,
  PlayerView,
  Persistent,
  Player,
  Reward,
  Role,
  Step,
} from "../types.ts";

/** Engine functions a fan card may call. */
export type FanApi = OripathyRuntime & {
  regions: (s: GameState) => import("../types.ts").RegionStanding[];
  destinations: (s: GameState, id: string, from: string) => string[];
  canRetire: (r: string) => boolean;
  canPlayRole: (id: string, role: string, mode: string) => boolean;
  companyLimit: (c: string) => number;
  markerCap: (role: string) => number;
  discardWhenEmpty: (role: string) => boolean;
  companies: readonly string[];
  pattern: (id: string) => Pattern;
  facility: (id: string) => Facility;
  canDeclare: (p: Player, id: string) => boolean;
  canDock: (s: GameState, id: string, node: string) => boolean;

  recallable: (p: Player) => string[];
  enterpriseName: (company: string) => string;
  enterpriseImage: (s: GameState, company: string) => string | undefined;
  ownedSlotText: (s: GameState, slot: string) => string;
  slotText: (slot: string) => string;
  canMoveInfluence: (state: GameState, id: string) => boolean;
  roleCard: (id: string) => Pick<Role, "name" | "image"> | undefined;
  startingRole: (id: string) => boolean;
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
  | { kind: "placed" | "built" | "triggered" | "removed" | "quick-used" }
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
};

export type FanFacility = {
  /** The printed card; `copies` is how many join the deck. */
  card: Omit<Facility, "index" | "effect">;
  /** The entry effect, as engine steps in order. */
  entry?: (ctx: FanContext & { cell: string }) => Step[];
  /** What the entry effect does, for the card details and the journal. */
  text?: string;
  /** A rule that is not an entry effect, shown with the card details. */
  note?: string;
  /**
   * Changes what building costs, for either way of paying. `city` is every
   * facility the player has built, the core tower and buried ones included.
   */
  cost?: (cost: Reward, city: Facility[]) => Reward;
};

export type FanRole = {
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
  };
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
};
export type FanModule = {
  company?: FanCompany;
  /** Id in the catalogue, packages/shared/fan-cards.ts. */
  id: string;
  patterns?: FanPattern[];
  /** Rhodes Island operatives. */
  roles?: FanRole[];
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
    convertSpecial?: (
      p: Player,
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
    tracksHarvest?: (p: Player) => boolean;
    blocksTactic?: (p: Player, role: string) => boolean;
    storedMarkers?: (p: Player, owner: string) => number;
    storedFacilities?: (p: Player) => string[];
    buildingSlot?: (
      p: Player,
    ) => ((id: string, color: Facility["color"]) => void) | undefined;
    keepOnce?: (p: Player) => boolean;
    blocksCity?: (s: GameState, p: Player, node: string) => boolean;
    scoreOther?: (owner: Player, actor: Player) => Record<string, number>;
    score?: (p: Player, s: GameState, api: FanApi) => Record<string, number>;
    scoreOverride?: (
      p: Player,
      round: number,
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
