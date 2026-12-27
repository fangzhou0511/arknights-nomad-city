import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { expertStep } from "../packages/rules/src/fan/index.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function setup(round: number, who = "caster-agent") {
  const g = createGame(
    ["a", "b", "c", "d"].map((id) => ({ id, name: id })),
    {
      expansion: true,
      expert: true,
      oripathy: true,
      seed: 4039627,
      fanCards: ["entrepreneur-" + who],
    },
  );
  g.queue = [];
  g.decision = null;
  g.phase = "actions";
  g.active = 0;
  g.round = round;
  const p = g.players[0];
  const e = p.oripathy!;
  e.entrepreneur = "fan-" + who;
  function face(round: number, side: "A" | "B") {
    e.dilemmas.push({ round, side, marker: true, used: false });
  }
  function ask(name: string) {
    const steps =
      name === "o:dilemma"
        ? [{ actor: p.id, kind: name }]
        : expertStep(p, name, {});
    g.decision = {
      kind: "test",
      title: "test",
      playerId: p.id,
      options: [{ id: "go", label: "go", steps }],
    };
    return applyCommand(g, p.id, { type: "choose", optionId: "go" });
  }
  return { g, p, e, face, ask };
}

function ranked(g: GameState, difficulty: "normal" | "hard" = "hard") {
  return rankBotActions(projectView(g, "a"), {
    persona: "balanced",
    insight: true,
    difficulty,
  });
}
const pick = (g: GameState, difficulty: "normal" | "hard" = "hard") =>
  ranked(g, difficulty)[0].action.command.optionId;
const choose = (g: GameState, optionId: string) =>
  applyCommand(g, "a", { type: "choose", optionId });

describe("困难同人局", () => {
  it("第七轮即使帽子在弃牌区也能退役，结算实际两项收益", () => {
    const { p, e, face, ask } = setup(7);
    face(3, "A");
    face(7, "A");
    e.markers = 1;
    p.discard.push("fan-hat-1");
    const s = ask("cleanup");
    expect(pick(s, "normal")).toBe("skip");
    expect(pick(s)).toBe("fan-hat-1");
    let next = choose(s, "fan-hat-1");
    expect(next.players[0].wallet.cash).toBe(p.wallet.cash + 10);
    for (let i = 0; i < 3; i++) next = choose(next, "iron");
    expect(next.players[0].wallet.iron).toBe(p.wallet.iron + 3);
    expect(next.players[0].removed).toContain("fan-hat-1");
  });

  it("末轮五情报能补齐两个资源档，优先拿两分而非直接换一分", () => {
    const { p, e, face, ask } = setup(8);
    face(3, "B");
    e.markers = 5;
    Object.assign(p.wallet, { rock: 0, ore: 7, iron: 5 });
    const s = ask("cleanup");
    expect(pick(s, "normal")).toBe("convert");
    let next = s;
    for (let i = 0; i < 2; i++) {
      expect(pick(next)).toBe("basic");
      next = choose(next, "basic");
      next = choose(next, pick(next)!);
    }
    const points = (g: GameState) => scoreGame(g)[0].total;
    expect(points(next) - points(s)).toBe(2);
    expect(points(choose(s, "convert")) - points(s)).toBe(1);
  });

  it("末轮分清士兵换至纯与水手得分，采用剧本资源汇率", () => {
    const { g, e, face, ask } = setup(8);
    face(3, "A");
    e.markers = 5;
    g.rules = { ...g.rules, rates: { prime: 0, cash: 3 } };
    const s = ask("cleanup");
    expect(pick(s)).toBe("cash");
    expect(scoreGame(choose(s, "cash"))[0].total - scoreGame(s)[0].total).toBe(
      1,
    );
  });

  it("预言依据公开资源和市场判断建设，匿名手牌不影响判断", () => {
    const { g, ask } = setup(5);
    g.market = ["administration"];
    for (const v of g.players.slice(1)) v.wallet.cash = 100;
    const s = ask("predict");
    expect(pick(s, "normal")).toBe("deploy");
    expect(pick(s)).toBe("build");
    s.players[1].hand = [];
    expect(pick(s)).toBe("build");
  });

  it("不阻止推演用零散情报补充金券，同时保留整组情报", () => {
    const { g, p, e, face } = setup(6);
    face(3, "A");
    p.wallet.cash = 0;
    e.markers = 6;
    const exchange = (d: "normal" | "hard") =>
      ranked(g, d).find((x) => x.action.id === "expert:exchange")!.score;
    expect(exchange("normal")).toBeLessThan(-50);
    expect(exchange("hard")).toBeGreaterThan(-50);
    e.markers = 5;
    expect(exchange("hard")).toBeLessThan(-50);
  });

  it("艾玛第七轮可先把一家普通企业升满，再计算珠璧联合得分", () => {
    const { g, p, ask } = setup(7, "emma");
    p.exclusiveCompany = "rhodes";
    p.enterprise = { rhodes: 2, bank: 4 };
    g.activeEnterprises = ["rhodes", "bank"];
    p.built = { "1": { cardId: "administration", used: false } };
    const s = ask("o:dilemma");
    expect(pick(s)).toBe("A");
    const upgrade = choose(s, "A");
    expect(pick(upgrade)).toBe("bank");
    const next = choose(upgrade, "bank");
    expect(scoreGame(next)[0].expert!["珠璧联合"]).toBe(2);
  });
});
