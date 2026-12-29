import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { rankBotActions, type BotStyle } from "../packages/rules/src/bot.ts";
import type { PlayerView } from "../packages/rules/src/types.ts";

function choice(kind: string, labels: Record<string, string>, count = 2) {
  const game = createGame(
    Array.from({ length: count }, (_, i) => ({
      id: "p" + i,
      name: "玩家" + i,
    })),
    { expansion: true, oripathy: true, expert: true, seed: 401 },
  );
  const view = projectView(game, "p0");
  view.round = 8;
  view.phase = "cleanup";
  view.players[0].wallet = {
    rock: 0,
    ore: 0,
    iron: 0,
    cash: 0,
    prime: 0,
    score: 0,
  };
  view.actions = Object.entries(labels).map(([id, label]) => ({
    id,
    label,
    group: "choice",
    command: { type: "choose", optionId: id },
    ...(kind === "harvest" && id !== "done" ? { target: id } : {}),
  }));
  view.decision = {
    kind,
    title: "选择资源 · 剩 1 个",
    playerId: view.me,
    options: view.actions.map(({ id, label }) => ({ id, label })),
  };
  return view;
}
function rank(
  view: PlayerView,
  difficulty: BotStyle["difficulty"] = "normal",
  persona: BotStyle["persona"] = "balanced",
) {
  return rankBotActions(view, {
    difficulty,
    persona,
    insight: difficulty !== "beginner",
  });
}
function pick(view: PlayerView, difficulty: BotStyle["difficulty"] = "normal") {
  return rank(view, difficulty)[0].action.id;
}
function expert(view: PlayerView, who: string, round: number) {
  const state = view.players[0].oripathy!;
  state.entrepreneur = who;
  state.dilemmas = [{ round, side: "A", used: false, marker: false }];
}

describe("普通与困难的资源换分", () => {
  it("开局仍看用途，末轮补足差一个的整分，新手和简单保留原选择", () => {
    const view = choice("allocate", { iron: "异铁", rock: "源岩" });
    view.players[0].wallet.rock = 8;
    view.round = 1;
    expect(pick(view)).toBe("iron");
    view.round = 8;
    expect(pick(view)).toBe("rock");
    expect(pick(view, "hard")).toBe("rock");
    expect(pick(view, "easy")).toBe("iron");
    expect(pick(view, "beginner")).toBe("iron");
  });
  it("两次可分配时优先凑满一档，数量最少时按一次获得四个算", () => {
    const view = choice("allocate", { iron: "异铁", rock: "源岩" });
    view.players[0].wallet.rock = 7;
    expect(pick(view)).toBe("iron");
    view.decision!.title = "选择资源 · 剩 2 个";
    expect(pick(view)).toBe("rock");
    const least = choice("least", { iron: "异铁", rock: "源岩" });
    least.rules = { rates: { rock: 4 } };
    expect(pick(least)).toBe("rock");
  });
  it("剧本缩短回合并改变换分比例时，包含金券和不计分资源", () => {
    const view = choice("commercial", { iron: "1 异铁", cash: "4 金券" });
    view.rules = { rounds: 5, rates: { cash: 4, iron: 0 } };
    view.round = 5;
    view.players[0].wallet.iron = 5;
    expect(pick(view)).toBe("cash");
  });
  it("保罗7A按人数换分，源石不再凑分", () => {
    for (const [n, cash] of [
      [2, 21],
      [3, 26],
    ]) {
      const view = choice("commercial", { ore: "1 源石", cash: "4 金券" }, n);
      view.players[0].wallet.ore = 7;
      view.players[0].wallet.cash = cash;
      expect(pick(view)).toBe("ore");
      expert(view, "paul", 7);
      expect(pick(view)).toBe("cash");
    }
  });
  it("马丁3A已叠建的设施计入异铁，支付时不拆掉一整分", () => {
    const view = choice("pay-basic", { iron: "异铁", rock: "源岩" });
    expert(view, "martin", 3);
    const me = view.players[0];
    me.wallet.iron = 5;
    me.wallet.rock = 9;
    expect(pick(view)).toBe("iron");
    me.built["0"] = {
      cardId: "industrial",
      used: false,
      layers: [{ cardId: "power", used: false }],
    };
    expect(pick(view)).toBe("rock");
  });
  it("剧本关闭至纯源石的常规计分时，拓荒7A仍每四个多一分", () => {
    const view = choice("harvest", { p: "p", r: "r", done: "完成采集" });
    view.rules = { rates: { prime: 0, rock: 1 } };
    view.sites.p = { slots: [], resource: "prime", amount: 1 };
    view.sites.r = { slots: [], resource: "rock", amount: 1 };
    view.players[0].wallet.prime = 3;
    expect(pick(view)).toBe("r");
    expert(view, "pioneer", 7);
    expect(pick(view)).toBe("p");
  });
  it("采集先加已选点，路费只计新增部分，企业流没有重复门槛奖励", () => {
    const view = choice("harvest", { a: "a", b: "b", done: "完成采集" });
    view.phase = "harvest";
    view.players[0].wallet.rock = 7;
    view.players[0].wallet.cash = 12;
    view.rules = { rates: { cash: 10 } };
    view.sites.a = { slots: [], resource: "rock", amount: 1 };
    view.sites.b = { slots: [], resource: "prime", amount: 1 };
    view.sites.selected = { slots: [], resource: "rock", amount: 1 };
    view.decision!.map = { selected: ["selected"], roads: [], free: false };
    for (const o of view.decision!.options)
      o.preview = {
        tolls: [
          { road: "R", amount: o.id === "b" ? 4 : 2, recipients: ["p1"] },
        ],
      };
    expect(pick(view)).toBe("a");
    expect(rank(view, "normal", "company")[0].score).toBeCloseTo(
      rank(view)[0].score,
    );
    view.decision!.map.selected = [];
    expect(pick(view)).toBe("b");
  });
  it("补贴只读冒号后的实际付款，不再重复收钱", () => {
    const view = choice("o:build-payment", {
      a: "照常支付：1 异铁",
      b: "1 金券替代 1 异铁：0 异铁、1 金券",
    });
    view.players[0].wallet.iron = 6;
    view.players[0].wallet.cash = 3;
    expect(pick(view)).toBe("b");
  });
  it.each([
    "build-payment",
    "o:investment",
    "o:basic-payment",
    "composite-payment",
  ])("%s 比较整笔支付后的分数", (kind) => {
    const view = choice(kind, { a: "2 源岩", b: "2 异铁" });
    view.players[0].wallet.rock = 9;
    view.players[0].wallet.iron = 5;
    expect(pick(view)).toBe("b");
  });
  it("建设只调整支付部分，保留同一设施的基础得分", () => {
    const view = choice("build", {
      "trade@1:1:resources": "商业 · 1 源岩、1 异铁",
      "trade@1:1:cash": "商业 · 6 金券",
    });
    view.players[0].wallet.rock = 9;
    view.players[0].wallet.iron = 2;
    view.players[0].wallet.cash = 6;
    expect(pick(view)).toBe("trade@1:1:cash");
    view.rules = { rates: { cash: 3 } };
    expect(pick(view)).toBe("trade@1:1:resources");
  });
});
