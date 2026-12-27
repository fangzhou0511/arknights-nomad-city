import { expect, it } from "vitest";
import {
  closingPairs,
  independent,
} from "../packages/rules/src/bot-closing-pair.ts";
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

// F and E can be swung together. C alone can be reversed. A already has
// a two-marker cushion, so reinforcing A would leave both routes intact.
function board(lap: number) {
  const s = createGame(seats(2), {
    seed: 11,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-caster-agent"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 7,
    lap,
    first: 1,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
  });
  for (const road of s.board.roads)
    s.sites[road.id].publicRoad = !["A-1", "C-1", "C-2", "E-1", "F-1"].includes(
      road.id,
    );
  s.sites["A-1"].slots = ["a", "a", null];
  s.sites["E-1"].slots = ["a"];
  s.sites["F-1"].slots = [null];
  s.sites["C-1"].slots = ["a"];
  s.sites["C-2"].slots = [null];
  const p = s.players[1];
  p.oripathy!.entrepreneur = "fan-caster-agent";
  p.oripathy!.dilemmas = [{ round: 7, side: "A", used: false, marker: false }];
  p.removed = ["fan-hat-1", "fan-hat-3"];
  return applyCommand(s, "a", { type: "main", action: "deploy" });
}

function menu(s: GameState, choice: string) {
  const t = applyCommand(s, "a", { type: "choose", optionId: choice });
  t.phase = "cleanup";
  t.decision = {
    kind: "start",
    playerId: "b",
    title: "收尾",
    options: [
      { id: "go", label: "", steps: expertStep(t.players[1], "cleanup", {}) },
    ],
  };
  return applyCommand(
    applyCommand(t, "b", { type: "choose", optionId: "go" }),
    "b",
    { type: "choose", optionId: "fan-hat-2" },
  );
}
const lead = (s: GameState) =>
  scoreGame(s).reduce((n, p) => n + (p.playerId === "a" ? 1 : -1) * p.total, 0);
it("跨区八分和独立同区六分分别重放，不能把两次收益相加", () => {
  const s = menu(board(2), "A-1:2");
  const pairs = closingPairs(s, "b", getLegalActions(s, "b"));
  expect(pairs.length).toBeLessThanOrEqual(3);
  const alt = pairs.find((p) => independent(pairs[0], p))!;
  expect(alt.areas).toEqual(["C"]);
  const swings = [pairs[0], alt].map((p) => {
    const t = applyCommand(s, "b", p.place.command);
    const remove = getLegalActions(t, "b").find((a) => a.id === p.remove)!;
    return lead(s) - lead(applyCommand(t, "b", remove.command));
  });
  expect(swings).toEqual([8, 6]);
});
function pick(s: GameState, difficulty: "normal" | "hard") {
  const v = projectView(s, "a");
  const rows = ["A-1:2", "C-2:0"].map((id, index) => ({
    index,
    score: 2 - index,
    action: v.actions.find((a) => a.id === id)!,
  }));
  compareClosingReplies(s, v, rows, (v) => v.actions[0], difficulty);
  return rows[0].action.id;
}
it("最坏连击仍在时，不为削弱第二路线放弃当前三分", () => {
  const s = board(2);
  s.sites["A-1"].slots = [null, null, null];
  const gain = menu(s, "A-1:2");
  const guard = menu(s, "C-2:0");
  expect(lead(gain) - lead(guard)).toBe(3);
  for (const t of [gain, guard]) {
    const pairs = closingPairs(t, "b", getLegalActions(t, "b"));
    expect(pairs[0].gain).toBe(8);
  }
  expect(pick(s, "normal")).toBe("A-1:2");
  expect(pick(s, "hard")).toBe("A-1:2");
});
it.each(["normal", "hard"] as const)(
  "%s 提前一圈和末圈同样保住 C 的备选路线，隐藏顺序不影响结果",
  (difficulty) => {
    for (const lap of [1, 2]) {
      const s = board(lap);
      const before = structuredClone(s);
      expect(pick(s, difficulty)).toBe("C-2:0");
      expect(s).toEqual(before);
      s.players[1].hand.reverse();
      s.operativeDeck.reverse();
      s.randomState++;
      expect(pick(s, difficulty)).toBe("C-2:0");
      s.players[1].tokenLimit -= projectView(
        s,
        "b",
      ).players[1].availableMarkers;
      expect(pick(s, difficulty)).toBe("A-1:2");
    }
  },
);
