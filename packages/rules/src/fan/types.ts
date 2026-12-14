import type { Pattern } from "../data.ts";
import type { OripathyRuntime } from "../oripathy-effects.ts";
import type { Facility, GameState, Player, Reward, Step } from "../types.ts";

/** Engine functions a fan card may call. */
export type FanApi = OripathyRuntime;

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

export type FanPattern = {
  card: Pattern;
  /** The special action, as engine steps in order. */
  special: (ctx: FanContext & { markers: number }) => Step[];
  /** What the special action does this time, for buttons and the journal. */
  specialText: (markers: number) => string;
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

/**
 * One selectable fan card. Data and effects live together in one file under
 * fan/cards; the engine only knows the hooks in fan/index.ts.
 * Rules ids start with "fan-", which keeps them off tables without the card.
 */
export type FanModule = {
  /** Id in the catalogue, packages/shared/fan-cards.ts. */
  id: string;
  patterns?: FanPattern[];
  /** Rhodes Island operatives. */
  roles?: string[];
  facilities?: FanFacility[];
  entrepreneurs?: string[];
  /**
   * The card's own steps. A queued step is saved with the game, so renaming
   * one breaks games that are waiting on it.
   */
  steps?: Record<string, (ctx: FanContext) => void>;
};
