import { describe, expect, it } from "vitest";
import {
  install,
  start,
  until,
  move,
  random,
} from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";
import {
  applyCommand,
  projectView,
  scoreGame,
  simulateBotCommand,
  simulateBotStep,
} from "../packages/rules/src/engine.ts";
import { placementSafety } from "../packages/rules/src/bot-plans.ts";
import {
  teamEffect,
  teamSimulationAllowed,
  publicTotals,
} from "../packages/rules/src/bot-teams.ts";
import { objective } from "../packages/rules/src/bot-goals.ts";
import { evaluate } from "../packages/rules/src/bot-lookahead.ts";
import { planBotTurn } from "../packages/rules/src/bot.ts";

const bonus = {
  name: "互助",
  text: "达标",
  points: 9,
  when: "me.prime >= 2 || (me.iron >= 2 && me.basicTotal >= 5)",
};
const teams = {
  count: 1,
  goal: {
    when: "all(players,p => p.total >= 22) && sum(players,p => p.total) >= 54",
    text: "共同目标",
  },
};

describe("工坊分支与保分", () => {
  it("只取最近的缺口，双路径同时达成只发一份", () => {
    const g = start(2, install({ teams, scores: [bonus] }), MODES.基础);
    const w = g.players[0].wallet;
    Object.assign(w, { iron: 1, rock: 3, ore: 0, prime: 0 });
    expect(teamSimulationAllowed(g)).toBe(true);
    expect(objective(g, w)).toEqual({ earned: 0, potential: 4.5 });
    w.iron++;
    expect(objective(g, w)).toEqual({ earned: 9, potential: 0 });
    w.prime = 2;
    expect(objective(g, w)).toEqual({ earned: 9, potential: 0 });
    expect(scoreGame(g)[0].script).toEqual({ 互助: 9 });
    expect(objective(g, w, { iron: -1, prime: -1 })).toEqual({
      earned: 0,
      potential: 4.5,
    });
  });
  it("任一替代路线包含私有或未支持的条件时整体回退", () => {
    for (const when of [
      "me.prime >= 2 || me.selected == null",
      "(me.prime >= 2 || me.iron >= 2) && me.cash >= 1",
    ]) {
      const g = start(
        2,
        install({ teams, scores: [{ ...bonus, when }] }),
        MODES.基础,
      );
      expect(teamSimulationAllowed(g)).toBe(false);
      expect(objective(g, g.players[0].wallet)).toEqual({
        earned: 0,
        potential: 0,
      });
    }
  });
  it.each(["normal", "hard"] as const)(
    "%s 保留全队恰好达标的分数，拒绝用实分买未完成的奖励",
    (difficulty) => {
      const cards = install({
        teams,
        scores: [bonus],
        actions: [
          {
            id: "tradeoff",
            timing: "quick",
            label: "合作测试",
            text: "合作测试",
            limit: 1,
            per: "game",
            do: [
              {
                do: "choose",
                title: "保留选择",
                options: [
                  {
                    label: "投资",
                    then: [
                      { do: "pay", res: { score: 1 } },
                      { do: "gain", res: { iron: 1 } },
                    ],
                  },
                  { label: "保留", then: [{ do: "gain", res: { cash: 1 } }] },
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
      const before = applyCommand(
        g,
        id,
        projectView(g, id).actions.find((a) => a.label.includes("合作测试"))!
          .command,
      );
      for (const p of before.players)
        Object.assign(p.wallet, {
          score: 0,
          cash: 0,
          iron: 0,
          ore: 0,
          rock: 3,
          prime: 0,
        });
      for (const row of publicTotals(projectView(before, id)))
        before.players.find((p) => p.id === row.playerId)!.wallet.score =
          27 - row.total;
      const view = projectView(before, id);
      const after = applyCommand(
        before,
        id,
        view.actions.find((a) => a.label.includes("投资"))!.command,
      );
      expect(evaluate(before, id)).toBe(0);
      expect(evaluate(after, id)).toBeLessThan(0);
      expect(teamEffect(view, projectView(after, id))).toBeLessThan(0);
      expect(
        planBotTurn(
          view,
          { difficulty, persona: "balanced" },
          undefined,
          "hold",
          before,
        ).action?.label,
      ).toContain("保留");
    },
  );
});

function middle() {
  const s = start(2, install({ rules: { rounds: 6 } }), MODES.基础);
  const v = projectView(s, "a");
  v.phase = "actions";
  v.round = 4;
  v.active = 0;
  v.first = 0;
  v.lap = 2;
  v.decision = { kind: "place", playerId: "a", title: "放置", options: [] };
  const road = v.board.roads[0];
  const row = v.regionStandings!.find((r) => r.region === road.region)!;
  row.winner = "a";
  row.points = 3;
  row.players[0].total = 2;
  row.players[1].total = 1;
  v.players[1].availableMarkers = 3;
  for (const site of row.sites) v.sites[site].slots = [];
  v.sites[road.id].publicRoad = false;
  const value = () => placementSafety(v, row.region, road.id);
  return { v, road, row, value };
}
describe("仅短局中盘的防守机会", () => {
  it("封住最后一格优先于垫厚一枚，争平仍可封位", () => {
    const { v, road, row, value } = middle();
    v.sites[road.id].slots = [null, null, null];
    const pad = value();
    expect(pad).toBeGreaterThan(0);
    v.lap = 1;
    expect(value()).toBe(0);
    v.players[1].availableMarkers = 1;
    expect(value()).toBe(pad);
    v.sites[road.id].slots = [null];
    expect(value()).toBeGreaterThan(pad);
    row.winner = null;
    row.points = 0;
    row.players[0].total = 1;
    expect(value()).toBe(0);
    row.winner = "b";
    row.points = 3;
    row.players[0].total = 0;
    expect(value()).toBeGreaterThan(0);
    v.players[1].availableMarkers = 0;
    expect(value()).toBe(0);
  });
  it("没有剩余回合内行动、公共道路和末轮不加分", () => {
    const { v, road, value } = middle();
    v.sites[road.id].slots = [null];
    v.first = 1;
    expect(value()).toBe(0);
    v.first = 0;
    v.sites[road.id].publicRoad = true;
    expect(value()).toBe(0);
    v.sites[road.id].publicRoad = false;
    v.round = 6;
    expect(value()).toBe(0);
  });
  it("相邻可移城时下调封位价值", () => {
    const { v, road, row, value } = middle();
    v.sites[road.id].slots = [null];
    const [a, b] = road.nodes;
    row.sites = [road.id, b];
    v.sites[b].slots = [];
    v.players[0].city = null;
    v.players[1].city = a;
    v.round = 5;
    v.board.nodes.find((n) => n.id === b)!.tier = "green";
    v.players[1].wallet.ore = 0;
    const closed = value();
    expect(closed).toBeGreaterThan(0);
    v.players[1].wallet.ore = 10;
    expect(value()).toBe(closed / 2);
  });
});

describe("单步试算隔离", () => {
  it("拒绝篡改菜单和额外字段，不写入原局", () => {
    const g = start(2, undefined, MODES.基础);
    const [id, cmd] = move(g, random(22));
    const invalid = { ...cmd, extra: true };
    expect(() => simulateBotCommand(g, id, invalid)).toThrow();
    const saved = structuredClone(g);
    expect(
      simulateBotStep(g, id, (v) => {
        v.board.roads[0].nodes.length = 0;
        v.players[0].wallet.score = 999;
        v.actions[0].command = { type: "choose", optionId: "forged" };
        return v.actions[0].command;
      }),
    ).toBeUndefined();
    expect(
      simulateBotStep(g, id, (v) => ({ ...v.actions[0].command, extra: true })),
    ).toBeUndefined();
    expect(g).toEqual(saved);
  });
  it("与逐条提交相同，含不同操作者、并行选择及队列", () => {
    let g = start(2, undefined, MODES.基础);
    const roll = random(71);
    let parallel = false;
    for (let n = 0; n < 100; n++) {
      const [id, cmd] = move(g, roll);
      const next = applyCommand(g, id, cmd);
      const trial = simulateBotStep(g, id, (v) => {
        expect(v).toEqual(projectView(g, id));
        return cmd;
      });
      expect(trial).toEqual(next);
      const branch = simulateBotCommand(g, id, cmd);
      expect(branch).toEqual(next);
      branch.players[0].wallet.score = 999;
      expect(g.players[0].wallet.score).not.toBe(999);
      parallel ||= !!g.parallel;
      g = next;
    }
    expect(parallel).toBe(true);
  });
});
