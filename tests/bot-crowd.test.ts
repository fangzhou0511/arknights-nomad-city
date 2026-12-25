import { describe, expect, it } from "vitest";
import {
  createGame,
  projectView,
  scoreGame,
  regionStandings,
} from "../packages/rules/src/engine.ts";
import { regionCounts } from "../packages/rules/src/bot-choices.ts";
import {
  flipTargets,
  REMOVAL_ROLES,
  removalNeed,
  removalSwing,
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

  it("有安保且无空位的区块，按合约持有者判断是否值得争夺", () => {
    const state = createGame(
      ["p0", "p1"].map((id) => ({ id, name: id })),
      { expansion: true, oripathy: true, seed: 52 },
    );
    for (const node of state.board.nodes) state.sites[node.id].resource = null;
    for (const road of state.board.roads)
      state.sites[road.id].publicRoad = true;
    state.sites["A-03"].slots[0] = "p0";
    state.oripathy!.security = ["A-01:0", "A-01:1", "A-02:0", "A-02:1"];

    expect(flipTargets(projectView(state, "p0"))).toBe(0);
    state.oripathy!.contracts = ["p1"];
    expect(flipTargets(projectView(state, "p0"))).toBe(1);
    state.oripathy!.contracts = ["p0"];
    expect(flipTargets(projectView(state, "p0"))).toBe(0);
  });

  it("移除角色表与规则文本一致", () => {
    expect(REMOVAL_ROLES.liskarm).toBe("tactic");
    expect(REMOVAL_ROLES.mountain).toBe("strategy");
    expect(REMOVAL_ROLES.dorothy).toBeUndefined();
  });
});

describe("移除时挑能改变区块归属的目标", () => {
  it.each(["gang", "contract", "agnes-city", "agnes-tie", "gang-points"])(
    "感染者 %s 使用真实计分收益",
    (variant) => {
      const state = createGame(
        Array.from({ length: 3 }, (_, i) => ({
          id: `p${i}`,
          name: `玩家${i}`,
        })),
        { seed: 52, expansion: true, oripathy: true, expert: true },
      );
      for (const p of state.players) p.city = null;
      for (const site of Object.values(state.sites)) site.slots.fill(null);
      state.sites["A-1"].slots[0] = "p0";
      state.sites["A-2"].slots[0] = "p1";
      const p = state.players[0];
      if (variant.startsWith("gang")) {
        p.oripathy!.entrepreneur = "paul";
        p.oripathy!.dilemmas = [
          {
            round: variant === "gang" ? 5 : 7,
            side: variant === "gang" ? "A" : "B",
            used: false,
            marker: false,
          },
        ];
        p.oripathy!.gangSlots = ["A-1:0"];
      } else if (variant === "contract") {
        state.oripathy!.contracts = ["p0"];
        state.oripathy!.security = ["A-2:1", "A-3:0"];
      } else {
        p.oripathy!.entrepreneur = "agnes";
        p.oripathy!.dilemmas = [
          {
            round: 7,
            side: variant === "agnes-city" ? "B" : "A",
            used: false,
            marker: false,
          },
        ];
        if (variant === "agnes-city") p.city = "A-01";
      }
      const view = projectView(state, "p0");
      const standing = regionStandings(state).find((r) => r.region === "A")!;
      expect([...regionCounts(view, "A").counts]).toEqual(
        standing.players.map((p) => [p.playerId, p.total]),
      );
      const after = structuredClone(state);
      after.sites["A-2"].slots[0] = null;
      const beforeScores = scoreGame(state),
        afterScores = scoreGame(after);
      const delta =
        (afterScores[0].regions.A ?? 0) -
        (beforeScores[0].regions.A ?? 0) +
        beforeScores
          .slice(1)
          .reduce(
            (sum, p, i) =>
              sum + (p.regions.A ?? 0) - (afterScores[i + 1].regions.A ?? 0),
            0,
          ) /
          2;
      expect(removalSwing(view, "A-2", 0, false)).toBe(delta);
      if (variant === "gang") expect(delta).toBe(0);
    },
  );
  it("替换掉领先者的一个影响力、自己转为领先时收益最大", () => {
    const state = game();
    for (const site of Object.values(state.sites))
      site.slots = site.slots.map(() => null);
    // Region A: p1 two pieces, p0 one.
    state.sites["A-2"].slots = ["p1", "p1"];
    state.sites["A-1"].slots = ["p0"];
    const view = projectView(state, "p0");
    // Replacing one of p1's pieces: 1 vs 2 becomes 2 vs 1, p0 takes 3 points
    // and p1 loses 3, shared over two rivals.
    expect(removalSwing(view, "A-2", 0, true)).toBe(3 + 3 / 2);
    // Removing only: 1 vs 1, nobody leads; p1 loses its 3.
    expect(removalSwing(view, "A-2", 0, false)).toBe(3 / 2);
    // Removing p0's own piece costs nothing here (p1 already leads).
    expect(removalSwing(view, "A-1", 0, false)).toBe(0);
  });

  it("移除自己领先区块里的影响力会算成损失", () => {
    const state = game();
    for (const site of Object.values(state.sites))
      site.slots = site.slots.map(() => null);
    state.sites["A-2"].slots = ["p0", null];
    const view = projectView(state, "p0");
    expect(removalSwing(view, "A-2", 0, false)).toBe(-3);
  });
});
