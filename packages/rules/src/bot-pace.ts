import {
  dilemmaIn,
  dilemmaRounds,
  lastRound,
  OFFICIAL_NUMBERS,
} from "./data.ts";
import type { PlayerView } from "./types.ts";

/**
 * How far the game is, told as one of the eight printed rounds. The turning
 * points of the bots were measured in games of eight rounds, so a scenario
 * with fewer or more is compared by its share of the game: the first round is
 * always 1 and the last one always 8. By the printed rules it is the round.
 */
export function pace(view: Pick<PlayerView, "round" | "rules">) {
  const printed = OFFICIAL_NUMBERS.rounds;
  const last = lastRound(view);
  if (last === printed) return view.round;
  if (last <= 1) return printed;
  return 1 + ((view.round - 1) * (printed - 1)) / (last - 1);
}

/** Rounds still to play, this one included. */
export const roundsLeft = (view: Pick<PlayerView, "round" | "rules">) =>
  lastRound(view) + 1 - view.round;

/** The printed round of the dilemma chosen now; what is known of it goes by that. */
export const dilemmaSlot = (view: Pick<PlayerView, "round" | "rules">) =>
  dilemmaIn(view.rules, view.round) ?? view.round;

/** The dilemmas still to come, by their printed round; a scenario may leave some out. */
export const dilemmasAhead = (view: Pick<PlayerView, "round" | "rules">) =>
  OFFICIAL_NUMBERS.dilemmas.filter((_, i) => {
    const round = dilemmaRounds(view.rules)[i];
    return round > view.round && round <= lastRound(view);
  });
