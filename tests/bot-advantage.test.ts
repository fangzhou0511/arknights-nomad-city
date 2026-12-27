import { expect, it } from "vitest";
import {
  entrepreneurPlan,
  planAdvantages,
  roleCosts,
} from "../packages/rules/src/bot-advantage.ts";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { planBotTurn } from "../packages/rules/src/bot.ts";
import { seats } from "./fixtures/table-rules.ts";

function opening() {
  const s = createGame(seats(3), {
    seed: 18,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "select",
    round: 1,
    active: 0,
    first: 0,
    parallel: null,
    queue: [],
  });
  const a = s.players[0];
  a.oripathy!.entrepreneur = "fan-ivan";
  for (const p of s.players) p.revelation = { count: 0 };
  a.revelation!.supply = 13;
  s.decision = {
    playerId: "a",
    kind: "o:dilemma",
    title: "选择",
    options: ["A", "B"].map((id) => ({ id, label: id, steps: [] })),
  };
  return s;
}
it("从公开费用读取首次与任意角色门槛，不固定标记数量", () => {
  expect(roleCosts("支付 2 个发动初始角色或 6 个发动任意角色")).toEqual({
    minimum: 2,
    unrestricted: 6,
  });
});
it.each(["normal", "hard"] as const)(
  "%s 均衡型也在开局预估企业家的特派和互惠机会，选面后更新",
  (difficulty) => {
    const s = opening();
    const view = projectView(s, "a");
    const { memory } = planBotTurn(
      view,
      { difficulty, persona: "balanced" },
      undefined,
      "a",
    );
    const p = memory.advantages!;
    expect(p.minimum).toBe(3);
    expect(p.unrestricted).toBe(4);
    expect(p.faces.filter((f) => f.issue).map((f) => f.issue)).toEqual([1, 2]);
    expect(p.faces.some((f) => f.invite)).toBe(true);
    expect(p.faces.some((f) => f.extra && f.recruit)).toBe(true);
    expect(entrepreneurPlan(view, p)).toBe(p);
    s.players[0].oripathy!.dilemmas.push({
      round: 1,
      side: "B",
      marker: false,
      used: false,
    });
    const v = projectView(s, "a");
    const fresh = entrepreneurPlan(v, p)!;
    expect(fresh.faces.filter((f) => f.issue).map((f) => f.issue)).toEqual([2]);
    expect(JSON.parse(JSON.stringify(fresh))).toEqual(entrepreneurPlan(v));
  },
);
it("优先补齐可发动的标记，已经够用、技能封锁及收官时不为囤积额外加分", () => {
  const s = opening();
  s.players[0].oripathy!.dilemmas.push({
    round: 1,
    side: "B",
    marker: false,
    used: false,
  });
  s.players[1].revelation!.count = 2;
  s.players[2].revelation!.count = 4;
  s.decision = {
    playerId: "a",
    kind: "fan-revelation",
    title: "分配",
    options: ["b", "c"].map((id) => ({ id, label: id, steps: [] })),
  };
  const bonus = () => {
    const v = projectView(s, "a");
    v.players[1].handCount = 2;
    v.players[2].handCount = 2;
    const b = [0, 0];
    planAdvantages(v, b, 7);
    return b;
  };
  expect(bonus()[0]).toBeGreaterThan(0);
  expect(bonus()[1]).toBe(0);
  s.players[1].oripathy!.turnBlocked = true;
  expect(bonus()).toEqual([0, 0]);
  s.players[1].oripathy!.turnBlocked = false;
  s.round = 8;
  expect(bonus()).toEqual([0, 0]);
});
it("额外盖牌只计可支付的机会，免许可风险只计有能力发动的对手", () => {
  const s = opening();
  s.round = 7;
  s.players[0].hand = ["elysium", "liskarm"];
  const bonus = (own: number, rival: number, blocked = false) => {
    s.players[0].revelation!.count = own;
    s.players[0].revelation!.supply = 13 - own - rival;
    s.players[1].revelation!.count = rival;
    const v = projectView(s, "a");
    v.players[1].handCount = 2;
    v.players[1].oripathy!.turnBlocked = blocked;
    const b = [0, 0];
    planAdvantages(v, b, 7);
    return b;
  };
  expect(bonus(2, 2)).toEqual([0, 0]);
  expect(bonus(3, 3)).toEqual([7, -7]);
  expect(bonus(6, 3, true)).toEqual([14, 0]);
  expect(bonus(9, 3)).toEqual([14, -7]);
});
it("稳定收益受剩余回合和成本限制，不能靠一次性投入把高风险当成确定分", () => {
  const v = projectView(opening(), "a");
  const p = entrepreneurPlan(v)!;
  const f = {
    ...p.faces[0],
    invite: false,
    issue: 0,
    extra: false,
    recruit: false,
    passive: 1,
    cost: 1,
  };
  const bonus = () => {
    const b = [0, 0];
    planAdvantages(v, b, 7, { ...p, faces: [f] });
    return b[0];
  };
  expect(bonus()).toBe(14);
  v.round = 8;
  f.slot = 8;
  expect(bonus()).toBe(0);
});
