/** Scenarios of card packs, set up the way a room would. */
import { expect } from "vitest";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../../packages/rules/src/engine.ts";
import {
  packTrouble,
  type ModuleDef,
  type ScenarioDef,
} from "../../packages/rules/src/mods/compile.ts";
import {
  inspect,
  PACK_FORMAT,
  type CardPack,
} from "../../packages/rules/src/mods/pack.ts";
import {
  moduleId,
  registerPack,
} from "../../packages/rules/src/mods/register.ts";
import type { Command, GameState } from "../../packages/rules/src/types.ts";
import { acting, MODES, seats, type Mode } from "./table-rules.ts";

/** Mistakes the effects made while running; stays empty when all is well. */
export const trouble: string[] = [];
packTrouble.add((where, text) => void trouble.push(`${where}：${text}`));

export const pack = (...cards: ModuleDef[]): CardPack => ({
  format: PACK_FORMAT,
  name: "剧本测试",
  images: {},
  cards,
});
let count = 0;
/** Puts a scenario into the card tables; gives what a room would hold. */
export function install(scenario: ScenarioDef, more: Partial<ModuleDef> = {}) {
  const def: ModuleDef = {
    id: `s${++count}`,
    kind: "scenario",
    name: `剧本 ${count}`,
    scenario,
    ...more,
  };
  const made = pack(def);
  expect(inspect(made)).toEqual([]);
  const hash = registerPack(made);
  return [moduleId(hash, def.id)];
}
export const start = (
  n: number,
  fanCards: string[] | undefined,
  mode: Mode = MODES.企业,
  seed = 3,
) => createGame(seats(n), { ...mode, seed, fanCards });
/** Random legal moves, the same for the same seed. */
export function random(seed: number) {
  let r = seed * 7919 + 1;
  return () => (r = (r * 48271) % 2147483647) / 2147483647;
}
export function move(g: GameState, roll: () => number): [string, Command] {
  const id = acting(g)!;
  const all = getLegalActions(g, id).filter((a) => a.command.type !== "undo");
  let { command } = all[Math.floor(roll() * all.length)];
  if (command.type === "end" && roll() < 0.7)
    command = all[Math.floor(roll() * all.length)].command;
  return [id, command];
}
/** Plays until `stop`, ending turns as soon as they may be. */
export function until(g: GameState, stop: (g: GameState) => boolean) {
  for (let i = 0; i < 5000; i++) {
    if (stop(g)) return g;
    const id = acting(g);
    if (!id) throw new Error("没有人能动");
    const all = getLegalActions(g, id);
    const end = all.find((a) => a.command.type === "end");
    g = applyCommand(g, id, (end ?? all[0]).command);
  }
  throw new Error("等不到");
}
export const logs = (g: GameState) => g.log.map((e) => e.text);
export const botGame = (
  n: number,
  fanCards: string[],
  mode: Mode,
  seed: number,
  each: (g: GameState) => void = () => {},
) => {
  let g = start(n, fanCards, mode, seed);
  for (let i = 0; g.phase !== "finished"; i++) {
    const id = acting(g);
    if (!id || i > 6000) throw new Error(`第 ${i} 步卡住了`);
    g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
    each(g);
  }
  return g;
};
