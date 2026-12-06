import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  flipTargets,
  REMOVAL_ROLES,
  removalNeed,
} from "../packages/rules/src/bot-crowd.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function game(expansion = true): GameState {
  return createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    { seed: 9, expansion },
  );
}

/** Fills every slot, giving p1 the first slot of each site and p0 the rest. */
function crowd(state: GameState) {
  for (const site of Object.values(state.sites))
    site.slots = site.slots.map((_, i) => (i === 0 ? "p1" : "p0"));
}

describe("人机预判地图摆满", () => {
  it("开局地图空旷时不需要投资移除手段", () => {
    const view = projectView(game(), "p0");
    expect(removalNeed(view)).toBe(0);
    expect(flipTargets(view)).toBe(0);
  });

  it("地图摆满后，缺少移除手段的人机需要投资，手里有移除角色时需要减半", () => {
    const state = game();
    crowd(state);
    state.players[0].hand = ["elysium"];
    const lacking = removalNeed(projectView(state, "p0"));
    expect(lacking).toBeGreaterThan(0);
    state.players[0].hand = ["texas"];
    expect(removalNeed(projectView(state, "p0"))).toBe(lacking / 2);
  });

  it("本体局不启用", () => {
    const state = game(false);
    crowd(state);
    expect(removalNeed(projectView(state, "p0"))).toBe(0);
  });

  it("只有没有空位、落后一个或打平的区块才算移除目标", () => {
    const state = game();
    for (const site of Object.values(state.sites))
      site.slots = site.slots.map(() => "p1");
    // p0 holds nothing and trails by more than one everywhere.
    expect(flipTargets(projectView(state, "p0"))).toBe(0);
  });

  it("移除角色表与规则文本一致", () => {
    expect(REMOVAL_ROLES.liskarm).toBe("tactic");
    expect(REMOVAL_ROLES.mountain).toBe("strategy");
    expect(REMOVAL_ROLES.dorothy).toBeUndefined();
  });
});
