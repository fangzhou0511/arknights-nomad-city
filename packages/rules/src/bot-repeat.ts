import { effectRollout } from "./bot-effect-rollout.ts";
import { evaluate } from "./bot-lookahead.ts";
import { roundsLeft } from "./bot-pace.ts";
import { projectView } from "./engine.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Ranked = { action: LegalAction; score: number; index: number };
type Choose = (follow: PlayerView) => LegalAction | null;

// Compare alternative payments which return to the same public menu.
// Group by dispatch steps, not the translated label or the card name.
// One-off duties sharing the prompt keep their own order and remain legal.
export function compareRepeats(
  s: GameState,
  v: PlayerView,
  rows: Ranked[],
  choose: Choose,
  unit: number,
) {
  const d = s.decision;
  if (!d || s.phase !== "cleanup") return false;
  const family = (o: (typeof d.options)[number]) => {
    const end = o.steps.at(-1);
    if (
      o.steps.length < 2 ||
      !end?.kind.startsWith("fan:") ||
      end.actor !== v.me
    )
      return;
    return JSON.stringify([o.steps[0].kind, end.kind, end.data]);
  };
  const keys = d.options.map(family);
  const group = keys.find((key, i) => key && keys.indexOf(key) !== i);
  if (!group) return false;
  const options = d.options.filter((o) => family(o) === group);
  if (options.length > 4) return false;
  const stop = d.options.find((o) => !o.steps.length);
  const applicable = (state: GameState, a: LegalAction) =>
    state.decision?.options.some(
      (o) => o.id === a.command.optionId && family(o) === group,
    );
  const initial = rows.filter((r) => applicable(s, r.action));
  if (initial.length !== options.length) return false;

  // Score the final position, not the sum of intermediate scores. Re-open
  // the menu only after every payment, placement and reaction has resolved.
  // With at most four sibling choices this costs at most 4 + 4*4 trials.
  let repeated = false;
  function probe(
    state: GameState,
    view: PlayerView,
    action: LegalAction,
    further: boolean,
  ): number | undefined {
    return effectRollout(
      state,
      view,
      action,
      choose,
      (before, after) => {
        let delta = evaluate(after, v.me) - evaluate(before, v.me);
        if (!further || after.decision?.kind !== d?.kind || after.queue.length)
          return delta;
        repeated = true;
        const next = projectView(after, v.me);
        const legal = next.actions.filter((a) => applicable(after, a));
        if (legal.length > 4) return;
        let best = 0;
        for (const a of legal) {
          const gain = probe(after, next, a, false);
          if (gain === undefined) return;
          best = Math.max(best, gain);
        }
        return delta + best;
      },
      true,
    );
  }
  const start = { ...s, queue: [] };
  const gains = new Map<Ranked, number>();
  for (const r of initial) {
    const gain = probe(start, v, r.action, true);
    if (gain === undefined) return false;
    gains.set(r, gain);
  }
  if (!repeated) return false;
  const closing = roundsLeft(v) <= 1;
  if (!closing && Math.max(...gains.values()) <= 0) return false;
  const top = rows[0].score;
  for (const row of rows) {
    const diff = row.score - top;
    const gain = gains.get(row) ?? 0;
    const tie =
      closing && stop && row.action.command.optionId === stop.id
        ? 1
        : diff / (1 + Math.abs(diff));
    row.score = top + gain * unit + tie;
  }
  rows.sort((a, b) => b.score - a.score || a.index - b.index);
  return true;
}
