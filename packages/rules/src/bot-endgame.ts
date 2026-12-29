import { planningEnd } from "./bot-pace.ts";
import { applyCommand, getLegalActions, rankedScores } from "./engine.ts";
import { determinize } from "./bot-lookahead.ts";

import { teamLead, teamSimulationAllowed } from "./bot-teams.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

const MAX_COMMANDS = 64;
type PickResult = { action: LegalAction; result: number[] };

// Compare the actual result, including this table's tiebreaks. Prefer a
// sole win to a shared one, then a better margin at the same placing.
function outcome(state: GameState, me: string) {
  const team = teamLead(state, me, state.finalScores);
  if (team !== undefined)
    return [Number(state.winners.includes(me)), -state.winners.length, team];
  const scores = rankedScores(state);
  const mine = scores.find((p) => p.playerId === me)!;
  const rival = Math.max(
    ...scores.filter((p) => p.playerId !== me).map((p) => p.total),
  );
  return [
    -mine.rank,
    -scores.filter((p) => p.rank === mine.rank).length,
    mine.total - rival,
    mine.total,
  ];
}

function better(a: number[], b: number[]) {
  const i = a.findIndex((v, i) => v !== b[i]);
  return i >= 0 && a[i] > b[i];
}

/** Only take over when every alternative settles the game immediately
 * or after one more choice by this same seat (e.g. harvest → which site).
 * Never compare an actual result with a partly played branch. */
export function closingAction(
  state: GameState,
  view: PlayerView,
): LegalAction | undefined {
  if (
    state.phase !== "cleanup" ||
    state.round !== planningEnd(state) ||
    state.parallel ||
    !teamSimulationAllowed(state) ||
    state.companyDecks ||
    view.actions.length < 2 ||
    view.actions.length > MAX_COMMANDS
  )
    return;
  const me = view.me;
  // Same redaction as the action search, with a fixed sample. Drawing a
  // hidden card or rolling dice would make the result uncertain: defer to
  // the usual policy in those cases. Only scenarios with known
  // public scoring objectives may use this comparison.
  let seed = 1;
  const world = determinize(
    { ...state, log: [] },
    me,
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
  let remaining = MAX_COMMANDS;
  function best(
    s: GameState,
    actions: LegalAction[],
    follow: boolean,
  ): PickResult | undefined {
    if (actions.length > remaining) return;
    let pick: PickResult | undefined;
    for (const action of actions) {
      if (--remaining < 0) return;
      let next: GameState;
      try {
        next = applyCommand(s, me, action.command);
      } catch {
        // An option that cannot resolve on the redrawn copy is unknown,
        // not a loss. Keep the usual policy for the entire decision.
        return;
      }
      if (
        next.randomState !== s.randomState ||
        next.facilityDeck.length !== s.facilityDeck.length ||
        next.operativeDeck.length !== s.operativeDeck.length ||
        next.enterpriseDeck.length !== s.enterpriseDeck.length ||
        Object.keys(s.eventDecks).some(
          (t) => next.eventDecks[t]?.length !== s.eventDecks[t].length,
        )
      )
        return;
      let result: number[] | undefined;
      if (next.phase === "finished") result = outcome(next, me);
      else if (follow && !next.parallel && next.decision?.playerId === me)
        result = best(next, getLegalActions(next, me), false)?.result;
      if (!result) return;
      if (!pick || better(result, pick.result)) pick = { action, result };
    }
    return pick;
  }
  return best(world, view.actions, true)?.action;
}
