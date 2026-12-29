import { describe, expect, it } from "vitest";
import { expectedFind, outlook } from "../packages/rules/src/bot-map.ts";
import { reviewPlanState } from "../packages/rules/src/bot-plans.ts";
import { projectView } from "../packages/rules/src/engine.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { install, start } from "./fixtures/scenario-pack.ts";

const value = { score: 3, prime: 5, rock: 0, ore: 0, cash: 0, iron: 0 };
describe("剧本地图只按公开的事件组合预测", () => {
  it.each([5, 6])("%i 人大平原按双份事件，洗牌顺序不影响估价", (n) => {
    const g = start(n, install(SCENARIO_EXAMPLES.plains.scenario!));
    const v = projectView(g, g.players[0].id);
    expect(v).not.toHaveProperty("eventDecks");
    for (const tier of ["green", "yellow", "red"]) {
      const result = outlook(v, tier);
      expect(result.left).toHaveLength(g.eventDecks[tier].length);
      if (tier === "red") expect(result.primeChance).toBeCloseTo(6 / 12);
      g.eventDecks[tier].reverse();
      expect(outlook(projectView(g, v.me), tier)).toEqual(result);
    }
  });
  it("商会会馆按信用折分，同资源不同附加产出分开扣除", () => {
    const g = start(4, install(SCENARIO_EXAMPLES.guild.scenario!));
    const v = projectView(g, g.players[0].id);
    const node = v.board.nodes.find((n) => n.tier === "yellow")!;
    const count = g.eventDecks.yellow.length;
    expect(expectedFind(v, "yellow", value)).toBeCloseTo(2 / count);
    Object.assign(v.sites[node.id], {
      resource: "rock",
      amount: 1,
      goods: { credit: 1 },
    });
    expect(outlook(v, "yellow").left.filter((c) => c.goods)).toHaveLength(1);
    expect(expectedFind(v, "yellow", value)).toBeCloseTo(1 / (count - 1));
  });
  it("加牌后按剩余牌数算概率，黄区矿脉也可维持计划，探索完后归零", () => {
    const g = start(
      4,
      install({
        events: {
          cards: [
            {
              id: "vein",
              name: "矿脉",
              tier: "yellow",
              resource: "prime",
              amount: 1,
              copies: 3,
              options: [{ label: "获得 1 金券", gain: { cash: 1 } }],
            },
          ],
        },
      }),
    );
    const v = projectView(g, g.players[0].id);
    const count = g.eventDecks.yellow.length;
    expect(outlook(v, "yellow").primeChance).toBeCloseTo(3 / count);
    const reveal = (tier: string) =>
      v.board.nodes
        .filter((n) => n.tier === tier)
        .forEach((n) =>
          Object.assign(v.sites[n.id], { resource: "rock", amount: 1 }),
        );
    reveal("red");
    const plan = { plan: "prime" as const, cities: {}, vacated: {} };
    expect(reviewPlanState(v, plan).state.plan).toBe("prime");
    reveal("yellow");
    expect(outlook(v, "yellow").primeChance).toBe(0);
    expect(expectedFind(v, "yellow", value)).toBe(0);
    expect(reviewPlanState(v, plan).state.plan).toBe("perimeter");
  });
});
