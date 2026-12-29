import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { blueprintScore } from "../packages/rules/src/bot-martin.ts";
import {
  BLUEPRINT_TITLES,
  type BlueprintMode,
} from "../packages/rules/src/oripathy-data.ts";

function decision(mode: BlueprintMode, ids: string[]) {
  const state = createGame(
    [
      { id: "m", name: "马丁" },
      { id: "p", name: "对手" },
    ],
    { seed: 31, expansion: true, oripathy: true, expert: true },
  );
  const view = projectView(state, "m");
  view.phase = "actions";
  view.round = 6;
  view.mainDone = true;
  view.market = [...new Set(ids.map((id) => id.split("|")[0]))];
  const [me, rival] = view.players;
  me.oripathy!.entrepreneur = "martin";
  me.oripathy!.blueprint = [...new Set(ids.map((id) => id.split("|")[1]))];
  me.oripathy!.dilemmas = [{ round: 5, side: "A", used: false, marker: true }];
  me.wallet = { rock: 0, ore: 0, iron: 0, prime: 0, cash: 40, score: 0 };
  rival.wallet = { ...me.wallet, cash: 0 };
  view.decision = {
    kind: mode === "swap" ? "o:blueprint-swap" : "o:blueprint-stack",
    title: BLUEPRINT_TITLES[mode],
    playerId: view.me,
    options: ids.map((id) => ({ id, label: id })),
  };
  view.actions = ids.map((id) => ({
    id,
    label: id,
    group: "choice",
    command: { type: "choose", optionId: id },
  }));
  return view;
}

describe("马丁的建设图纸", () => {
  const take = "industrial@0|quarry-yellow@0";
  const show = "quarry-yellow@1|industrial@1";
  it("仅 5B 把收进私有区的设施当成可以直接建设，且留出 2 金券", () => {
    const view = decision("swap", [take, show]);
    expect(rankBotActions(view)[0].action.id).toBe(show);
    view.players[0].oripathy!.dilemmas[0].side = "B";
    expect(rankBotActions(view)[0].action.id).toBe(take);
    view.players[0].wallet.cash = 24;
    expect(rankBotActions(view)[0].action.id).toBe(show);
  });
  it("盖上方时优先自己能抢建的高分牌，主行动用完后考虑对手", () => {
    const view = decision("above", [take, show]);
    view.players[1].wallet.cash = 40;
    expect(rankBotActions(view)[0].action.id).toBe(take);
    view.mainDone = false;
    expect(rankBotActions(view)[0].action.id).toBe(show);
  });
  it("垫下方不会让供应顶牌消失", () => {
    const a = decision("below", [take]);
    const other = "power@0|quarry-yellow@0";
    const b = decision("below", [other]);
    expect(blueprintScore(a, take)).toBe(blueprintScore(b, other));
    const top = decision("above", [take]);
    expect(blueprintScore(top, take)).toBeLessThan(blueprintScore(a, take)!);
  });
  it("副本只占一个推演名额，反序结果相同，有不同底牌的供应分开算", () => {
    const view = decision("swap", [
      take,
      "industrial@1|quarry-yellow@0",
      "industrial@1|quarry-yellow@1",
      show,
    ]);
    const eligible = () =>
      rankBotActions(view)
        .filter((a) => a.score > -50)
        .map((a) => a.action.id);
    expect(eligible()).toEqual([show, take]);
    view.actions.reverse();
    expect(eligible()).toEqual([show, take]);
    view.oripathy!.marketUnder["industrial@1"] = ["power@1"];
    expect(eligible()).toHaveLength(3);
  });
  it("简单档和其他企业家保留原选择", () => {
    const view = decision("swap", [take, show]);
    expect(
      rankBotActions(view, {
        persona: "balanced",
        insight: true,
        difficulty: "easy",
      })[0].action.id,
    ).toBe(take);
    view.players[0].oripathy!.entrepreneur = "paul";
    expect(blueprintScore(view, take)).toBeUndefined();
    expect(rankBotActions(view)[0].action.id).toBe(take);
  });
});
