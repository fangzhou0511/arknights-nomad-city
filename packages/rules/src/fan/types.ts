import type { Pattern } from "../data.ts";
import type { OripathyRuntime } from "../oripathy-effects.ts";
import type { GameState, Player, Step } from "../types.ts";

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
  /** Facility ids and how many copies of each join the deck. */
  facilities?: Record<string, number>;
  entrepreneurs?: string[];
  /**
   * The card's own steps. A queued step is saved with the game, so renaming
   * one breaks games that are waiting on it.
   */
  steps?: Record<string, (ctx: FanContext) => void>;
};
