import { it, expect } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import { adjustMarkerStock } from "../packages/rules/src/bot-marker-stock.ts";
import type { GameState } from "../packages/rules/src/types.ts";

function start(
  owners = ["b", "b", "a", "a"],
  stock = 0,
  step = "fan:entrepreneur-mizuki:cleanup",
) {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      seed: 14,
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-mizuki"],
    },
  );
  Object.assign(s, {
    phase: "cleanup",
    round: 8,
    first: 0,
    active: 0,
    queue: [],
    parallel: null,
    decision: null,
  });
  const p = s.players[0];
  p.oripathy!.entrepreneur = "fan-mizuki";
  p.oripathy!.dilemmas = [{ round: 1, side: "B", used: false, marker: false }];
  p.instructions = {
    1: { owners, spent: [], facilities: [], resources: [], roles: [] },
  };
  for (const v of s.players) v.city = null;
  s.sites["A-01"].resource = "rock";
  s.sites["A-01"].slots = ["b", null];
  s.sites["B-01"].resource = "iron";
  s.sites["B-01"].slots = ["a", null];
  p.tokenLimit += stock - projectView(s, "a").players[0].availableMarkers;
  s.decision = {
    kind: "test",
    title: "结算",
    playerId: "a",
    options: [
      {
        id: "go",
        label: "开始",
        steps: [{ kind: step, actor: "a", data: {} }],
      },
    ],
  };
  return pick(s, "go");
}
function pick(s: GameState, optionId: string) {
  return applyCommand(s, "a", { type: "choose", optionId });
}
function best(s: GameState, difficulty: "normal" | "hard" = "normal") {
  return chooseBotAction(projectView(s, "a"), {
    difficulty,
    persona: "balanced",
    insight: true,
  })!.command.optionId!;
}
const stock = (s: GameState) => projectView(s, "a").players[0].availableMarkers;
it("零库存四枚起手，归还一枚自己的并腾出对手位置，替换收存后再放置", () => {
  for (const difficulty of ["normal", "hard"] as const) {
    let s = pick(start(), "replace");
    for (const id of ["a", "b", "b"]) {
      expect(stock(s)).toBe(0);
      expect(best(s, difficulty)).toBe(id);
      s = pick(s, id);
    }
    expect(stock(s)).toBe(1);
    s = pick(s, "A-01:0");
    expect(best(s, difficulty)).toBe("keep");
    s = pick(s, "keep");
    expect(stock(s)).toBe(0);
    expect(s.players[0].instructions![1].owners).toEqual(["a", "b"]);
    s = pick(s, "place");
    for (const id of ["a", "b"]) {
      expect(best(s, difficulty)).toBe(id);
      s = pick(s, id);
    }
    expect(s.decision?.kind).toBe("place");
    expect(stock(s)).toBe(1);
    s = pick(s, "A-01:1");
    expect(s.sites["A-01"].slots).toEqual(["a", "a"]);
    expect(stock(s)).toBe(0);
  }
});
it("有供应时先退满额的对手，第二枚按剩余数量重新判断", () => {
  let s = pick(start(["a", "b", "b", "c", "c"], 1), "replace");
  expect(best(s)).toBe("b");
  s = pick(s, "b");
  expect(best(s)).toBe("c");
});
it("替换自己的最后一枚时不收存，避免无法补放", () => {
  const s = pick(start([], 0, "replace"), "B-01:0");
  expect(stock(s)).toBe(1);
  expect(best(s)).toBe("skip");
  expect(pick(s, "skip").sites["B-01"].slots[0]).toBe("a");
  expect(pick(s, "keep").sites["B-01"].slots[0]).toBe(null);
});
it("不依赖菜单顺序，歧义菜单和其他选择沿用原分数", () => {
  const s = pick(start(), "place");
  const v = projectView(s, "a");
  v.actions.reverse();
  const before = structuredClone(v);
  const base = v.actions.map(() => 0);
  adjustMarkerStock(v, base);
  expect(v.actions[base.indexOf(Math.max(...base))].command.optionId).toBe("a");
  expect(v).toEqual(before);
  v.actions[0].label = "未知";
  const old = [1, 2];
  adjustMarkerStock(v, old);
  expect(old).toEqual([1, 2]);
});
