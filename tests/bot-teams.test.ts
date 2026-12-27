import { describe, expect, it, vi } from "vitest";
import { teamsOf } from "../packages/rules/src/fan/script.ts";
import { chooseBotAction, planBotTurn } from "../packages/rules/src/bot.ts";
import { removalSwing } from "../packages/rules/src/bot-crowd.ts";
import { canLookAhead, evaluate } from "../packages/rules/src/bot-lookahead.ts";
import { regionGain } from "../packages/rules/src/bot-plans.ts";
import { closingAction } from "../packages/rules/src/bot-endgame.ts";
import {
  applyCommand,
  projectView,
  regionStandings,
} from "../packages/rules/src/engine.ts";
import type { GameState, Step } from "../packages/rules/src/types.ts";
import type { TeamsDef } from "../packages/rules/src/mods/compile.ts";
import { install, start } from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";

function table(teams: TeamsDef) {
  const g = start(4, install({ teams }), MODES.基础);
  for (const p of g.players) {
    p.city = null;
    for (const key of Object.keys(p.wallet) as (keyof typeof p.wallet)[])
      p.wallet[key] = 0;
  }
  for (const site of Object.values(g.sites)) site.slots.fill(null);
  return g;
}

function cleanup(g: GameState, choices: Step[][]) {
  g.phase = "cleanup";
  g.round = 8;
  g.queue = [{ kind: "next-round", actor: "a" }];
  g.decision = {
    kind: "optional",
    playerId: "a",
    title: "收尾",
    options: choices.map((steps, i) => ({
      id: String(i),
      label: String(i),
      steps,
    })),
  };
}

const gain = (actor: string, score: number): Step => ({
  kind: "gain",
  actor,
  data: { reward: { score } },
});

describe("人机按团队目标行动", () => {
  it("困难推演分数按队伍求和或最低，不与队友竞争", () => {
    for (const score of ["sum", "lowest"] as const) {
      const g = table({ count: 2, score });
      g.players.forEach((p, i) => (p.wallet.score = [4, 8, 20, 10][i]));
      expect(evaluate(g, "a")).toBe(score === "sum" ? 6 : -4);
      expect(evaluate(g, "c")).toBe(evaluate(g, "a"));
      expect(evaluate(g, "b")).toBe(-evaluate(g, "a"));
    }
  });
  it("同队合算区块，计入队伍代表的得分，拔掉队友标记会损失控制", () => {
    const g = table({ count: 2, regions: true });
    g.sites["A-01"].slots = ["c", "c"];
    g.sites["A-02"].slots = ["b", "b"];
    const view = projectView(g, "a");
    expect(regionGain(view, "A", 1)).toBe(3);
    expect(regionGain(view, "A", 1, false)).toBe(0);
    g.sites["A-03"].slots = ["a", null];
    expect(regionStandings(g).find((r) => r.region === "A")!.winner).toBe("c");
    expect(removalSwing(projectView(g, "a"), "A-01", 0, false)).toBe(-3);
  });
  it("不合算区控时也不会把队友换成自己当作多得一区", () => {
    const g = table({ count: 2, regions: false });
    g.sites["A-01"].slots = ["c", null];
    expect(regionGain(projectView(g, "a"), "A", 2)).toBe(0);
    expect(removalSwing(projectView(g, "a"), "A-01", 0, true)).toBe(0);
  });
  it("共享平局按实际分值计算，简单和新手继续使用旧估值", () => {
    const g = table({ count: 2 });
    delete g.script;
    g.rules = { ties: "half" };
    g.sites["A-01"].slots = ["b", null];
    expect(regionGain(projectView(g, "a"), "A", 1)).toBe(1);
    expect(regionGain(projectView(g, "a"), "A", 1, false)).toBe(0);
    g.sites["A-01"].slots = ["b", "a"];
    expect(removalSwing(projectView(g, "a"), "A-01", 0, false)).toBeCloseTo(
      2 + 1 / 3,
    );
  });
  it.each(["normal", "hard"] as const)(
    "%s 优先让队友收款或获得角色，负面效果转向敌队",
    (difficulty) => {
      const g = table({ count: 2 });
      g.players[2].wallet.score = 35;
      for (const kind of [
        "toll",
        "o:swire-start",
        "o:ceobe-give",
        "o:lin-cleanup",
      ]) {
        g.decision = {
          kind,
          playerId: "a",
          title: "选人",
          options: ["b", "c"].map((id) => ({ id, label: id, steps: [] })),
        };
        const choice = chooseBotAction(projectView(g, "a"), {
          persona: "balanced",
          insight: true,
          difficulty,
        });
        expect(choice?.id).toBe(kind === "o:lin-cleanup" ? "b" : "c");
      }
    },
  );
  it.each(["sum", "lowest"] as const)(
    "末轮按团队规则 %s 选择能赢的选项",
    (score) => {
      const g = table({ count: 2, score });
      g.players.forEach((p, i) => (p.wallet.score = [3, 5, 8, 10][i]));
      cleanup(g, [[gain("a", 3)], [gain("c", 5)]]);
      for (const difficulty of ["normal", "hard"] as const) {
        const plan = planBotTurn(
          projectView(g, "a"),
          { persona: "balanced", difficulty },
          undefined,
          "team",
          g,
        );
        expect(plan.action?.id).toBe(score === "sum" ? "1" : "0");
        expect(applyCommand(g, "a", plan.action!.command).winners).toEqual([
          "a",
          "c",
        ]);
      }
    },
  );
  it("全员合作只看距公开目标的缺口，已达标的队员再得分不能填补别人的缺口", () => {
    const g = table({
      count: 1,
      goal: { text: "全员达标", when: "all(players, p => p.total >= 25)" },
    });
    g.players.forEach((p, i) => (p.wallet.score = i === 2 ? 24 : 25));
    expect(evaluate(g, "a")).toBe(-1);
    cleanup(g, [[gain("a", 9)], [gain("c", 1)]]);
    const action = closingAction(g, projectView(g, "a"));
    expect(action?.id).toBe("1");
    const won = applyCommand(g, "a", action!.command);
    expect(won.winners).toHaveLength(4);
    expect(evaluate(won, "a")).toBe(0);
  });
  it("目标文字与隐藏条件不符时，既不猜测阈值也不试跑目标公式", () => {
    const g = table({
      count: 1,
      goal: {
        text: "每位玩家总分至少 25 分",
        when: "all(players, p => p.total >= 25) && me.selected == null",
      },
    });
    const goal = teamsOf(g)!.goal!;
    expect(goal.minimumTotal).toBeUndefined();
    g.phase = "actions";
    expect(canLookAhead(g)).toBe(false);
    cleanup(g, [[gain("a", 9)], [gain("c", 1)]]);
    const probe = vi.spyOn(goal, "won");
    try {
      const before = evaluate(g, "a");
      g.players[1].selected = "texas";
      expect(evaluate(g, "a")).toBe(before);
      expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
      expect(probe).not.toHaveBeenCalled();
    } finally {
      probe.mockRestore();
    }
  });
  it("含私有投票、额外企业牌库的团队桌改用公开估分，不按秘密内容改变选择", () => {
    const plain = table({ count: 2 });
    plain.phase = "actions";
    expect(canLookAhead(plain)).toBe(true);
    plain.companyDecks = { special: { 1: ["a", "b"] } };
    expect(canLookAhead(plain)).toBe(false);
    const cards = install(
      { teams: { count: 2 } },
      { zones: { vote: { start: "", see: "self", round: true } } },
    );
    const g = start(4, cards, MODES.基础);
    cleanup(g, [[gain("a", 1)], [gain("c", 3)]]);
    expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
    g.phase = "actions";
    const pick = (vote: string) => {
      g.players[1].fanState = { [cards[0]]: { vote } };
      const report = vi.fn();
      const plan = planBotTurn(
        projectView(g, "a"),
        { persona: "balanced", difficulty: "hard" },
        undefined,
        "team",
        g,
        undefined,
        report,
      );
      expect(canLookAhead(g)).toBe(false);
      expect(report).not.toHaveBeenCalled();
      expect(plan.action).toBeTruthy();
      return plan.action;
    };
    expect(pick("一")).toEqual(pick("二"));
  });
});
