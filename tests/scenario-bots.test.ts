import { describe, expect, it } from "vitest";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import { botGame, pack, trouble } from "./fixtures/scenario-pack.ts";
import { breathe, MODES } from "./fixtures/table-rules.ts";

describe("人机", () => {
  it("先到 40 分就结束的剧本，20 局都能打完", async () => {
    const { race } = SCENARIO_EXAMPLES;
    const id = moduleId(registerPack(pack(race)), race.id);
    const rounds: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const mode = Object.values(MODES)[seed % 4];
      const g = botGame(2 + (seed % 3), [id], mode, seed);
      const best = Math.max(...g.players.map((p) => p.wallet.score));
      expect(g.round === 8 || best >= 40).toBe(true);
      rounds.push(g.round);
      await breathe();
    }
    expect(rounds).toHaveLength(20);
  }, 120000);
  it("什么都有的剧本也能打完", async () => {
    const { fair } = SCENARIO_EXAMPLES;
    const id = moduleId(registerPack(pack(fair)), fair.id);
    for (let seed = 1; seed <= 6; seed++) {
      expect(botGame(2 + (seed % 3), [id], MODES.企业家, seed).phase).toBe(
        "finished",
      );
      await breathe();
    }
    expect(trouble).toEqual([]);
  }, 120000);
});
