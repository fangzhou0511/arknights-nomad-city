import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import {
  canLookAhead,
  determinize,
} from "../packages/rules/src/bot-lookahead.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function actionsPhase(seed: number, config = {}): GameState {
  let game = createGame(
    [
      { id: "p0", name: "人机" },
      { id: "p1", name: "对手一" },
      { id: "p2", name: "对手二" },
    ],
    { expansion: true, ...config, seed },
  );
  for (let n = 0; n < 4000; n++) {
    if (game.round >= 2 && canLookAhead(game)) {
      const view = projectView(game, "p0");
      if (view.actions.length) return game;
    }
    const view = game.players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
  throw new Error("没有到达行动阶段");
}

describe("困难人机的短程前瞻", () => {
  it("重抽对手手牌与牌库，但保留自己的手牌和公开局面", () => {
    const game = actionsPhase(8);
    let x = 7;
    const random = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const unseen = (s: GameState) =>
      [
        ...s.players.filter((p) => p.id !== "p0").flatMap((p) => p.hand),
        ...s.operativeDeck,
      ].sort();
    let changed = false;
    for (let i = 0; i < 5; i++) {
      const world = determinize(game, "p0", random);
      expect(world.players[0].hand).toEqual(game.players[0].hand);
      expect(world.sites).toEqual(game.sites);
      expect(world.players.map((p) => p.hand.length)).toEqual(
        game.players.map((p) => p.hand.length),
      );
      expect(unseen(world)).toEqual(unseen(game));
      if (
        JSON.stringify(world.facilityDeck) !== JSON.stringify(game.facilityDeck)
      )
        changed = true;
    }
    expect(changed).toBe(true);
    expect(projectView(game, "p0")).toEqual(projectView(game, "p0"));
  });

  it("前瞻后的选择仍是当前合法行动，且不改动传入的对局", () => {
    for (const config of [{}, { oripathy: true, expert: true }]) {
      const game = actionsPhase(15, config);
      const before = JSON.stringify(game);
      const view = projectView(game, "p0");
      const plan = planBotTurn(
        view,
        { persona: "balanced", difficulty: "hard" },
        undefined,
        "room",
        game,
      );
      expect(view.actions).toContainEqual(plan.action);
      expect(JSON.stringify(game)).toBe(before);
    }
  });
});
