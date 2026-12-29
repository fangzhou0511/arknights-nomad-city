import { expect, it } from "vitest";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { expertStep } from "../packages/rules/src/fan/index.ts";

it("困难艾玛会比较未入场的专属企业，列表倒序不改变选择", () => {
  const g = createGame(
    ["a", "b", "c", "d"].map((id) => ({ id, name: id })),
    {
      seed: 3,
      expansion: true,
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-emma"],
    },
  );
  g.active = 0;
  g.queue = [];
  g.phase = "actions";
  g.players[0].oripathy!.entrepreneur = "fan-emma";
  g.activeEnterprises = ["heide", "bank"];
  g.decision = {
    playerId: "a",
    kind: "test",
    title: "test",
    options: [
      { id: "go", label: "go", steps: expertStep(g.players[0], "companies") },
    ],
  };
  const s = applyCommand(g, "a", { type: "choose", optionId: "go" });
  const v = projectView(s, "a");
  expect(v.decision?.kind).toBe("fan-exclusive");
  const choose = () =>
    rankBotActions(v, {
      difficulty: "hard",
      persona: "balanced",
      insight: true,
    })[0].action.command;
  const pick = choose();
  expect(pick.optionId).toBe("raythean");
  v.actions.reverse();
  expect(choose()).toEqual(pick);
  expect(applyCommand(s, "a", pick).players[0].exclusiveCompany).toBe(
    pick.optionId,
  );
});
