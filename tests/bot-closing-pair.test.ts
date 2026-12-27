import { expect, it } from "vitest";
import { closingPairs } from "../packages/rules/src/bot-closing-pair.ts";
import { compareClosingReplies } from "../packages/rules/src/bot-closing-reply.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { expertStep } from "../packages/rules/src/fan/index.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function board(round = 7, lap = 2) {
  const s = createGame(seats(2), {
    seed: 11,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-caster-agent"],
  });
  Object.assign(s, {
    phase: "actions",
    round,
    lap,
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
  p.oripathy!.entrepreneur = "fan-caster-agent";
  p.oripathy!.dilemmas = [{ round: 7, side: "A", used: false, marker: false }];
  p.removed = ["fan-hat-1", "fan-hat-3"];
  return applyCommand(s, "a", { type: "main", action: "deploy" });
}
const pick = (s: GameState, id: string, optionId: string) =>
  applyCommand(s, id, { type: "choose", optionId });
const lead = (s: GameState) =>
  scoreGame(s).reduce((n, x) => n + (x.playerId === "b" ? 1 : -1) * x.total, 0);
function settlement(s: GameState) {
  const t = pick(s, "a", "F-2:0");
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
  return pick(pick(t, "b", "go"), "b", "fan-hat-2");
}
function resolved(s: GameState, slot: string, take: string) {
  let t = pick(pick(s, "b", slot), "b", take);
  if (t.decision?.kind === "fan-intel") t = pick(t, "b", "0");
  if (t.decision) t = pick(t, "b", "skip");
  expect(t.decision).toBeNull();
  return t;
}
it("先拿三分区再移除四分区对手，比先抢四分区再移除更好", () => {
  const s = settlement(board());
  const pairs = closingPairs(s, "b", getLegalActions(s, "b"));
  expect(pairs.map((p) => p.same)).toContain(true);
  expect(pairs[0]).toMatchObject({
    same: false,
    remove: "F-2:0",
    place: { id: "A-1:0" },
  });
  const same = pairs.find((p) => p.same)!;
  expect(lead(pick(s, "b", same.place.id))).toBeGreaterThan(
    lead(pick(s, "b", pairs[0].place.id)),
  );
  expect(lead(resolved(s, pairs[0].place.id, pairs[0].remove)) - lead(s)).toBe(
    7,
  );
  expect(lead(resolved(s, same.place.id, same.remove)) - lead(s)).toBe(4);
});
it("同区可从落后翻成领先时也保留同区组合，重复位置不会挤满候选", () => {
  const b = board();
  b.sites["F-1"].slots[0] = null;
  b.sites["F-3"].slots = [null, null];
  const s = settlement(b);
  const pairs = closingPairs(s, "b", getLegalActions(s, "b"));
  expect(pairs.length).toBeLessThanOrEqual(3);
  expect(pairs[0].same).toBe(true);
  expect(lead(resolved(s, pairs[0].place.id, pairs[0].remove)) - lead(s)).toBe(
    8,
  );
  expect(pairs.some((p) => !p.same)).toBe(true);
  expect(
    closingPairs({ ...s, queue: [] }, "b", getLegalActions(s, "b")),
  ).toEqual([]);
});
function choose(s: GameState, difficulty: "normal" | "hard") {
  const v = projectView(s, "a");
  const rows = ["F-2:0", "A-1:0"].map((id, index) => ({
    index,
    score: 2 - index,
    action: v.actions.find((a) => a.id === id)!,
  }));
  compareClosingReplies(s, v, rows, (w) => w.actions[0], difficulty);
  return rows[0].action.id;
}
it.each(["normal", "hard"] as const)(
  "%s 倒数第二轮提前防守，先手被改写时重算一手反击",
  (difficulty) => {
    const s = board(7, 1);
    const before = structuredClone(s);
    expect(choose(s, difficulty)).toBe("A-1:0");
    expect(s).toEqual(before);
    s.players[1].hand.reverse();
    s.operativeDeck.reverse();
    s.randomState++;
    expect(choose(s, difficulty)).toBe("A-1:0");
    s.firstOverride = 1;
    expect(choose(s, difficulty)).toBe("F-2:0");
    expect(choose(board(8, 2), difficulty)).toBe("A-1:0");
  },
);
it("对手没有库存可放时不能虚构双技能，提前防守只作用在公开能力上", () => {
  const s = board(7, 1);
  s.players[1].tokenLimit -= projectView(s, "b").players[1].availableMarkers;
  const t = settlement(s);
  expect(t.decision?.kind).not.toBe("place");
  expect(closingPairs(t, "b", getLegalActions(t, "b"))).toEqual([]);
  const b = board(7, 1);
  b.players[1].oripathy!.dilemmas[0].side = "B";
  expect(choose(b, "normal")).toBe("F-2:0");
  expect(choose(board(6, 1), "hard")).toBe("F-2:0");
});
