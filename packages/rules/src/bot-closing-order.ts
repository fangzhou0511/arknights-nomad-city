import {
  applyCommand,
  getLegalActions,
  projectView,
  scoreGame,
} from "./engine.ts";
import { closingPairs, playClosingPairs } from "./bot-closing-pair.ts";
import { ROLE_BY_ID } from "./data.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Choose = (view: PlayerView) => LegalAction | null;

/** Input is a single redrawn world after a completed main action. Never
 * mix a counter on this board with a cleanup scored on the parent board.
 * Limit branching to the public cleanup choice and its map targets. */
export function orderedDefense(
  start: GameState,
  me: string,
  choose: Choose,
  neutral: Choose,
  deadline: number,
) {
  const expired = () => performance.now() >= deadline;
  const lead = (s: GameState) =>
    scoreGame(s).reduce(
      (n, p) => n + (p.playerId === me ? 1 : -1) * p.total,
      0,
    );
  function finish(
    s: GameState,
    step: number,
    branched: boolean,
    paired: boolean,
  ): number | undefined {
    for (; step < 72 && !expired(); ++step) {
      if (s.phase === "finished" || s.round === start.round + 1) {
        const diff = lead(s);
        if (!diff && s.phase === "finished" && s.winners?.length === 1)
          return s.winners[0] === me ? 0.5 : -0.5;
        return diff;
      }
      if (s.queue.length > 40 || (s.parallel && s.parallel.kind !== "harvest"))
        return;
      const actor = s.decision?.playerId ?? s.players[s.active].id;
      if (!actor) return;
      // End the completed turn at its legal boundary. On subsequent turns
      // consider the printed main actions and role only. Do not loop over
      // extra guest requests or transfer our strategy to the other seat.
      if (s.phase === "actions" && !s.decision && s.mainDone) {
        const end = getLegalActions(s, actor).find(
          (a) => a.command.type === "end",
        );
        if (!end) return;
        s = applyCommand(s, actor, end.command);
        continue;
      }
      const view = projectView(s, actor);
      const kind = view.decision?.kind;
      if (!kind)
        view.actions = view.actions.filter(
          (a) =>
            (a.group === "main" && !a.command.action?.startsWith("guest:")) ||
            a.command.type === "role",
        );
      if (!view.actions.length) return;
      const rival = actor !== me;
      const action =
        view.actions.length === 1
          ? view.actions[0]
          : (rival ? neutral : choose)(view);
      if (!action || expired()) return;
      if (rival && s.phase === "cleanup") {
        // The policy may skip a playable printed chain. Also test payment
        // and continuation; a missing target after payment never scores.
        if (!branched && kind === "fan-cleanup") {
          const chain = view.actions.find((a) => {
            const card = ROLE_BY_ID[a.id];
            return (
              card &&
              /执行策略/.test(a.label) &&
              /放置|移除|替换/.test(card.strategy + card.tactic)
            );
          });
          if (chain) {
            const alternative =
              chain.id === action.id
                ? view.actions.find((a) => a.id === "skip")
                : action;
            const played = finish(
              applyCommand(s, actor, chain.command),
              step + 1,
              true,
              paired,
            );
            if (!alternative) return played;
            const other = finish(
              applyCommand(s, actor, alternative.command),
              step + 1,
              true,
              paired,
            );
            return played === undefined || other === undefined
              ? undefined
              : Math.min(played, other);
          }
        }
        if (!paired && kind === "place" && s.queue[0]?.kind === "remove") {
          let worst: number | undefined;
          const pairs = closingPairs(s, actor, view.actions);
          for (const { state } of playClosingPairs(s, actor, pairs)) {
            if (expired()) return;
            const value = finish(state, step + 2, true, true);
            if (value === undefined) return;
            worst = Math.min(worst ?? value, value);
          }
          if (worst !== undefined) return worst;
        }
      }
      s = applyCommand(s, actor, action.command);
    }
  }
  return finish(start, 0, false, false);
}
