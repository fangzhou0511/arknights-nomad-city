import { setImmediate } from "node:timers/promises";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../../packages/rules/src/engine.ts";
import type { GameState, TableRules } from "../../packages/rules/src/types.ts";

export const MODES = {
  基础: {},
  企业: { expansion: true },
  感染者: { oripathy: true },
  企业家: { oripathy: true, expert: true },
};
export type Mode = (typeof MODES)[keyof typeof MODES];
export const seats = (n: number) =>
  ["a", "b", "c", "d", "e", "f"].slice(0, n).map((id) => ({ id, name: id }));
export const acting = (g: GameState) =>
  g.players.map((p) => p.id).find((id) => getLegalActions(g, id).length);

/**
 * Between the games of one long test: whole games keep the worker busy, and
 * vitest gives up on a worker that does not answer for 60 seconds.
 */
export const breathe = () => setImmediate();

/** Bots play a whole game; `each` sees every state on the way. */
export function playOut(
  players: number,
  mode: Mode,
  rules: TableRules | undefined,
  seed = 1,
  each: (g: GameState) => void = () => {},
): GameState {
  let g = createGame(seats(players), { ...mode, seed, rules });
  each(g);
  for (let n = 0; g.phase !== "finished"; n++) {
    const id = acting(g);
    if (!id) throw new Error(`走到第 ${n} 步没人能动`);
    if (n > 6000) throw new Error("一直打不完");
    g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
    each(g);
  }
  return g;
}

/**
 * The same random legal moves in two games that should be the same one.
 * Returns the first step at which anything at all differs, or null.
 */
export function firstDifference(
  players: number,
  mode: Mode,
  rules: TableRules,
  seed: number,
): { steps: number; end: string; at: number | null } {
  let a = createGame(seats(players), { ...mode, seed });
  let b = createGame(seats(players), { ...mode, seed, rules });
  const text = (g: GameState) => {
    const { rules: _, rollback, ...rest } = g;
    return JSON.stringify([rest, rollback?.actor]);
  };
  let r = seed * 7919 + players;
  const random = () => (r = (r * 48271) % 2147483647) / 2147483647;
  for (let n = 0; ; n++) {
    if (text(a) !== text(b)) return { steps: n, end: a.phase, at: n };
    if (a.phase === "finished" || n > 6000)
      return { steps: n, end: a.phase, at: null };
    const id = acting(a)!;
    const all = getLegalActions(a, id);
    if (JSON.stringify(all) !== JSON.stringify(getLegalActions(b, id)))
      return { steps: n, end: a.phase, at: n };
    let { command } = all[Math.floor(random() * all.length)];
    if (["end", "undo"].includes(command.type) && random() < 0.7)
      command = all[Math.floor(random() * all.length)].command;
    a = applyCommand(a, id, command);
    b = applyCommand(b, id, command);
  }
}
