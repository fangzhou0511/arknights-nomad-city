import { expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import { compareExtraActions } from "../packages/rules/src/bot-extra-action.ts";

function setup() {
  const s = createGame(
    [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
    {
      seed: 18,
      expansion: true,
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-ivan"],
    },
  );
  Object.assign(s, {
    phase: "actions",
    round: 6,
    lap: 1,
    mainDone: false,
    mainRemaining: 1,
    active: 0,
    first: 0,
    parallel: null,
    queue: [],
    decision: null,
  });
  for (const p of s.players) p.oripathy!.entrepreneur = "martin";
  s.players[0].selected = "tinman";
  s.players[0].wallet.cash = 7;
  s.players[0].discard = ["mountain"];
  return s;
}
function rank(s: ReturnType<typeof setup>, incomplete = false) {
  const v = projectView(s, "a");
  const rows = v.actions
    .filter((a) => a.command.type === "role" && a.command.mode?.includes("-"))
    .map((action, index) => ({ action, index, score: index === 0 ? 80 : 60 }));
  expect(rows).toHaveLength(2);
  compareExtraActions(s, v, rows, (w) =>
    incomplete
      ? null
      : chooseBotAction(w, {
          difficulty: "normal",
          persona: "balanced",
          insight: true,
        }),
  );
  return rows;
}
it("先手有权连续使用两面，先收回弃牌补齐 12 金券再执行策略", () => {
  const s = setup(),
    copy = structuredClone(s);
  const a = rank(s);
  expect(a[0].action.command.mode).toBe("tactic-strategy");
  expect(a.map((r) => r.score)).toEqual([80, 60]);
  expect(s).toEqual(copy);
  copy.operativeDeck.reverse();
  copy.players[1].hand.reverse();
  expect(rank(copy)).toEqual(a);
});
it("动作未走完时不按半段收益颠倒顺序", () => {
  const s = setup();
  expect(rank(s, true)[0].action.command.mode).toBe("strategy-tactic");
});
it("没有可移动的影响力时，不为单纯多一次移动而颠倒顺序", () => {
  const s = setup();
  s.players[0].selected = "o-flow-a";
  expect(rank(s)[0].action.command.mode).toBe("strategy-tactic");
});
