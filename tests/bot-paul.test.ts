import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function game(sites: string[], round = 8) {
  const state = createGame(
    ["p0", "p1", "p2"].map((id) => ({ id, name: id })),
    { seed: 52, expansion: true, oripathy: true, expert: true },
  );
  state.round = round;
  state.phase = "cleanup";
  state.parallel = null;
  state.queue = [];
  for (const site of Object.values(state.sites)) site.slots.fill(null);
  for (const p of state.players) {
    p.city = null;
    p.wallet.iron = 0;
  }
  const expert = state.players[0].oripathy!;
  expert.entrepreneur = "paul";
  expert.dilemmas = [{ round: 3, side: "B", used: false, marker: false }];
  expert.gangSlots = sites.map((s) => s + ":0");
  for (const s of sites) {
    const point = state.sites[s];
    point.slots[0] = "p0";
    point.amount = 1;
    point.resource = "iron";
  }
  state.decision = {
    kind: "fixture",
    title: "收尾",
    playerId: "p0",
    options: [
      {
        id: "go",
        label: "开始",
        steps: [{ kind: "o:entrepreneur-cleanup", actor: "p0", data: {} }],
      },
    ],
  };
  return state;
}

function pick(s: GameState, id: string) {
  return applyCommand(s, "p0", { type: "choose", optionId: id });
}
function rank(s: GameState, difficulty: "normal" | "hard" | "easy" = "normal") {
  return rankBotActions(projectView(s, "p0"), {
    persona: "balanced",
    insight: true,
    difficulty,
  });
}
const best = (s: GameState) => rank(s)[0].action.command.optionId;

describe("保罗的帮派收获估价", () => {
  it("不拆唯一的控区标记，简单档保留原有走法", () => {
    const s = pick(game(["A-01"]), "go");
    expect(best(s)).toBe("done");
    expect(rank(s, "hard")[0].action.command.optionId).toBe("done");
    expect(rank(s, "easy")[0].action.command.optionId).toBe("gang");
  });
  it("先决定是否发动，再选能拿整分又不丢区的点，选项反序不变", () => {
    const s = game(["A-01", "B-01"]);
    s.sites["B-1"].slots[0] = "p0";
    s.players[0].wallet.iron = 5;
    const start = pick(s, "go");
    expect(best(start)).toBe("gang");
    const choice = pick(start, "gang");
    expect(best(choice)).toBe("B-01:0");
    choice.decision!.options.reverse();
    expect(best(choice)).toBe("B-01:0");
    expect(scoreGame(pick(choice, "B-01:0"))[0].total).toBe(
      scoreGame(choice)[0].total + 1,
    );
  });
  it("7B 收走区内最后一个帮派会同时失去秩序和区块加分", () => {
    const s = game(["A-01"]);
    s.sites["A-1"].slots[0] = "p0";
    s.sites["A-01"].resource = "prime";
    s.players[0].oripathy!.dilemmas.push({
      round: 7,
      side: "B",
      used: false,
      marker: false,
    });
    const start = pick(s, "go");
    expect(best(start)).toBe("done");
    const end = pick(pick(start, "gang"), "A-01:0");
    expect(scoreGame(end)[0].total).toBe(scoreGame(start)[0].total - 1);
  });
  it("7A 三人桌的第五份异铁跨过计分门槛", () => {
    const s = game(["A-01"]);
    s.sites["A-1"].slots[0] = "p0";
    s.players[0].oripathy!.dilemmas.push({
      round: 7,
      side: "A",
      used: false,
      marker: false,
    });
    s.players[0].wallet.iron = 4;
    expect(best(pick(s, "go"))).toBe("gang");
  });
  it("相同收入优先选不会让对手跨过计分门槛的点", () => {
    const s = game(["A-01", "A-02"]);
    s.sites["A-01"].slots[1] = "p1";
    s.sites["A-1"].slots[0] = "p0";
    s.players[0].wallet.iron = 5;
    s.players[1].wallet.iron = 5;
    const choice = pick(pick(s, "go"), "gang");
    expect(best(choice)).toBe("A-02:0");
  });
  it("考虑移除后在城市补回普通影响力的收益", () => {
    const s = game(["A-01"]);
    s.players[0].city = "A-01";
    s.players[0].oripathy!.dilemmas.push({
      round: 1,
      side: "A",
      used: false,
      marker: false,
    });
    s.players[1].city = "A-02";
    s.sites["A-01"].resource = "prime";
    const start = pick(s, "go");
    expect(best(start)).toBe("gang");
    expect(scoreGame(pick(pick(start, "gang"), "A-01:0"))[0].total).toBe(
      scoreGame(start)[0].total + 1,
    );
  });
  it("中盘四枚帮派用尽时可回收多余标记，航道不能作为收获目标", () => {
    const s = game(["A-01", "A-02", "A-03"], 5);
    s.players[0].oripathy!.gangSlots.push("A-1:0");
    s.sites["A-1"].slots[0] = "p0";
    const start = pick(s, "go");
    expect(best(start)).toBe("gang");
    expect(
      rank(pick(start, "gang")).map((r) => r.action.command.optionId),
    ).not.toContain("A-1:0");
  });
});
