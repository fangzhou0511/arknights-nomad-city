import { describe, it, expect } from "vitest";
import {
  createGame,
  projectView,
  applyCommand,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import {
  developmentScore,
  defaultValues,
  upgradeWorth,
} from "../packages/rules/src/bot-enterprise.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function board(levels: Record<string, number>, oripathy = false) {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    { expansion: true, oripathy, seed: 43 },
  );
  s.round = 7;
  s.phase = "actions";
  s.parallel = null;
  s.queue = [];
  s.activeEnterprises = Object.keys(levels);
  for (const p of s.players) {
    p.enterprise = { ...levels };
    p.wallet = { cash: 0, iron: 0, ore: 0, rock: 0, prime: 0, score: 3 };
    p.discard = [];
  }
  return s;
}
function pick(s: GameState, optionId: string) {
  return applyCommand(s, "a", { type: "choose", optionId });
}
function ask(
  s: GameState,
  kind = "trigger",
  data: Record<string, unknown> = {},
) {
  s.decision = {
    kind: "fixture",
    playerId: "a",
    title: "公司",
    options: [{ id: "go", label: "开始", steps: [{ kind, actor: "a", data }] }],
  };
  return pick(s, "go");
}
function best(
  s: GameState,
  difficulty: "normal" | "hard" | "easy" = "normal",
  persona: "balanced" | "company" = "balanced",
) {
  return rankBotActions(projectView(s, "a"), {
    difficulty,
    persona,
    insight: true,
  })[0].action.command.optionId!;
}

describe("普通、困难按企业发展与实际收益选特效", () => {
  it("银行从一级金券改选四级得分，简单档保持旧顺序", () => {
    const s = ask(board({ bank: 4 }));
    expect(best(s, "easy")).toBe("bank:1");
    expect(best(s)).toBe("bank:4");
    expect(best(s, "hard")).toBe("bank:4");
    const next = pick(s, best(s));
    expect(next.players[0].wallet.score).toBe(4);
    expect(next.decision?.kind).toBe("opponent");
    s.decision!.options.reverse();
    expect(best(s)).toBe("bank:4");
  });
  it("约翰老妈四级必须付得起费用，不能把未来收入当作现在的金券", () => {
    const s = ask(board({ mama: 4 }));
    s.players[0].wallet.cash = 4;
    expect(best(s)).toBe("mama:3");
    expect(best(s, "hard", "company")).toBe("mama:3");
    // At round seven, 20 cash from level two puts level four within reach
    // for a later trigger, but this trigger still cannot spend 25.
    s.players[0].wallet.cash = 24;
    expect(best(s)).toBe("mama:2");
    expect(pick(s, "mama:4").decision!.options.map((o) => o.id)).toEqual([
      "no",
    ]);
    s.players[0].wallet.cash = 25;
    expect(best(s)).toBe("mama:4");
    const end = pick(pick(s, best(s)), "yes");
    expect(end.players[0].wallet.cash).toBe(0);
    expect(end.players[0].wallet.score).toBe(6);
  });
  it("末轮仍有行动时保留金券铺垫，进入采集和收尾后放弃铺垫", () => {
    const s = ask(board({ mama: 4 }));
    s.players[0].wallet.cash = 24;
    s.round = 8;
    expect(best(s, "hard")).toBe("mama:2");
    s.phase = "harvest";
    expect(best(s, "hard")).toBe("mama:3");
    s.phase = "cleanup";
    expect(best(s)).toBe("mama:3");
    s.round = 7;
    expect(best(s)).toBe("mama:2");
  });
  it("艾玛7A当次升级已计入普通企业满级奖励，专属企业不加分", () => {
    const s = board({ bank: 4, heide: 4 }, true);
    const p = s.players[0];
    p.oripathy!.entrepreneur = "fan-emma";
    p.exclusiveCompany = "bank";
    const offered = ask(s, "o:dilemma-at", { round: 7, side: "A" });
    expect(offered.decision?.kind).toBe("upgrade");
    expect(best(offered)).toBe("bank");
    expect(best(offered, "hard")).toBe("heide");
    const ordinary = pick(offered, "heide");
    const exclusive = pick(offered, "bank");
    expect(scoreGame(ordinary)[0].total - scoreGame(exclusive)[0].total).toBe(
      1,
    );
    offered.players[0].oripathy!.dilemmas.at(-1)!.side = "B";
    expect(best(offered, "hard")).toBe("bank");
  });
  it("允许异客代付基础资源，并且不改变真实钱包或标记", () => {
    const s = ask(board({ heide: 4 }));
    const p = s.players[0];
    p.wallet.rock = 4;
    expect(best(s)).not.toBe("heide:4");
    p.persistent.push({ roleId: "passenger", markers: 2, stash: [] });
    const before = structuredClone(s);
    expect(best(s)).toBe("heide:4");
    expect(pick(s, best(s)).decision!.options.some((o) => o.id === "yes")).toBe(
      true,
    );
    expect(s).toEqual(before);
  });
  it("连升两级时按实际封顶和途经等级发奖", () => {
    const g = board({ raythean: 1, bank: 4 });
    const s = ask(g, "upgrade", { count: 2 });
    const v = projectView(s, "a");
    for (const o of v.decision!.options)
      expect(
        developmentScore(v, "upgrade", o.id, o.label, defaultValues()),
      ).toBe(upgradeWorth(v, o.id, defaultValues(), o.id === "bank" ? 1 : 2));
    expect(best(s)).toBe("bank");
    const after = pick(s, best(s));
    expect(after.players[0].enterprise.bank).toBe(5);
    expect(after.players[0].wallet.score).toBe(6);
  });
  it("全体升级时不把仅能帮对手的满级企业当作自身收益", () => {
    const s = board({ bank: 5, raythean: 1 });
    s.players[1].enterprise.bank = 4;
    const offered = ask(s, "upgrade", { all: true });
    expect(offered.decision!.options.map((o) => o.id)).toContain("bank");
    expect(best(offered)).toBe("raythean");
  });
  it("满级仍能用升并触发，罗德岛无其他可升企业或弃牌时不空触发", () => {
    const s = ask(board({ rhodes: 4, bank: 5 }), "upgrade-trigger");
    expect(best(s)).toBe("bank");
    const next = pick(s, "bank");
    expect(best(next)).toBe("bank:4");
    const recall = ask(board({ rhodes: 4 }));
    expect(best(recall)).toBe("rhodes:2");
  });
  it("借用对手企业时根据实际可支付效果选择", () => {
    const s = board({ mama: 0, bank: 0 }, true);
    s.players[1].enterprise.mama = 4;
    s.players[2].enterprise.bank = 4;
    const next = ask(s, "o:borrow-company");
    expect(best(next)).toBe("c:bank:4");
  });
  it("自制企业和企业选秀仍由原有策略处理", () => {
    const v = projectView(ask(board({ bank: 4 })), "a");
    expect(
      developmentScore(v, "trigger", "fan-test:1", "", defaultValues()),
    ).toBeUndefined();
    expect(
      developmentScore(v, "company-draft", "bank", "", defaultValues()),
    ).toBeUndefined();
  });
});
