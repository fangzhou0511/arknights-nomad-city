import { describe, expect, it, vi } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  counterChoices,
  counterTargets,
  deniedIncome,
} from "../packages/rules/src/bot-counterplay.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import { mainOpportunity } from "../packages/rules/src/bot-opportunity.ts";
import { defaultValues } from "../packages/rules/src/bot-enterprise.ts";
import { DEFAULT_WEIGHTS } from "../packages/rules/src/bot-weights.ts";
import {
  lookahead,
  searchOptions,
} from "../packages/rules/src/bot-lookahead.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function board(n = 2) {
  const s = createGame(seats(n), { seed: 11 });
  Object.assign(s, {
    phase: "actions",
    round: 6,
    lap: 1,
    first: 0,
    active: 0,
    mainDone: true,
    mainRemaining: 0,
    parallel: null,
    queue: [],
  });
  s.players[0].city = "A-01";
  s.players[1].city = "B-01";
  s.sites["F-1"].slots[0] = "b";
  return s;
}
function ask(s: GameState, kind = "place") {
  s.decision = {
    playerId: "a",
    kind: "optional",
    title: "选择",
    options: [
      {
        id: "go",
        label: "发动",
        steps: [{ kind, actor: "a", data: { count: 1 } }],
      },
    ],
  };
  return applyCommand(s, "a", { type: "choose", optionId: "go" });
}
function rows(v: PlayerView) {
  return ["D-1:0", "D-2:0", "A-1:0", "F-2:0"].map((id, index) => ({
    action: v.actions.find((a) => a.id === id)!,
    index,
    score: 3 - index,
  }));
}
describe("根据公开优势选择反制目标", () => {
  it("与额外角色比较主行动时，同样计入打掉对手独占四分的收益", () => {
    const s = board();
    s.rules = { ...s.rules, ties: "none" };
    const view = projectView(ask(s), "a");
    view.actions = [
      {
        id: "deploy",
        label: "部署",
        group: "main",
        command: { type: "main", action: "deploy" },
      },
    ];
    view.influencePlacements = [
      { target: "F-2", optionId: "F-2:0", label: "F-2" },
    ];
    const price = defaultValues();
    const worth = (immediate: boolean) =>
      mainOpportunity(view, s, [32], DEFAULT_WEIGHTS, price, () => 0, immediate)
        ?.worth;
    expect(worth(false)).toBe(0);
    expect(worth(true)).toBe(4 * price.score);
  });
  it("同区被城市阻挡的替换只计移除，交换候选顺序也不串用区控收益", () => {
    const s = board();
    s.players[1].city = "F-01";
    s.sites["F-01"].resource = "prime";
    s.sites["F-01"].slots[0] = "b";
    s.players[0].city = "F-02";
    s.rules = { ...s.rules, ties: "none" };
    const v = projectView(ask(s, "replace"), "a");
    for (const actions of [v.actions, [...v.actions].reverse()]) {
      const targets = counterTargets({ ...v, actions });
      expect(targets?.get("F-1:0")?.loss).toBe(4);
      expect(targets?.has("F-01:0")).toBe(false);
    }
  });
  it("确实能打掉四分区才优先争夺，分数来自别处就不盲目争区", () => {
    const s = board();
    const v = projectView(ask(s), "a");
    const ranked = rows(v);
    expect(counterTargets(v)?.get("F-2:0")?.loss).toBe(4);
    counterChoices(v, ranked);
    expect(ranked[0].action.id).toBe("F-2:0");
    s.sites["F-3"].slots[0] = "b";
    expect(counterTargets(projectView(ask(s), "a"))).toBeUndefined();
    s.sites["F-3"].slots[0] = null;
    s.sites["E-1"].slots[0] = "a";
    s.players[1].wallet.score += 20;
    expect(counterTargets(projectView(ask(s), "a"))).toBeUndefined();
  });
  it("困难保留首选和宽度，在真实推演中比较占领三分区与阻止对手拿四分", () => {
    const s = ask(board());
    const v = projectView(s, "a");
    const before = structuredClone(s);
    const report = vi.fn();
    const ranked = rows(v);
    const pick = (deadline: number) =>
      lookahead(
        s,
        v,
        ranked,
        { persona: "balanced", difficulty: "hard", insight: true },
        chooseBotAction,
        7,
        { ...searchOptions(v), width: 2, response: false },
        1,
        deadline,
        report,
      );
    expect(pick(0)).toEqual(ranked[0].action);
    expect(pick(Infinity)?.id).toBe("F-2:0");
    expect(report).toHaveBeenLastCalledWith(
      expect.objectContaining({ candidates: 2, samples: 3, target: 3 }),
    );
    expect(s).toEqual(before);
  });
  it.each(["remove", "replace"])(
    "%s 只计算确实断掉的后续供给，保留城市和其他标记时不算",
    (kind) => {
      const s = board();
      Object.assign(s.sites["A-02"], {
        resource: "prime",
        amount: 2,
        slots: ["b", null],
      });
      const loss = () =>
        counterTargets(projectView(ask(s, kind), "a"))?.get("A-02:0");
      const target = loss();
      expect(target?.income).toBeGreaterThan(0);
      expect(deniedIncome(s, target)).toBe(0);
      const removed = structuredClone(s);
      removed.sites["A-02"].slots[0] = null;
      expect(deniedIncome(removed, target)).toBe(target?.income);
      s.sites["A-02"].slots[1] = "b";
      expect(loss()).toBeUndefined();
      s.sites["A-02"].slots[1] = null;
      s.players[1].city = "A-02";
      expect(loss()).toMatchObject({ income: 0, loss: 3 });
      s.players[1].city = "B-01";
      s.rules = { harvests: 0 };
      expect(loss()).toBeUndefined();
    },
  );
  it("多人只针对公开总分最强的对手，改变暗牌和随机种子不会改变威胁", () => {
    const s = board(3);
    s.players[2].wallet.score += 30;
    const v = projectView(ask(s), "a");
    expect(counterTargets(v)).toBeUndefined();
    s.players[1].wallet.score += 50;
    const result = counterTargets(projectView(ask(s), "a"));
    expect(result?.get("F-2:0")?.rival).toBe("b");
    s.players[1].hand.reverse();
    s.randomState = 40;
    s.facilityDeck.reverse();
    expect(counterTargets(projectView(ask(s), "a"))).toEqual(result);
  });
});
