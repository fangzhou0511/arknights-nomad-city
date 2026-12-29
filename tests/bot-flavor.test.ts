import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import {
  budgetScale,
  humanSlip,
  observe,
  startFlavor,
} from "../packages/rules/src/bot-flavor.ts";
import type { LegalAction } from "../packages/rules/src/types.ts";

function midGame() {
  let game = createGame(
    [
      { id: "p0", name: "人机" },
      { id: "p1", name: "对手" },
    ],
    { expansion: true, seed: 33 },
  );
  // Play on until round 3 and p0 holds at least one influence on the board.
  const placed = () =>
    Object.values(game.sites).some((site) => site.slots.includes("p0"));
  while (game.phase !== "finished" && (game.round < 3 || !placed())) {
    const view = game.players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
  expect(placed()).toBe(true);
  return game;
}

describe("人机个性", () => {
  it("影响力被对手替换后记仇并在本回合说一次话", () => {
    const game = midGame();
    const before = projectView(game, "p0");
    const state = startFlavor(before, "room");
    const slot = state.slots[0];
    expect(slot).toBeDefined();
    const site = slot.slice(0, slot.lastIndexOf(":"));
    const index = Number(slot.slice(slot.lastIndexOf(":") + 1));
    const after = JSON.parse(JSON.stringify(before));
    after.sites[site].slots[index] = "p1";
    const seen = observe(after, state);
    expect(seen.state.grudges.p1).toBe(1);
    expect(seen.remark).toContain("对手");
    const again = observe(after, seen.state);
    expect(again.remark).toBeUndefined();
  });

  it("自己调走影响力不算被拆", () => {
    const game = midGame();
    const before = projectView(game, "p0");
    const state = startFlavor(before, "room");
    const slot = state.slots[0];
    const site = slot.slice(0, slot.lastIndexOf(":"));
    const index = Number(slot.slice(slot.lastIndexOf(":") + 1));
    const after = JSON.parse(JSON.stringify(before));
    after.sites[site].slots[index] = null;
    const seen = observe(after, state);
    expect(seen.state.grudges).toEqual({});
    expect(seen.remark).toBeUndefined();
  });

  it("普通难度只在两项几乎同分时失误，困难从不失误", () => {
    const action = (id: string, type = "main"): LegalAction => ({
      id,
      label: id,
      group: "main",
      command: { type: type as "main", action: id },
    });
    const close = [
      { action: action("build"), score: 50 },
      { action: action("explore"), score: 49 },
    ];
    const far = [
      { action: action("build"), score: 50 },
      { action: action("explore"), score: 30 },
    ];
    const always = () => 0;
    expect(humanSlip(close, "normal", always)!.action.id).toBe("explore");
    expect(humanSlip(close, "normal", () => 0.079)!.action.id).toBe("explore");
    expect(humanSlip(close, "normal", () => 0.08)!.action.id).toBe("build");
    expect(humanSlip(close, "normal", () => 0.1, 0.12)!.action.id).toBe(
      "explore",
    );
    expect(humanSlip(far, "normal", always)!.action.id).toBe("build");
    expect(humanSlip(close, "hard", always)!.action.id).toBe("build");
    const special = [
      { action: action("special", "special"), score: 46 },
      { action: action("deploy"), score: 42 },
    ];
    expect(humanSlip(special, "easy", always)!.action.id).toBe("deploy");
  });

  it("保守型更惜金券，侵略型更舍得付路费", () => {
    expect(budgetScale("conservative").cash).toBeGreaterThan(1);
    expect(budgetScale("aggressive").cash).toBeLessThan(1);
    expect(budgetScale("balanced")).toEqual({});
  });

  // Public remarks are muted for now (see planBotTurn); no persona announces itself.
  it("台词暂停：指定风格与随机风格开局都不表态", () => {
    const view = projectView(midGame(), "p0");
    expect(
      planBotTurn(
        view,
        { persona: "aggressive", difficulty: "hard" },
        undefined,
        "r",
      ).remarks,
    ).toHaveLength(0);
    expect(
      planBotTurn(
        view,
        { persona: "random", difficulty: "hard" },
        undefined,
        "r",
      ).remarks,
    ).toHaveLength(0);
  });
});
