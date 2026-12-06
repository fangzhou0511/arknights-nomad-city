import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import { humanSlip } from "../packages/rules/src/bot-flavor.ts";
import { startMemory } from "../packages/rules/src/bot-personas.ts";
import { explainChoice } from "../packages/rules/src/bot-teach.ts";
import type { BotMemory } from "../packages/rules/src/bot-personas.ts";
import type { GameState, LegalAction } from "../packages/rules/src/types.ts";

describe("新手难度", () => {
  it("随机难度只在简单、普通、困难中抽取", () => {
    const view = projectView(
      createGame(
        [
          { id: "p0", name: "人机" },
          { id: "p1", name: "对手" },
        ],
        { seed: 1 },
      ),
      "p0",
    );
    const levels = new Set(
      Array.from(
        { length: 60 },
        (_, i) =>
          startMemory(
            view,
            { persona: "balanced", difficulty: "random" },
            `s${i}`,
          ).difficulty,
      ),
    );
    expect(levels.has("beginner")).toBe(false);
    expect(levels.size).toBe(3);
  });

  it("整局不抽战略意图，每回合最多讲解一次，讲解只描述自己的选择", () => {
    const players = [
      { id: "p0", name: "新手人机" },
      { id: "p1", name: "对手" },
      { id: "p2", name: "对手" },
    ];
    let game: GameState = createGame(players, { expansion: true, seed: 21 });
    let memory: BotMemory | undefined;
    const lines: { round: number; text: string }[] = [];
    while (game.phase !== "finished") {
      const view = players
        .map((p) => projectView(game, p.id))
        .find((v) => v.actions.length)!;
      if (view.me === "p0") {
        const plan = planBotTurn(
          view,
          { persona: "aggressive", difficulty: "beginner" },
          memory,
          "room",
        );
        memory = plan.memory;
        expect(memory.plan).toBeNull();
        for (const text of plan.remarks)
          if (!/荒野|仓库|城市要|企业的门路|局面/.test(text))
            lines.push({ round: view.round, text });
        game = applyCommand(game, view.me, plan.action!.command);
      } else game = applyCommand(game, view.me, chooseBotCommand(view)!);
    }
    expect(lines.length).toBeGreaterThan(3);
    const perRound = new Map<number, number>();
    for (const l of lines)
      perRound.set(l.round, (perRound.get(l.round) ?? 0) + 1);
    expect(Math.max(...perRound.values())).toBe(1);
    expect(lines.every((l) => !/记下了|这笔账/.test(l.text))).toBe(true);
  });

  it("讲解建设与探索的理由", () => {
    const view = projectView(
      createGame(
        [
          { id: "p0", name: "人机" },
          { id: "p1", name: "对手" },
        ],
        { seed: 2 },
      ),
      "p0",
    );
    const red = view.board.nodes.find((n) => n.tier === "red")!;
    const explore: LegalAction = {
      id: red.id,
      label: red.id,
      group: "choice",
      target: red.id,
      command: { type: "choose", optionId: red.id },
    };
    expect(explainChoice(view, explore, "explore")).toContain("红区");
    const build: LegalAction = {
      id: "administration@0:4",
      label: "城邦行政区",
      group: "choice",
      command: { type: "choose", optionId: "administration@0:4" },
    };
    expect(explainChoice(view, build, "build")).toMatch(/^建设「.+」：\d+ 分/);
  });

  it("新手失误时只在前四个合理选项中挑", () => {
    const ranked = Array.from({ length: 8 }, (_, i) => ({
      action: {
        id: `a${i}`,
        label: `a${i}`,
        group: "main",
        command: { type: "main" as const, action: `a${i}` },
      },
      score: 50 - i,
    }));
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const pick = humanSlip(ranked, "beginner", (salt) =>
        salt === "slip" ? 0 : r,
      )!;
      expect(Number(pick.action.id.slice(1))).toBeLessThan(4);
    }
  });
});
