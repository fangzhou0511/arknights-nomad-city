import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  buryValue,
  facilityAppeal,
  patternProgress,
} from "../packages/rules/src/bot-patterns.ts";
import type { GameState } from "../packages/rules/src/types.ts";

/** A three-player base game with exactly the given patterns in play. */
function game(patterns: string[]): GameState {
  const state = createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    { seed: 5 },
  );
  state.patterns = patterns;
  return state;
}

describe("人机按场上城市样式建设", () => {
  it("补上最后一格得样式分，没摆出的样式不算", () => {
    const state = game(["mobilize"]);
    state.players[0].built["0"] = { cardId: "quarry-yellow", used: false };
    state.players[0].built["1"] = { cardId: "excavator", used: false };
    const view = projectView(state, "p0");
    // Red at cell 2 finishes yellow-yellow-red along the top row.
    expect(patternProgress(view, "quarry-red", 2)).toBe(3);
    // A blue facility fits nowhere in the pattern.
    expect(patternProgress(view, "logistics", 2)).toBe(0);
    // military is not in play, so its yellow-red shape earns nothing.
    expect(patternProgress(projectView(game([]), "p0"), "quarry-red", 2)).toBe(
      0,
    );
  });

  it("可以旋转摆放，已使用的设施不再计入", () => {
    const state = game(["military"]);
    state.players[0].built["0"] = { cardId: "logistics", used: false };
    // Red straight below blue: the pattern turned a quarter.
    expect(patternProgress(projectView(state, "p0"), "quarry-red", 3)).toBe(2);
    state.players[0].built["0"].used = true;
    expect(
      patternProgress(projectView(state, "p0"), "quarry-red", 3),
    ).toBeLessThan(2);
  });

  it("宣告过的样式可以用新的设施再宣告", () => {
    const state = game(["military"]);
    state.players[0].built["0"] = { cardId: "logistics", used: false };
    state.players[0].claims = [
      { patternId: "military", cooldown: 0, uses: -1 },
    ];
    expect(patternProgress(projectView(state, "p0"), "quarry-red", 1)).toBe(2);
  });

  it("流形乙只把对手更需要的设施放到牌堆底", () => {
    const state = game(["mobilize"]);
    // p1 needs one red to finish mobilize; p0 has nothing that fits.
    state.players[1].built["0"] = { cardId: "quarry-yellow", used: false };
    state.players[1].built["1"] = { cardId: "excavator", used: false };
    const view = projectView(state, "p0");
    expect(facilityAppeal(view, "quarry-red", "p1")).toBeGreaterThan(
      facilityAppeal(view, "quarry-red", "p0"),
    );
    expect(buryValue(view, "quarry-red@1")).toBeGreaterThan(0);
    // A plain card nobody needs is not worth burying.
    expect(buryValue(view, "extension-blue@1")).toBeLessThan(0);
  });
});
