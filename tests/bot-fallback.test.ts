import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { planBotTurn } from "../packages/rules/src/bot.ts";

describe("本体局的企业型人机", () => {
  it("按种子抽取其他风格，不同席位会走不同路线", () => {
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
        expect(result.memory.switches).toHaveLength(0);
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
