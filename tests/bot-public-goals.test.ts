import { describe, it, expect } from "vitest";
import { install, start, until } from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";
import {
  applyCommand,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { scriptOf } from "../packages/rules/src/fan/script.ts";
import {
  teamLead,
  publicTotals,
  teamSimulationAllowed,
} from "../packages/rules/src/bot-teams.ts";
import { objective, objectiveChange } from "../packages/rules/src/bot-goals.ts";
import {
  publicBonuses,
  publicGoal,
} from "../packages/rules/src/mods/public-goals.ts";
import { planBotTurn, rankBotActions } from "../packages/rules/src/bot.ts";
import { shortDuel } from "../packages/rules/src/bot-pace.ts";
import { regionGain } from "../packages/rules/src/bot-plans.ts";
import { evaluate } from "../packages/rules/src/bot-lookahead.ts";

const row = { name: "储备", text: "奖励", when: "me.prime >= 3", points: 10 };
const teams = {
  count: 1,
  goal: {
    when: "all(players,p => p.total >= 22) && sum(players, q => q.total) >= 58",
    text: "共同目标",
  },
};
describe("公开目标与条件计分", () => {
  it("合作达标时，同一分同时补个人和团队的缺口", () => {
    const g = start(2, install({ teams }), MODES.基础);
    expect(scriptOf(g)?.teams?.goal).toMatchObject({
      minimumTotal: 22,
      combinedTotal: 58,
    });
    const lead = (a: number, b: number) =>
      teamLead(g, "a", [
        { playerId: "a", total: a },
        { playerId: "b", total: b },
      ]);
    expect(lead(20, 36)).toBe(-2);
    expect(lead(20, 40)).toBe(-2);
    expect(lead(22, 36)).toBe(0);
    expect(lead(22, 22)).toBe(-14);
    expect(publicGoal("sum(players, 人 => 人.total) >= 60")).toEqual({
      combinedTotal: 60,
    });
  });
  it("复合条件只要一项含秘密、跨玩家或动态分值，就不开放试算", () => {
    for (const when of [
      teams.goal.when + " && me.selected == null",
      "sum(players,p => me.total) >= 5",
      "all(players,p => p.total >= 2) || true",
    ])
      expect(publicGoal(when)).toBeUndefined();
    for (const scores of [
      [
        row,
        { ...row, name: "未知", when: "me.cash >= 2 && me.selected == null" },
      ],
      [row, row],
      [{ ...row, points: "me.cash" }],
      [{ ...row, when: "me.prime >= 3 || true" }],
    ])
      expect(publicBonuses({ scores })).toBeUndefined();
    expect(
      publicBonuses({
        scores: [row],
        goods: [{ id: "gem", name: row.name, rate: 2 }],
      }),
    ).toBeUndefined();
    const g = start(
      2,
      install({ teams, scores: [{ ...row, points: "me.cash" }] }),
      MODES.基础,
    );
    expect(teamSimulationAllowed(g)).toBe(false);
  });
  it("基础资源与单项重合，进度不重复，真实计分和公开分一致", () => {
    const g = start(
      2,
      install({
        scores: [
          {
            ...row,
            points: "10",
            when: "me.iron >= 2 && (me.basicTotal >= 4)",
          },
        ],
      }),
      MODES.基础,
    );
    const w = g.players[0].wallet;
    Object.assign(w, { iron: 1, rock: 1, ore: 1 });
    expect(objective(g, w)).toEqual({ earned: 0, potential: 5 });
    w.iron++;
    expect(objective(g, w)).toEqual({ earned: 10, potential: 0 });
    const totals = scoreGame(g);
    expect(totals[0].script).toEqual({ 储备: 10 });
    expect(publicTotals(projectView(g, "a")).map((x) => x.total)).toEqual(
      totals.map((x) => x.total),
    );
    // 对手还差四份资源，未到末轮时仍有机会达标。
    expect(objective(g, g.players[1].wallet).potential).toBe(2);
    expect(evaluate(g, "a")).toBe(totals[0].total - totals[1].total - 2);
    g.round = 8;
    expect(evaluate(g, "a")).toBe(totals[0].total - totals[1].total);
  });
  it("待采集资源与路费按整笔算，最后一轮没有虚分", () => {
    const g = start(
      2,
      install({
        rules: { rounds: 4 },
        scores: [{ ...row, when: "me.iron >= 3 && me.cash >= 1" }],
      }),
      MODES.基础,
    );
    g.round = 4;
    const w = g.players[0].wallet;
    Object.assign(w, { iron: 1, cash: 2 });
    expect(objective(g, w).potential).toBe(0);
    const change = objectiveChange(projectView(g, "a"), { iron: 1, cash: -1 })!;
    expect(change({ iron: 1 })).toBe(10);
    expect(change({ iron: 1, cash: -1 })).toBe(0);
  });
  it("出售资源不能忽略失去已达标奖励的代价", () => {
    const g = start(2, install({ scores: [row] }), MODES.基础);
    g.players[0].wallet.prime = 3;
    g.decision = {
      playerId: "a",
      kind: "sell",
      title: "出售",
      trade: { prime: { sell: 3, price: 15, buy: false } },
      options: [
        { id: "prime:1", label: "出售", steps: [] },
        { id: "done", label: "完成", steps: [] },
      ],
    };
    const picks = rankBotActions(projectView(g, "a"), {
      persona: "balanced",
      difficulty: "normal",
      insight: true,
    });
    expect(picks[0].action.id).toBe("done");
    expect(picks[1].score).toBeLessThan(0);
  });
  it.each(["normal", "hard"] as const)(
    "%s 能从零开始资助，下轮继续，达到门槛后停止",
    (difficulty) => {
      const cards = install({
        rules: { rounds: 4 },
        teams: {
          count: 1,
          goal: { when: "sum(players, p => p.total) >= 100", text: "共同目标" },
        },
        scores: [row],
        actions: [
          {
            id: "fund",
            label: "补助",
            timing: "quick",
            text: "补助",
            do: [
              {
                do: "choose",
                title: "分配",
                options: [
                  { label: "领取", then: [{ do: "gain", res: { score: 1 } }] },
                  {
                    each: "teammates",
                    as: "mate",
                    label: "资助",
                    then: [{ do: "gain", who: "mate", res: { prime: 1 } }],
                  },
                ],
              },
            ],
          },
        ],
      });
      const g = until(
        start(2, cards, MODES.基础),
        (s) => s.phase === "actions" && !s.decision,
      );
      const id = g.players[g.active].id;
      const fund = projectView(g, id).actions.find((a) =>
        a.label.includes("补助"),
      )!;
      const next = applyCommand(g, id, fund.command);
      const mate = next.players.find((p) => p.id !== id)!;
      for (const n of [0, 1, 2, 3]) {
        mate.wallet.prime = n;
        next.round = n + 1;
        const pick = planBotTurn(
          projectView(next, id),
          { difficulty, persona: "balanced" },
          undefined,
          "fund",
          next,
        ).action!;
        expect(pick.label).toContain(n === 3 ? "领取" : "资助");
      }
    },
  );
  it("固定短局平区可阻止对方得分，八轮、赛点和合作不套用", () => {
    const g = start(2, install({ rules: { rounds: 6 } }), MODES.基础);
    const road = g.board.roads[0];
    g.sites[road.id].slots[0] = "b";
    const view = projectView(g, "a");
    expect(shortDuel(view)).toBe(true);
    const r = view.regionStandings!.find((r) => r.region === road.region)!;
    expect(r.winner).toBe("b");
    expect(regionGain(view, r.region, 1)).toBe(r.points);
    expect(regionGain(view, r.region, 1, false)).toBe(0);
    for (const scenario of [
      { rules: { rounds: 8 } },
      { teams, rules: { rounds: 4 } },
      { end: { when: "any(players,p => p.score >= 1)", text: "达标" } },
    ]) {
      const s = start(2, install(scenario), MODES.基础);
      s.players[0].wallet.score = 2;
      expect(shortDuel(projectView(s, "a"))).toBe(false);
    }
  });
});
