import { describe, expect, it } from "vitest";
import { applyCommand, projectView } from "../packages/rules/src/engine.ts";
import { rankBotActions, planBotTurn } from "../packages/rules/src/bot.ts";
import { compareScripts } from "../packages/rules/src/bot-adaptive.ts";
import { expert, table } from "./fixtures/pack-table.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";

function choose(then: Block[]) {
  const { g, me } = table(
    expert({}, [
      {
        do: "choose",
        title: "分配",
        options: [
          {
            id: "first",
            label: "甲",
            then: [{ do: "gain", res: { cash: 1 } }],
          },
          { id: "second", label: "乙", then },
        ],
      },
    ]),
  );
  const action = projectView(g, me).actions.find((a) => a.label === "试一下")!;
  const state = applyCommand(g, me, action.command);
  const view = projectView(state, me);
  return { state, view, me };
}
describe("规则试走接入决策", () => {
  it("不靠文案，比较支付后的分支收益，实局只执行一次", () => {
    const { state, view, me } = choose([
      { do: "gain", res: { cash: 3 } },
      { do: "pay", res: { cash: 3 } },
      { do: "repeat", times: 2, body: [{ do: "gain", res: { score: 2 } }] },
    ]);
    const before = structuredClone(state);
    const seat = (game: typeof state) => game.players.find((p) => p.id === me)!;
    const rank = rankBotActions(view, {
      persona: "balanced",
      difficulty: "normal",
      insight: true,
    });
    expect(rank[0].action.id).toBe("first");
    compareScripts(state, view, rank, () => null);
    expect(rank[0].action.id).toBe("second");
    const ai = planBotTurn(
      view,
      { persona: "balanced", difficulty: "normal" },
      undefined,
      "test",
      state,
    );
    expect(ai.action?.id).toBe("second");
    expect(state).toEqual(before);
    const next = applyCommand(state, me, ai.action!.command);
    expect(seat(next).wallet.cash).toBe(seat(state).wallet.cash);
    expect(seat(next).wallet.score).toBe(seat(state).wallet.score + 4);
  });
  it("任一分支未结算完成时整组保留原排序和原分数", () => {
    const { state, view } = choose([
      { do: "gain", res: { score: 20 } },
      { do: "place" },
    ]);
    const rank = rankBotActions(view, {
      persona: "balanced",
      difficulty: "normal",
      insight: true,
    });
    const before = structuredClone(rank);
    compareScripts(state, view, rank, () => null);
    expect(rank).toEqual(before);
  });
});
