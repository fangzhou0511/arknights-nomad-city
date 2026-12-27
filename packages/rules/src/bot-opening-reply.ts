import { applyCommand, projectView, scoreGame } from "./engine.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { pace, roundsLeft } from "./bot-pace.ts";
import type { BotStyle } from "./bot.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Choose = (view: PlayerView, style: BotStyle) => LegalAction | null;

/** Only on an already redrawn position. Finish the same seat's main
 * credits, quick actions and payments, stopping just before end. This
 * keeps both siblings on the board before any parallel harvest. */
export function openingReply(
  start: GameState,
  rival: string,
  choose: Choose,
  deadline: number,
  skip?: string,
) {
  if (start.players.length !== 2 || pace(start) > 3 || !nativeTable(start))
    return;
  const style: BotStyle = start.oripathy?.expert
    ? { persona: "balanced", insight: true, difficulty: "hard" }
    : { persona: "balanced", insight: true };
  const requested = new Set<string>();
  let s = start;
  try {
    for (let i = 0; i < 20; i++) {
      if (
        performance.now() >= deadline ||
        s.phase !== "actions" ||
        s.parallel ||
        s.players[s.active].id !== rival ||
        s.round !== start.round
      )
        return;
      const actor = s.decision?.playerId ?? rival;
      const view = projectView(s, actor);
      if (!s.decision)
        view.actions = view.actions.filter(
          (a) =>
            a.id !== skip &&
            !requested.has(a.id) &&
            // A matched grant trial must not buy the same exchange again.
            (skip === undefined ||
              a.command.type !== "ability" ||
              !/^guest:\d+$/.test(a.command.action ?? "")),
        );
      if (!view.actions.length || performance.now() >= deadline) return;
      const action = choose(view, style);
      if (!action || performance.now() >= deadline) return;
      if (action.command.type === "end")
        return !s.decision && !s.queue.length ? s : undefined;
      const next = applyCommand(s, actor, action.command);
      if (!s.decision && next.decision?.kind === "fan-permission")
        requested.add(action.id);
      s = next;
    }
  } catch {
    // Never score a partially paid or incomplete skill.
    return;
  }
}

// A point earned now stays banked. A lead still on the board after the
// paired reply is provisional, but retaking it costs an action. Use the
// same weight as retained control in the opening role comparison.
function retained(s: GameState, me: string) {
  const discount = 1 - 1 / Math.sqrt(roundsLeft(s));
  return scoreGame(s).reduce((sum, r) => {
    const regions = Object.values(r.regions).reduce((n, x) => n + x, 0);
    return sum + (r.playerId === me ? 1 : -1) * (r.total - regions * discount);
  }, 0);
}

/** Compare using a grant with retaining it. Both sides get the rest of
 * the current action window and, where available, the next seat's turn.
 * No invented harvest, no free recovery action, no extra cash valuation. */
export function openingExchange(
  accepted: GameState,
  denied: GameState,
  me: string,
  choose: (v: PlayerView) => LegalAction | null,
  skip: string,
) {
  function finish(s: GameState) {
    const id = s.players[s.active].id;
    const done = openingReply(s, id, choose, Infinity, skip);
    if (!done) return;
    const next = applyCommand(done, id, { type: "end" });
    if (next.phase !== "actions" || next.round !== done.round)
      return retained(done, me);
    const reply = openingReply(
      next,
      next.players[next.active].id,
      choose,
      Infinity,
      "",
    );
    if (reply) return retained(reply, me);
  }
  try {
    const no = finish(denied);
    if (no === undefined) return;
    const yes = finish(accepted);
    if (yes !== undefined) return yes - no;
  } catch {
    // An unmatched pair retains the shorter comparison.
  }
}
