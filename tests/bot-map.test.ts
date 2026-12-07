import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  expectedFind,
  outlook,
  primeVeins,
  tierDeck,
} from "../packages/rules/src/bot-map.ts";
import { reviewPlanState } from "../packages/rules/src/bot-plans.ts";
import { DEFAULT_WEIGHTS } from "../packages/rules/src/bot-weights.ts";
import type { PlayerView } from "../packages/rules/src/types.ts";

const view = (players: number) =>
  projectView(
    createGame(
      Array.from({ length: players }, (_, i) => ({
        id: `p${i}`,
        name: `p${i}`,
      })),
      { seed: 3 },
    ),
    "p0",
  );
const VALUE = {
  rock: DEFAULT_WEIGHTS.res_rock,
  ore: DEFAULT_WEIGHTS.res_ore,
  iron: DEFAULT_WEIGHTS.res_iron,
  cash: DEFAULT_WEIGHTS.res_cash,
  prime: DEFAULT_WEIGHTS.res_prime,
  score: DEFAULT_WEIGHTS.res_score,
};

describe("人机按人数掌握地图资源构成", () => {
  it("每种颜色的事件数等于该颜色资源点数；四人局多一条矿脉", () => {
    for (const players of [2, 3, 4]) {
      const v = view(players);
      for (const tier of ["green", "yellow", "red"])
        expect(tierDeck(tier, players)).toHaveLength(
          v.board.nodes.filter((n) => n.tier === tier).length,
        );
    }
    expect(primeVeins(4)).toBe(3);
    expect(primeVeins(3)).toBe(2);
    expect(primeVeins(2)).toBe(2);
    expect(outlook(view(4), "red").primeChance).toBeCloseTo(3 / 6);
    expect(outlook(view(3), "red").primeChance).toBeCloseTo(2 / 5);
  });

  it("翻开的资源点从剩余构成中扣除，期望收益随之变化", () => {
    const v = view(4) as PlayerView;
    const before = expectedFind(v, "red", VALUE);
    const veins = v.board.nodes.filter((n) => n.tier === "red").slice(0, 3);
    for (const n of veins)
      v.sites[n.id] = { ...v.sites[n.id], resource: "prime", amount: 1 };
    const after = outlook(v, "red");
    expect(after.hidden).toBe(3);
    expect(after.primeChance).toBe(0);
    expect(expectedFind(v, "red", VALUE)).toBeLessThan(before);
  });

  it("矿脉全部翻开且都停着对手城市时，矿脉冲刺立即转外围", () => {
    const v = view(3) as PlayerView;
    const reds = v.board.nodes.filter((n) => n.tier === "red");
    // Two veins revealed, each under another player's city; the rest revealed too.
    reds.forEach((n, i) => {
      v.sites[n.id] = {
        ...v.sites[n.id],
        resource: i < 2 ? "prime" : "rock",
        amount: i < 2 ? 1 : 2,
      };
    });
    v.players[1].city = reds[0].id;
    v.players[2].city = reds[1].id;
    const result = reviewPlanState(v, {
      plan: "prime",
      cities: {},
      vacated: {},
    });
    expect(result.state.plan).toBe("perimeter");
    expect(result.remark).toContain("矿脉都被占了");
  });
});
