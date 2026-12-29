import { describe, it, expect, vi } from "vitest";
import { install, start, until } from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";
import { projectView, applyCommand } from "../packages/rules/src/engine.ts";
import { scriptOf } from "../packages/rules/src/fan/script.ts";
import {
  planningEnd,
  pace,
  roundsLeft,
  dilemmasAhead,
} from "../packages/rules/src/bot-pace.ts";
import { planBotTurn, rankBotActions } from "../packages/rules/src/bot.ts";
import { closingAction } from "../packages/rules/src/bot-endgame.ts";
import { canLookAhead, evaluate } from "../packages/rules/src/bot-lookahead.ts";
import { publicTotals, teamEffect } from "../packages/rules/src/bot-teams.ts";
import { harvestGoods } from "../packages/rules/src/bot-goods.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const race = "any(players, runner => runner.score >= 12)";
function game(when: string) {
  const g = start(
    2,
    install({ end: { when, text: "回合结束时结算" } }),
    MODES.基础,
  );
  g.round = 3;
  g.phase = "actions";
  return g;
}
function menu(g: GameState) {
  g.phase = "cleanup";
  g.queue = [{ kind: "next-round", actor: "a" }];
  g.decision = {
    kind: "optional",
    title: "分配",
    playerId: "a",
    options: [1, 5].map((n) => ({
      id: String(n),
      label: String(n),
      steps: [{ kind: "gain", actor: "a", data: { reward: { score: n } } }],
    })),
  };
}
describe("工坊公开规则适配", () => {
  it("公开轮次上限同时缩短节奏、未来抉择与收尾，不写回规则", () => {
    const g = game("round >= 4");
    const v = projectView(g, "a");
    expect(planningEnd(v)).toBe(4);
    expect(roundsLeft(v)).toBe(2);
    expect(dilemmasAhead(v)).toEqual([]);
    expect(g.rules?.rounds ?? 8).toBe(8);
    g.round = 4;
    menu(g);
    expect(closingAction(g, projectView(g, "a"))?.id).toBe("5");
  });
  it("赛点只看可见账面分，花掉后重新判断，达标仍须打完本轮", () => {
    const g = game(race);
    g.players[1].wallet.cash = 200;
    g.players[1].wallet.score = 11;
    expect(roundsLeft(projectView(g, "a"))).toBe(6);
    g.players[1].wallet.score++;
    expect(pace(projectView(g, "a"))).toBe(8);
    expect(roundsLeft(g)).toBe(1);
    g.players[1].wallet.score--;
    expect(roundsLeft(g)).toBe(6);
    g.players[1].wallet.score++;
    menu(g);
    const v = projectView(g, "a"),
      pick = closingAction(g, v)!;
    expect(pick.id).toBe("5");
    expect(g.phase).toBe("cleanup");
    expect(applyCommand(g, "a", pick.command).phase).toBe("finished");
  });
  it("不猜复合条件，不在推演中读取秘密", () => {
    const g = game(race + " && me.selected == null");
    g.players[1].wallet.score = 14;
    const script = scriptOf(g)!;
    const probe = vi.spyOn(
      script as Required<Pick<typeof script, "ends">>,
      "ends",
    );
    try {
      expect(canLookAhead(g)).toBe(false);
      expect(roundsLeft(projectView(g, "a"))).toBe(6);
      menu(g);
      expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
      expect(probe).not.toHaveBeenCalled();
    } finally {
      probe.mockRestore();
    }
  });
  it("个人剧本也不试跑含未知计分的结算公式", () => {
    const g = start(
      2,
      install({
        end: { when: "round >= 5", text: "第五轮结束" },
        scores: [
          {
            name: "奖励",
            text: "未选择奖励",
            when: "me.selected == null",
            points: 2,
          },
        ],
      }),
      MODES.基础,
    );
    g.phase = "actions";
    g.parallel = null;
    g.round = 5;
    const probe = vi.spyOn(scriptOf(g)!, "scores");
    try {
      expect(planningEnd(g)).toBe(5);
      expect(canLookAhead(g)).toBe(false);
      const before = evaluate(g, "a");
      g.players[1].selected = "texas";
      expect(evaluate(g, "a")).toBe(before);
      menu(g);
      expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
      expect(probe).not.toHaveBeenCalled();
    } finally {
      probe.mockRestore();
    }
  });
  it("明面达标也不能只算会直接结束的一条路线", () => {
    const g = game(race);
    g.players[0].wallet.score = 12;
    menu(g);
    g.decision!.options[0].steps = [
      { kind: "pay", actor: "a", data: { cost: { score: 1 } } },
    ];
    expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
  });
  it.each(["normal", "hard"] as const)(
    "%s 工坊积木比较队友实收与自己的收益",
    (difficulty) => {
      const g = until(
        start(
          4,
          install({
            teams: { count: 2, score: "sum" },
            actions: [
              {
                id: "help",
                label: "分配补助",
                timing: "quick",
                text: "分配",
                do: [
                  {
                    do: "choose",
                    title: "分配",
                    options: [
                      {
                        label: "领取",
                        then: [{ do: "gain", res: { score: 2 } }],
                      },
                      {
                        each: "teammates",
                        as: "mate",
                        label: "资助 {mate.name}",
                        then: [{ do: "gain", who: "mate", res: { score: 4 } }],
                      },
                    ],
                  },
                ],
              },
            ],
          }),
          MODES.基础,
        ),
        (s) => s.phase === "actions" && !s.decision,
      );
      const id = g.players[g.active].id;
      const a = projectView(g, id).actions.find((a) =>
        a.label.includes("分配补助"),
      )!;
      const next = applyCommand(g, id, a.command);
      const v = projectView(next, id);
      const pick = planBotTurn(
        v,
        { difficulty, persona: "balanced" },
        undefined,
        "team",
        next,
      ).action!;
      expect(pick.label).toContain("资助");
      expect(
        teamEffect(v, projectView(applyCommand(next, id, pick.command), id)),
      ).toBe(4);
    },
  );
  it.each(["sum", "lowest"] as const)(
    "团队 %s 同时计算对手收益和队内分配",
    (score) => {
      const g = start(4, install({ teams: { count: 2, score } }), MODES.基础);
      g.players.forEach((p, i) => {
        p.wallet.score = [10, 5, 3, 4][i];
        p.wallet.cash = 0;
      });
      const v = projectView(g, "a");
      g.players[0].wallet.score += 6;
      g.players[2].wallet.score += 3;
      g.players[3].wallet.score += 2;
      expect(teamEffect(v, projectView(g, "a"))).toBe(score === "sum" ? 7 : 2);
    },
  );
  it("自制资源计算已选节点、货仓上限、零兑换率及实际采集排序", () => {
    const g = start(
      2,
      install({
        goods: [
          { id: "gem", name: "晶体", start: 1, max: 5, rate: 3 },
          { id: "key", name: "钥匙", rate: 0 },
        ],
      }),
      MODES.基础,
    );
    const v = projectView(g, "a");
    const nodes = ["A-01", "A-02", "A-03"];
    for (const id of nodes)
      Object.assign(v.sites[id], {
        resource: "cash",
        amount: 1,
        goods: { gem: 1 },
      });
    v.sites[nodes[2]].goods = { key: 5 };
    v.decision = {
      kind: "harvest",
      playerId: "a",
      title: "采集",
      map: { selected: [nodes[0]], roads: [], free: false },
      options: [],
    };
    v.actions = nodes.slice(1).map((id) => ({
      id,
      target: id,
      label: "采集",
      group: "choice",
      command: { type: "choose", optionId: id },
    }));
    expect(harvestGoods(v)!(nodes[1])).toBe(1);
    expect(harvestGoods(v)!(nodes[2])).toBe(0);
    for (const difficulty of ["normal", "hard"] as const) {
      const rows = rankBotActions(v, {
        difficulty,
        persona: "balanced",
        insight: true,
      });
      expect(rows[0].score).toBeGreaterThan(rows[1].score);
      expect(rows[0].action.id).toBe(nodes[1]);
    }
    const old = publicTotals(v)[0].total;
    v.players[0].goods!.gem = 4;
    expect(publicTotals(v)[0].total).toBe(old + 1);
    expect(harvestGoods(v)!(nodes[1])).toBe(0);
  });
});
