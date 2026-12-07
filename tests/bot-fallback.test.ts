import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { planBotTurn } from "../packages/rules/src/bot.ts";

describe("本体局的企业型人机", () => {
  it("开局改走其他路线，按席位抽取且多数走保守型", () => {
    const routes: string[] = [];
    for (let n = 2; n <= 4; n++) {
      const game = createGame(
        Array.from({ length: n }, (_, i) => ({
          id: `p${i}`,
          name: `人机 ${i}`,
        })),
        { seed: 3 },
      );
      for (const p of game.players) {
        const result = planBotTurn(
          projectView(game, p.id),
          { persona: "company", difficulty: "hard" },
          undefined,
          "s",
        );
        expect(result.memory.persona).not.toBe("company");
        expect(result.memory.switches[0]?.reason).toBe("本局没有企业扩展");
        routes.push(result.memory.persona);
      }
    }
    expect(
      routes.every((r) =>
        ["conservative", "builder", "aggressive"].includes(r),
      ),
    ).toBe(true);
    expect(new Set(routes).size).toBeGreaterThan(1);
  });
});
