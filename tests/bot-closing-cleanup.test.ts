import { expect, it } from "vitest";
import { compareClosingReplies } from "../packages/rules/src/bot-closing-reply.ts";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { expertStep } from "../packages/rules/src/fan/index.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function last(owners: string[] = ["a", "b"]) {
  const s = createGame(seats(2), {
    seed: 12,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-mizuki", "role-224"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 8,
    lap: 2,
    first: 1,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
  });
  const open = ["A-1", "F-1", "F-2", "F-3"];
  for (const road of s.board.roads)
    if (!open.includes(road.id)) s.sites[road.id].publicRoad = true;
  for (const id of open) s.sites[id].slots = [null];
  s.sites["F-1"].slots[0] = "b";
  const p = s.players[1];
  p.oripathy!.entrepreneur = "fan-mizuki";
  p.oripathy!.dilemmas = [{ round: 1, side: "B", used: false, marker: false }];
  p.instructions = {
    1: { owners, spent: [], roles: [], resources: [], facilities: [] },
  };
  return applyCommand(s, "a", { type: "main", action: "deploy" });
}

function best(s: GameState, difficulty: "normal" | "hard" = "normal") {
  const v = projectView(s, "a");
  const rows = ["F-2:0", "A-1:0"].map((id, index) => ({
    action: v.actions.find((a) => a.id === id)!,
    score: 2 - index,
    index,
  }));
  compareClosingReplies(s, v, rows, (v) => v.actions[0], difficulty);
  return rows[0].action.id;
}
const pick = (s: GameState, id: string, optionId: string) =>
  applyCommand(s, id, { type: "choose", optionId });
function cashOut(s: GameState, slot: string) {
  const t = pick(s, "a", slot);
  t.phase = "cleanup";
  t.decision = {
    kind: "test",
    playerId: "b",
    title: "收尾",
    options: [
      {
        id: "go",
        label: "开始",
        steps: expertStep(t.players[1], "cleanup", {}),
      },
    ],
  };
  let result = pick(t, "b", "go");
  for (const id of ["place", "b", "a", "F-3:0"]) result = pick(result, "b", id);
  expect(result.sites["F-3"].slots[0]).toBe("b");
  return scoreGame(result).reduce(
    (n, r) => n + (r.playerId === "a" ? 1 : -1) * r.total,
    0,
  );
}
function exhaust(s: GameState) {
  s.players[1].tokenLimit -= projectView(s, "b").players[1].availableMarkers;
  expect(projectView(s, "b").players[1].availableMarkers).toBe(0);
}
it.each(["normal", "hard"] as const)(
  "%s 后手看见收尾归还自己的标记能再放，避开立即会被夺回的四分区",
  (difficulty) => {
    const s = last();
    exhaust(s);
    const before = structuredClone(s);
    expect(best(s, difficulty)).toBe("A-1:0");
    expect(s).toEqual(before);
    expect(cashOut(s, "A-1:0")).toBeGreaterThan(cashOut(s, "F-2:0"));
  },
);
it("归还全是别人的标记不能补放，库存不足也不虚构反制", () => {
  const s = last(["a", "a"]);
  exhaust(s);
  expect(best(s)).toBe("F-2:0");
  expect(best(last(["b"]))).toBe("F-2:0");
});
it("收尾持续牌也走真实退役与可用额度判定，不按手牌和牌堆次序推测", () => {
  const s = last([]);
  const p = s.players[1];
  p.oripathy!.entrepreneur = "pioneer";
  p.oripathy!.dilemmas = [];
  p.persistent = [{ roleId: "fan-executor-alter", markers: 2, stash: [] }];
  expect(best(s, "hard")).toBe("A-1:0");
  p.hand.reverse();
  s.operativeDeck.reverse();
  s.facilityDeck.reverse();
  s.randomState++;
  expect(best(s, "hard")).toBe("A-1:0");
  p.persistent[0].markers = 1;
  expect(best(s, "hard")).toBe("F-2:0");
});
