import { expect, it } from "vitest";
import { compareDilemmas } from "../packages/rules/src/bot-native-dilemma.ts";
import {
  synergyPlan,
  synergyTrial,
} from "../packages/rules/src/bot-synergy.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

function table(round = 7) {
  const s = createGame(
    ["a", "b"].map((id) => ({ id, name: id })),
    {
      seed: 42,
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-mizuki"],
    },
  );
  Object.assign(s, {
    phase: "select",
    round,
    active: 0,
    first: 0,
    queue: [],
    parallel: null,
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-mizuki";
  a.city = "A-01";
  b.city = "B-01";
  if (round !== 1) {
    a.oripathy!.dilemmas = [
      { round: 1, side: "B", marker: false, used: false },
    ];
    a.instructions = {
      1: { owners: [], resources: [], spent: [], facilities: [], roles: [] },
    };
  }
  s.sites["A-01"].resource = "rock";
  s.sites["A-01"].amount = 1;
  s.decision = {
    title: "测试",
    playerId: "a",
    kind: "test",
    options: [
      { id: "go", label: "开始", steps: [{ kind: "o:dilemma", actor: "a" }] },
    ],
  };
  return applyCommand(s, "a", { type: "choose", optionId: "go" });
}
const choose = (v: PlayerView) =>
  chooseBotAction(v, {
    persona: "balanced",
    difficulty: "hard",
    insight: true,
  });
function run(s: GameState) {
  const v = projectView(s, "a");
  const rows = v.actions.map((action, index) => ({
    action,
    index,
    score: action.id === "A" ? 0.1 : 0,
  }));
  compareDilemmas(s, v, rows, choose);
  return rows;
}
it("收存只有在后续技能能凑齐支出且留有落点时才计入前期规划", () => {
  const s = table(1);
  const plan = () => synergyPlan(projectView(s, "a"))?.opportunity("B");
  expect(plan()).toBe(2);
  expect(run(s)[0].action.id).toBe("B");
  s.rules = { dilemmas: [1, 3, 5, 8] };
  expect(plan()).toBe(1);
  s.rules = { dilemmas: [1, 3, 5, 0] };
  expect(plan()).toBe(0);
  expect(run(s)[0].action.id).toBe("A");
  s.rules = {};
  for (const site of Object.values(s.sites)) site.slots.fill("b");
  expect(plan()).toBe(0);
});
it("没有既存影响力时靠回合钩子集中落子，依法停靠并收存移除的标记", () => {
  const s = table(),
    before = structuredClone(s);
  const action = projectView(s, "a").actions.find((a) => a.id === "B")!;
  const actions: string[] = [];
  const result = synergyTrial(s, "a", action, (v) => {
    actions.push(v.decision!.kind);
    return choose(v);
  });
  expect(actions.filter((k) => k === "place")).toHaveLength(3);
  expect(actions).toContain("fan-land");
  expect(result?.players[0].city).toBe("A-01");
  expect(
    result?.players[0].instructions?.[1].owners.length,
  ).toBeGreaterThanOrEqual(2);
  expect(s).toEqual(before);
});
it("连锁可兑现时也比较两面的实际得分，已有足够区控时保留另一面", () => {
  const s = table();
  expect(run(s)[0].action.id).toBe("B");
  s.players[0].instructions![1].owners = ["a", "a"];
  s.players[1].city = "A-03";
  for (const id of Object.keys(s.sites)) {
    if (id.endsWith("-01") || ["R-1", "R-2", "B-1", "A-02"].includes(id))
      s.sites[id].slots[0] = "a";
  }
  const action = projectView(s, "a").actions.find((a) => a.id === "B")!;
  expect(synergyTrial(s, "a", action, choose)?.players[0].city).toBe("A-01");
  const rows = run(s);
  expect(rows[0].action.id).toBe("A");
  expect(rows[0].score).toBeGreaterThan(0.1);
});
it("不使用他人暗牌、真实牌序或随机种子，无法完成停靠时回退", () => {
  const s = table();
  const rows = run(s);
  s.players[1].hand.reverse();
  s.operativeDeck.reverse();
  s.facilityDeck.reverse();
  s.randomState++;
  expect(run(s)).toEqual(rows);
  for (const site of Object.values(s.sites)) site.slots.fill("b");
  const action = projectView(s, "a").actions.find((a) => a.id === "B")!;
  expect(synergyTrial(s, "a", action, choose)).toBeUndefined();
  expect(run(s)[0].action.id).toBe("A");
});
