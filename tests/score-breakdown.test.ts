import { describe, expect, it } from "vitest";
import { scoreChanges, scoreGroups } from "../apps/web/src/score-breakdown.ts";
import type { GameEvent, PlayerView } from "../packages/rules/src/types.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";

const wallet = (score: number) => ({
  rock: 0,
  ore: 0,
  iron: 0,
  prime: 0,
  cash: 0,
  score,
});
function view(entries: [string | null, string, number?][]) {
  const log: GameEvent[] = entries.map(([actor, text, score], i) => ({
    seq: i + 1,
    round: 3,
    actor,
    text,
    phase: "actions",
    ...(score === undefined ? {} : { wallets: { me: wallet(score) } }),
  }));
  return {
    log,
    players: [
      { id: "me", name: "fang" },
      { id: "op", name: "人机企业家 3" },
    ],
  } as unknown as PlayerView;
}

describe("分数组成", () => {
  it("把城建开拓区扣分记到样式行动", () => {
    const start = createGame(
      [
        { id: "me", name: "甲" },
        { id: "op", name: "乙" },
      ],
      { seed: 7, expansion: true },
    );
    start.phase = "actions";
    start.queue = [];
    start.decision = null;
    start.players[0].city = "B-01";
    start.players[0].claims = [
      { patternId: "city-expansion", cooldown: 0, uses: 2 },
    ];
    start.patterns = ["city-expansion"];
    const after = applyCommand(start, "me", {
      type: "special",
      patternId: "city-expansion",
    });
    expect(scoreChanges(projectView(after, "me"), "me")).toContainEqual({
      round: 1,
      delta: -1,
      group: "样式行动",
      source: "样式行动 城建开拓区",
    });
  });
  it("按日志里的余额变化逐条记下得分和扣分，并写明来源", () => {
    const v = view([
      ["me", "使用 山 · 策略后计谋"],
      ["me", "A-2 改造为公路"],
      ["me", "获得 1 分数", 1],
      ["me", "获得 1 分数", 2],
      ["me", "支付 2 源岩、1 源石"],
      ["me", "建设 简陋工程营，获得 -1 分", 1],
      ["op", "使用 山 · 策略"],
      ["op", "D-1 改造为公路"],
      ["me", "获得 1 分数", 2],
      ["me", "第 5 回合 · 保罗·蒂尔曼的抉择 → A 方案 · 取得资金"],
      ["me", "获得 1 至纯源石、15 金券、-2 分数", 0],
      ["me", "宣告 物资中继站，获得 2 分", 2],
    ]);
    const changes = scoreChanges(v, "me");
    expect(changes.map((c) => [c.delta, c.source])).toEqual([
      [1, "角色 山"],
      [1, "角色 山"],
      [-1, "建设 简陋工程营"],
      [1, "人机企业家 3 把 D-1 改为公路，补偿被移除的影响力"],
      [-2, "第 3 回合抉择 A 方案"],
      [2, "宣告 物资中继站"],
    ]);
    const groups = scoreGroups(changes);
    expect(groups[0]).toMatchObject({ group: "角色", gain: 2, net: 2 });
    expect(groups.find((g) => g.group === "企业家抉择")).toMatchObject({
      loss: -2,
    });
    expect(changes.reduce((n, c) => n + c.delta, 0)).toBe(2);
  });
});
