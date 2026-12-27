import { getLegalActions, projectView, scoreGame } from "./engine.ts";
import { fanExpert } from "./fan/index.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { roundsLeft } from "./bot-pace.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Choose = (view: PlayerView) => LegalAction | null;
type Row = { action: LegalAction; score: number };

// All inputs are already sampled copies. Re-check availability after
// each step, and discard the whole comparison on any hidden/partial result.
function tryMove(s: GameState, a: LegalAction, choose: Choose) {
  const me = s.players[s.active].id;
  const v = projectView(s, me);
  let result: GameState | undefined;
  effectRollout(s, v, a, choose, (_start, end, net) => {
    result = end;
    return net;
  });
  return result;
}

// Test whether another use can reach a scoring threshold next round.
// No future income or opponent moves are assumed. Refresh only the
// sampled actor's per-round use, then require the same legal quick action.
function projectedTotal(s: GameState, a: LegalAction, choose: Choose) {
  const actor = s.players[s.active];
  const total = (state: GameState) =>
    scoreGame(state).find((x) => x.playerId === actor.id)!.total;
  const now = total(s);
  if (roundsLeft(s) <= 1) return { now, future: 0 };
  const p = structuredClone(actor);
  fanExpert(p.oripathy?.entrepreneur)?.endRound?.(p);
  for (const d of p.oripathy?.dilemmas ?? []) d.used = false;
  const next = {
    ...s,
    round: s.round + 1,
    lap: 1,
    players: s.players.map((v) => (v === actor ? p : v)),
  };
  const again = tryMove(next, a, choose);
  return { now, future: again ? Math.max(0, total(again) - total(next)) : 0 };
}

/** Compare the same public move on opposite sides of a scoring change.
 * The horizon is one further use of the same ability, not a full game tree. */
export function scoringOrder(
  before: GameState,
  after: GameState,
  action: LegalAction,
  ranked: Row[],
  choose: Choose,
) {
  const next = ranked.find(
    (r) =>
      r.score >= 0 &&
      r.action !== action &&
      (r.action.command.action === "build" ||
        r.action.command.type === "declare" ||
        r.action.command.type === "role" ||
        r.action.command.type === "special"),
  );
  if (!next) return;
  const moveFirst = tryMove(before, next.action, choose);
  if (!moveFirst) return;
  const late = tryMove(moveFirst, action, choose);
  if (!late) return;
  const early = tryMove(after, next.action, choose);
  if (!early) return;
  const first = projectedTotal(early, action, choose);
  const last = projectedTotal(late, action, choose);
  const future = first.future - last.future;
  const delta = first.now - last.now + future;
  if (delta !== 0)
    return { delta, priority: next.score, future, against: next.action };
}

/** A newly granted conversion right has no present use without an
 * executable converted action. Retain the payment until one appears. */
export function unusedConversion(before: GameState, after: GameState) {
  const p = before.players[before.active],
    q = after.players[after.active];
  const expert = fanExpert(p.oripathy?.entrepreneur);
  if (
    !expert?.convertSpecial ||
    expert.convertSpecial(p, before) ||
    !expert.convertSpecial(q, after)
  )
    return false;
  return !getLegalActions(after, q.id).some(
    (a) =>
      a.command.type === "ability" && a.command.action === "convert-special",
  );
}
