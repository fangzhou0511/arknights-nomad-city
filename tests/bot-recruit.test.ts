import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import { compareRecruits } from "../packages/rules/src/bot-recruit.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function game(kind = "operative-draw") {
  const s = createGame(seats(2), {
    seed: 18,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "select",
    round: 5,
    active: 0,
    first: 0,
    parallel: null,
    queue: [],
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  a.oripathy!.dilemmas = [{ round: 1, side: "A", used: false, marker: false }];
  b.oripathy!.entrepreneur = "martin";
  a.revelation = { count: 3, supply: 8 };
  b.revelation = { count: 2 };
  const cards = ["passenger", "kaltsit", "w", "liskarm"];
  a.hand = kind === "operative-draw" ? ["elysium", "tinman"] : cards;
  const ids = kind === "operative-draw" ? ["score", ...cards] : cards;
  s.decision = {
    playerId: "a",
    title: "额外盖放一名角色",
    kind,
    private: true,
    options: ids.map((id) => ({ id, label: id, steps: [] })),
  };
  return s;
}
function values(s: GameState, view = projectView(s, "a")) {
  const rows = view.actions.map((action, index) => ({
    action,
    index,
    score: 0,
  }));
  compareRecruits(s, view, rows, (w) =>
    chooseBotAction(w, {
      difficulty: "hard",
      persona: "balanced",
      insight: true,
    }),
  );
  return Object.fromEntries(rows.map((r) => [r.action.id, r.score]));
}
describe("特派与额外角色的实际用途", () => {
  it("能争区的候选有换牌价值，保留直接得分选项和原局面", () => {
    const s = game(),
      copy = structuredClone(s);
    const result = values(s);
    expect(result.score).toBe(0);
    expect(result.w).toBeGreaterThan(0);
    expect(s).toEqual(copy);
    copy.operativeDeck.reverse();
    copy.players[1].hand.reverse();
    expect(values(copy)).toEqual(result);
  });
  it("额外盖放优先有用的牌，退役时反向保护同一张牌", () => {
    const cover = values(game("fan-role-pick"));
    const retire = values(game("operative-retire"));
    expect(cover.w).toBeGreaterThan(0);
    expect(retire.w).toBe(-cover.w);
  });
  it("没有额外发动能力或封锁角色时沿用原估值", () => {
    const s = game();
    s.roleBlocked = true;
    expect(Object.values(values(s)).every((n) => n === 0)).toBe(true);
    s.roleBlocked = false;
    s.players[0].oripathy!.dilemmas = [];
    expect(Object.values(values(s)).every((n) => n === 0)).toBe(true);
  });
  it("不试算过期或其他玩家的菜单", () => {
    const s = game(),
      view = projectView(s, "a");
    expect(view.actions.length).toBeGreaterThan(1);
    expect(
      Object.values(values(s, { ...view, revision: view.revision + 1 })).every(
        (n) => n === 0,
      ),
    ).toBe(true);
    s.decision!.playerId = "b";
    expect(Object.values(values(s, view)).every((n) => n === 0)).toBe(true);
  });
});
