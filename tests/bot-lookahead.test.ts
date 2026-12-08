import { describe, expect, it, vi } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  chooseBotCommand,
  planBotTurn,
  rankBotActions,
  chooseBotAction,
} from "../packages/rules/src/bot.ts";
import {
  canLookAhead,
  determinize,
  lookahead,
} from "../packages/rules/src/bot-lookahead.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { ROLE_BY_ID } from "../packages/rules/src/data.ts";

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
  it("相同公开局面的暗牌排列不影响抽样，不把基础角色放入罗德岛牌库", () => {
    const game = actionsPhase(15, { oripathy: true, expert: true });
    const opponent = game.players[1];
    opponent.hand = ["texas", "elysium", "closure", "o-flow-a"];
    opponent.selected = "kaltsit";
    opponent.revealed = false;
    opponent.coveredFlows = ["o-flow-b"];
    opponent.privateRemoved = ["liskarm"];
    opponent.removed = ["liskarm"];
    game.operativeDeck = ["silverash", "mudrock"];
    const other = structuredClone(game);
    other.players[1].hand = ["liskarm", "elysium", "silverash", "o-flow-b"];
    other.players[1].selected = "closure";
    other.players[1].coveredFlows = ["o-flow-a"];
    other.players[1].privateRemoved = ["texas"];
    other.players[1].removed = ["texas"];
    other.operativeDeck = ["mudrock", "kaltsit"];
    other.facilityDeck.reverse();
    other.enterpriseDeck.reverse();
    for (const deck of Object.values(other.eventDecks)) deck.reverse();
    const visible = projectView(game, "p0");
    expect(projectView(other, "p0")).toEqual(visible);
    const samples: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const sample = (s: GameState) => {
        let x = seed;
        return determinize(
          s,
          "p0",
          () => (x = (x * 16807) % 2147483647) / 2147483647,
        );
      };
      const world = sample(game);
      expect(world.players).toEqual(sample(other).players);
      expect(world.operativeDeck).toEqual(sample(other).operativeDeck);
      expect(world.facilityDeck).toEqual(sample(other).facilityDeck);
      expect(world.eventDecks).toEqual(sample(other).eventDecks);
      expect(projectView(world, "p0")).toEqual(visible);
      expect(world.operativeDeck.every((id) => ROLE_BY_ID[id]?.operative)).toBe(
        true,
      );
      expect(world.players[0]).toEqual(game.players[0]);
      expect(new Set(world.players[1].hand).size).toBe(
        world.players[1].hand.length,
      );
      samples.push(world.players[1].coveredFlows![0]);
    }
    expect(new Set(samples).size).toBeGreaterThan(1);
  });
  it("预算耗尽就返回原评分首选，不强制运行首轮或比较半轮样本", () => {
    const game = actionsPhase(15);
    const view = projectView(game, "p0");
    const style = { persona: "balanced" as const, insight: true };
    const ranked = rankBotActions(view, style);
    expect(ranked.length).toBeGreaterThan(1);
    const choose = vi.fn(chooseBotAction);
    const options = { width: 4, samples: 100, maxSteps: 100, budgetMs: 0 };
    expect(lookahead(game, view, ranked, style, choose, 1, options)).toEqual(
      ranked[0].action,
    );
    expect(choose).not.toHaveBeenCalled();
    let time = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (time += 10));
    try {
      expect(
        lookahead(game, view, ranked, style, choose, 1, {
          ...options,
          budgetMs: 55,
        }),
      ).toEqual(ranked[0].action);
      expect(choose.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      clock.mockRestore();
    }
  });
  it("重抽对手手牌与牌库，但保留自己的手牌和公开局面", () => {
    const game = actionsPhase(8);
    let x = 7;
    const random = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const unseen = (s: GameState) =>
      [
        ...s.players
          .filter((p) => p.id !== "p0")
          .flatMap((p) => [
            ...p.hand,
            ...p.privateRemoved,
            ...(p.coveredFlows ?? []),
            ...(p.selected && !p.revealed ? [p.selected] : []),
          ]),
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
