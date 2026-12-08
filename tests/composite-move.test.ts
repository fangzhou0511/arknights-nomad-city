import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function choose(s: GameState, key?: string): GameState {
  const d = s.decision!;
  const o = key ? d.options.find((v) => v.id === key) : d.options[0];
  expect(o, `${d.title}: ${key ?? "第一项"}`).toBeTruthy();
  return applyCommand(s, d.playerId, { type: "choose", optionId: o!.id });
}

/** p0 to act, holding 复合动力系统 with the given wallet. */
function table(wallet: { ore: number; rock: number; iron: number }) {
  let s = createGame(
    [0, 1, 2].map((i) => ({ id: `p${i}`, name: `玩家${i}` })),
    { expansion: true, seed: 42 },
  );
  for (let i = 0; s.phase !== "actions"; i++) {
    expect(i).toBeLessThan(300);
    s = choose(s);
  }
  s.active = 0;
  for (const p of s.players) p.claims = [];
  s.players[0].claims = [{ patternId: "composite", cooldown: 0, uses: -1 }];
  s.players[0].wallet = {
    ...s.players[0].wallet,
    ...wallet,
    prime: 0,
    cash: 0,
    score: 0,
  };
  return s;
}

describe("复合动力系统从地图地点发动", () => {
  it("视图列出付得起的源岩/异铁组合与免费移动目标，选项与实际结算一致", () => {
    const s = table({ ore: 1, rock: 2, iron: 2 });
    const view = projectView(s, "p0");
    expect(view.compositeMove?.payments).toEqual([1, 2]);
    const destinations = view.compositeMove!.destinations;
    expect(destinations.length).toBeGreaterThan(0);
    // A move costing 3 源石 is out of reach, so only the card can move here.
    expect(view.cityDestinations).toEqual([]);

    const to = destinations[0];
    let next = applyCommand(s, "p0", {
      type: "special",
      patternId: "composite",
    });
    expect(next.decision?.kind).toBe("composite-payment");
    expect(next.decision!.options.map((o) => o.id)).toEqual(["1", "2", "skip"]);
    next = choose(next, "1");
    expect(next.decision?.kind).toBe("city");
    expect(next.decision!.options.map((o) => o.id)).toEqual(
      destinations.map((d) => d.optionId),
    );
    next = choose(next, to.optionId);
    expect(next.players[0].city).toBe(to.target);
    expect(next.players[0].wallet).toMatchObject({ ore: 0, rock: 1, iron: 0 });
  });

  it("付不起、没有这张样式或已在冷却时不提供", () => {
    expect(
      projectView(table({ ore: 0, rock: 3, iron: 3 }), "p0").compositeMove,
    ).toBeUndefined();
    expect(
      projectView(table({ ore: 1, rock: 1, iron: 1 }), "p0").compositeMove,
    ).toBeUndefined();
    const cooling = table({ ore: 1, rock: 3, iron: 3 });
    cooling.players[0].claims[0].cooldown = 1;
    expect(projectView(cooling, "p0").compositeMove).toBeUndefined();
    const other = table({ ore: 1, rock: 3, iron: 3 });
    expect(projectView(other, "p1").compositeMove).toBeUndefined();
    expect(projectView(other, "p0").compositeMove?.payments).toEqual([
      0, 1, 2, 3,
    ]);
  });
});
