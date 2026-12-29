import { describe, expect, it } from "vitest";
import { planBotTurn } from "../packages/rules/src/bot.ts";
import { closingAction } from "../packages/rules/src/bot-endgame.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { GameState, Step } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function cleanup() {
  const g = createGame(seats(2), { seed: 11, oripathy: true, expert: true });
  g.phase = "cleanup";
  g.round = 8;
  g.queue = [{ kind: "next-round", actor: "a" }];
  g.decision = {
    kind: "o:entrepreneur-cleanup",
    playerId: "a",
    title: "企业家收尾",
    options: [
      { id: "done", label: "完成企业家收尾", steps: [] },
      { id: "other", label: "发动", steps: [] },
    ],
  };
  return g;
}

function paul() {
  const g = cleanup();
  const e = g.players[0].oripathy!;
  e.entrepreneur = "paul";
  e.gangSlots = ["A-01:0", "B-01:0"];
  for (const id of ["A-01", "B-01"]) {
    g.sites[id].slots[0] = "a";
    g.sites[id].resource = "rock";
    g.sites[id].amount = 1;
  }
  g.decision!.options[1] = {
    id: "gang",
    label: "收获",
    steps: [{ kind: "o:gang-harvest", actor: "a" }],
  };
  return g;
}

function pick(
  g: GameState,
  difficulty: "normal" | "hard" | "easy" | "beginner" = "normal",
) {
  return planBotTurn(
    projectView(g, "a"),
    { persona: "balanced", difficulty },
    undefined,
    "final",
    g,
  ).action?.command.optionId;
}

const gain = (actor: string, reward: Record<string, number>): Step => ({
  kind: "gain",
  actor,
  data: { reward },
});

describe("末轮收尾", () => {
  it.each(["normal", "hard"] as const)(
    "%s 两个点都丢区且不够换分时保留标记",
    (difficulty) => {
      const g = paul();
      const before = structuredClone(g);
      expect(pick(g, difficulty)).toBe("done");
      expect(g).toEqual(before);
    },
  );
  it("先决定发动，再从全部合法点里选出能获胜的那个", () => {
    const g = paul();
    g.players[0].city = "B-01";
    g.sites["B-01"].resource = "prime";
    const done = applyCommand(g, "a", { type: "choose", optionId: "done" });
    g.players[1].wallet.score = done.finalScores.find(
      (p) => p.playerId === "a",
    )!.total;
    g.players[1].wallet.cash = 1;
    expect(pick(g)).toBe("gang");
    const site = applyCommand(g, "a", { type: "choose", optionId: "gang" });
    expect(pick(site, "hard")).toBe("B-01:0");
    expect(
      applyCommand(site, "a", { type: "choose", optionId: "B-01:0" }).winners,
    ).toEqual(["a"]);
  });
  it("同分按本局判定，优先获胜而非单看自己的分数", () => {
    const g = cleanup();
    g.players[1].wallet.cash = 1;
    g.decision!.options[0].steps = [gain("a", { cash: 2 })];
    g.decision!.options[1].steps = [
      gain("a", { score: 2 }),
      gain("b", { score: 2 }),
    ];
    expect(pick(g)).toBe("done");
    g.rules = { tieBreak: ["prime"] };
    expect(pick(g)).toBe("other");
  });
  it("暗牌、牌库顺序和随机状态不改变选择，简单和新手沿用原逻辑", () => {
    const g = cleanup();
    g.decision!.options[0].steps = [gain("a", { score: 1 })];
    g.players[1].hand = ["texas", "closure"];
    g.players[1].selected = "elysium";
    g.players[1].revealed = false;
    const other = structuredClone(g);
    other.randomState = 1234;
    other.players[1].hand = ["elysium", "closure"];
    other.players[1].selected = "texas";
    other.operativeDeck.reverse();
    other.facilityDeck.reverse();
    expect(projectView(other, "a")).toEqual(projectView(g, "a"));
    expect(pick(g)).toBe("done");
    expect(pick(other)).toBe("done");
    for (const difficulty of ["easy", "beginner"] as const) {
      const usual = planBotTurn(
        projectView(g, "a"),
        { persona: "balanced", difficulty },
        undefined,
        "final",
      );
      expect(pick(g, difficulty)).toBe(usual.action?.command.optionId);
    }
  });
  it("不把推演中无法结算的选项当作失败，也不截断大列表", () => {
    const g = cleanup();
    g.decision!.options[1].steps = [
      { kind: "remove-at", actor: "a", data: { slot: "A-01:0" } },
    ];
    expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
    g.decision!.options = Array.from({ length: 65 }, (_, i) => ({
      id: String(i),
      label: String(i),
      steps: [gain("a", { score: i })],
    }));
    expect(closingAction(g, projectView(g, "a"))).toBeUndefined();
  });
  it("未到末轮、对手待选或将掷骰子时不比较未完成分支", () => {
    const g = cleanup();
    const action = () => closingAction(g, projectView(g, "a"));
    g.round = 6;
    expect(action()).toBeUndefined();
    g.rules = { rounds: 6 };
    expect(action()).toBeDefined();
    g.players[1].oripathy!.entrepreneur = "pioneer";
    g.players[1].oripathy!.markers = 3;
    g.decision!.options[1].steps = [
      { kind: "o:entrepreneur-cleanup", actor: "b" },
    ];
    expect(action()).toBeUndefined();
    g.players[0].oripathy!.entrepreneur = "thiago";
    g.decision!.options[1].steps = [{ kind: "o:investment-roll", actor: "a" }];
    expect(action()).toBeUndefined();
  });
});
