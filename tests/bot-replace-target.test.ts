import { describe, expect, it } from "vitest";
import { chooseBotAction, planBotTurn } from "../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function pick(s: GameState, optionId: string) {
  return applyCommand(s, "a", { type: "choose", optionId });
}

// The engine permits picking a blocked target. Only after removal does
// place-exact check whether the original slot can accept the new marker.
function prompt(
  kind: "replace" | "remove",
  scenario: "opponent" | "only" | "self" | "locked" = "opponent",
) {
  const s = createGame(seats(2), { seed: 11, oripathy: scenario === "locked" });
  Object.assign(s, {
    phase: "actions",
    round: 6,
    lap: 1,
    first: 0,
    active: 0,
    mainDone: true,
    mainRemaining: 0,
    parallel: null,
    queue: [],
  });
  s.players[0].city = scenario === "self" ? "A-01" : "C-01";
  s.players[1].city =
    scenario === "opponent" || scenario === "only" ? "A-01" : "B-01";
  for (const id of ["A-01", "B-01", "C-01", "F-01"]) {
    Object.assign(s.sites[id], { resource: "rock", amount: 1 });
  }
  s.sites["A-01"].slots[0] = "b";
  if (scenario === "locked") {
    s.oripathy!.lock = { owner: "b", turn: 1, region: "F" };
    s.sites["F-01"].slots[0] = "b";
  } else if (scenario !== "only") {
    s.sites["A-1"].slots[0] = "b";
  }
  s.decision = {
    kind: "optional",
    playerId: "a",
    title: "发动",
    options: [
      {
        id: "go",
        label: "开始",
        steps: [{ kind, actor: "a", data: { count: 1 } }],
      },
    ],
  };
  return pick(s, "go");
}

describe.each(["normal", "hard"] as const)("%s 替换目标", (difficulty) => {
  function play(s: GameState, expected: string) {
    const before = structuredClone(s);
    const view = projectView(s, "a");
    const profile = { persona: "balanced", difficulty } as const;
    const quick = chooseBotAction(view, { ...profile, insight: true });
    const turn = planBotTurn(view, profile, undefined, "0", s).action;
    expect(s).toEqual(before);
    expect([quick?.id, turn?.id]).toEqual([expected, expected]);
    return applyCommand(s, "a", turn!.command);
  }

  it("同区有敌方城市和公路两处影响力时，优先完成移除和补放", () => {
    const s = prompt("replace");
    expect(projectView(s, "a").players[0].availableMarkers).toBeGreaterThan(0);
    const missed = pick(s, "A-01:0");
    expect(missed.sites["A-01"].slots[0]).toBeNull();
    expect(missed.log.some((e) => e.text.includes("原位置不可放置"))).toBe(
      true,
    );
    const result = play(s, "A-1:0");
    expect(result.sites["A-01"].slots[0]).toBe("b");
    expect(result.sites["A-1"].slots[0]).toBe("a");
  });

  it("只有被挡住的敌方影响力仍然执行移除", () => {
    const s = prompt("replace", "only");
    expect(s.decision?.kind).toBe("replace");
    expect(play(s, "A-01:0").sites["A-01"].slots[0]).toBeNull();
  });

  it("纯移除不要求补放，不降低敌方城市目标的优先级", () => {
    const result = play(prompt("remove"), "A-01:0");
    expect(result.sites["A-01"].slots[0]).toBeNull();
    expect(result.sites["A-1"].slots[0]).toBe("b");
    expect(result.log.some((e) => e.text.includes("替换后未补放"))).toBe(false);
  });

  it("自己的城市没有封锁补放", () => {
    expect(
      play(prompt("replace", "self"), "A-01:0").sites["A-01"].slots[0],
    ).toBe("a");
  });

  it("被封锁的四分区不能补放时，转向可完整替换的三分区", () => {
    const s = prompt("replace", "locked");
    expect(pick(s, "F-01:0").sites["F-01"].slots[0]).toBeNull();
    const result = play(s, "A-01:0");
    expect(result.sites["F-01"].slots[0]).toBe("b");
    expect(result.sites["A-01"].slots[0]).toBe("a");
  });
});
