import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import {
  planCurves,
  reviewPlanState,
  startPlan,
  type PlanState,
} from "../packages/rules/src/bot-plans.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

/** A four-player base game played by standard bots up to `round`. */
function playTo(round: number): GameState {
  let game = createGame(
    Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    { seed: 17 },
  );
  while (game.round < round && game.phase !== "finished") {
    const view = game.players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
  return game;
}
const plan = (name: PlanState["plan"], view: PlayerView): PlanState => ({
  plan: name,
  cities: Object.fromEntries(
    view.players.filter((p) => p.id !== view.me).map((p) => [p.id, p.city]),
  ),
  vacated: {},
});

describe("人机战略意图", () => {
  it("均衡型不抽战略意图，其他风格按种子抽取且可复现", () => {
    const view = projectView(playTo(1), "p0");
    expect(startPlan(view, "balanced", 0.1)).toBeUndefined();
    expect(startPlan(view, "aggressive", 0.1)?.plan).toBe("prime");
    expect(startPlan(view, "conservative", 0.99)?.plan).toBe("squatter");
    const a = planBotTurn(
      view,
      { persona: "builder", difficulty: "hard" },
      undefined,
      "r",
    );
    const b = planBotTurn(
      view,
      { persona: "builder", difficulty: "hard" },
      undefined,
      "r",
    );
    expect(a.memory.plan).toEqual(b.memory.plan);
    expect(
      planBotTurn(
        view,
        { persona: "balanced", difficulty: "hard" },
        undefined,
        "r",
      ).memory.plan,
    ).toBeNull();
  });

  it("矿脉冲刺在红区开放后急于把城市开进核心区；坐地捡漏城市不动", () => {
    const view = projectView(playTo(4), "p0");
    const me = view.players.find((p) => p.id === "p0")!;
    const inRed =
      view.board.nodes.find((n) => n.id === me.city)?.tier === "red";
    const prime = planCurves(view, plan("prime", view));
    if (inRed) expect(prime.cityRank ?? 0).toBe(0);
    else expect(prime.cityRank).toBeGreaterThan(20);
    expect(planCurves(view, plan("squatter", view)).cityRank).toBeLessThan(
      -100,
    );
  });

  it("记录对手城市离开的位置，并在两回合后遗忘", () => {
    const view = projectView(playTo(3), "p0");
    const other = view.players.find((p) => p.id !== "p0" && p.city)!;
    const state = plan("squatter", view);
    const moved = JSON.parse(JSON.stringify(view)) as PlayerView;
    moved.players.find((p) => p.id === other.id)!.city = null;
    const seen = reviewPlanState(moved, state).state;
    expect(seen.vacated[other.city!]).toBe(view.round);
    const later = { ...moved, round: view.round + 3 };
    expect(reviewPlanState(later, seen).state.vacated).toEqual({});
  });

  it("红区开放两回合后仍无立足点，矿脉冲刺转外围区控并说明", () => {
    const view = projectView(playTo(6), "p0");
    const stranded = JSON.parse(JSON.stringify(view)) as PlayerView;
    // Put this seat's city far from the core and clear its influence.
    const outer = stranded.board.nodes.find(
      (n) =>
        n.tier === "green" &&
        !stranded.players.some((p) => p.city === n.id) &&
        !stranded.board.roads.some(
          (r) =>
            r.nodes.includes(n.id) &&
            r.nodes.some(
              (m) =>
                stranded.board.nodes.find((x) => x.id === m)?.tier === "red",
            ),
        ),
    )!;
    stranded.players.find((p) => p.id === "p0")!.city = outer.id;
    for (const site of Object.values(stranded.sites))
      site.slots = site.slots.map((o) => (o === "p0" ? null : o));
    const next = reviewPlanState(stranded, plan("prime", stranded));
    expect(next.state.plan).toBe("perimeter");
    expect(next.state.abandoned).toBe(true);
    expect(next.remark).toContain("外围");
  });
});
