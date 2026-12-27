import {
  dilemmaIn,
  dilemmaRounds,
  lastRound,
  OFFICIAL_NUMBERS,
} from "./data.ts";
import type { PlayerView } from "./types.ts";
import { scriptOf } from "./fan/script.ts";

type Clock = Pick<PlayerView, "round" | "rules" | "script"> & {
  players?: readonly { wallet: { score: number } }[];
};

/** Planning only. A score trigger can disappear if points are spent
 * before cleanup, so read it again on each view. Never rewrite TableRules. */
export function planningEnd(view: Clock) {
  const limit = lastRound(view);
  if (!view.script) return limit;
  const end = scriptOf(view)?.publicEnd;
  if (!end) return limit;
  if ("round" in end) return Math.min(limit, Math.max(1, end.round));
  return view.players?.some((p) => p.wallet.score >= end.score)
    ? Math.min(limit, view.round)
    : limit;
}

/**
 * How far the game is, told as one of the eight printed rounds. The turning
 * points of the bots were measured in games of eight rounds, so a scenario
 * with fewer or more is compared by its share of the game: the first round is
 * always 1 and the last one always 8. By the printed rules it is the round.
 */
export function pace(view: Clock) {
  const printed = OFFICIAL_NUMBERS.rounds;
  const last = planningEnd(view);
  if (last === printed) return view.round;
  if (last <= 1) return printed;
  return 1 + ((view.round - 1) * (printed - 1)) / (last - 1);
}

/** A two-seat short game on an ordinary influence board. Team members,
 * private finishes and extra piece types need different reply models. */
export function shortDuel(view: PlayerView) {
  if (
    !view.script ||
    view.players.length !== 2 ||
    view.pieceKinds?.length ||
    view.companyStocks
  )
    return false;
  const script = scriptOf(view);
  return (
    !!script?.publicFinish &&
    !script.teams &&
    !script.actions.length &&
    !script.publicBonuses?.length &&
    planningEnd(view) < OFFICIAL_NUMBERS.rounds &&
    (!script.publicEnd || "round" in script.publicEnd)
  );
}

/** Rounds still to play, this one included. */
export const roundsLeft = (view: Clock) => planningEnd(view) + 1 - view.round;

/** The printed round of the dilemma chosen now; what is known of it goes by that. */
export const dilemmaSlot = (view: Pick<PlayerView, "round" | "rules">) =>
  dilemmaIn(view.rules, view.round) ?? view.round;

/** The dilemmas still to come, by their printed round; a scenario may leave some out. */
export const dilemmasAhead = (view: Clock) =>
  OFFICIAL_NUMBERS.dilemmas.filter((_, i) => {
    const round = dilemmaRounds(view.rules)[i];
    return round > view.round && round <= planningEnd(view);
  });
