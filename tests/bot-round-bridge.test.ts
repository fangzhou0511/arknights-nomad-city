import { expect, it } from "vitest";
import { compareClosingReplies } from "../packages/rules/src/bot-closing-reply.ts";
import {
  applyCommand,
  createGame,
  influenceTargets,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { expertStep } from "../packages/rules/src/fan/index.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function board(expert = false) {
  const s = createGame(seats(2), {
    seed: 11,
    ...(expert
      ? {
          oripathy: true,
          expert: true,
          fanCards: ["entrepreneur-caster-agent"],
        }
      : {}),
  });
  Object.assign(s, {
    phase: "actions",
    round: 7,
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
  if (expert) {
    const p = s.players[1];
    p.oripathy!.entrepreneur = "fan-caster-agent";
    p.oripathy!.dilemmas = [
      { round: 7, side: "A", used: false, marker: false },
    ];
    p.removed = ["fan-hat-1", "fan-hat-3"];
  }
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

// The same response erases the last move in either region. A single
// legal deployment can restore A, but cannot break the lead of two in F.
function bridge(s: GameState, slot: string) {
  let t = pick(s, "a", slot);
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
  for (const id of [
    "go",
    "fan-hat-2",
    slot === "F-2:0" ? "F-3:0" : "F-2:0",
    slot,
    "0",
  ])
    t = pick(t, "b", id);
  if (t.decision) t = pick(t, "b", "skip");
  expect(t.decision).toBeNull();
  expect(influenceTargets(t, "a", "place")).toContain(slot);
  Object.assign(t, {
    phase: "actions",
    round: 8,
    lap: 1,
    active: 0,
    first: 0,
    mainDone: false,
    mainRemaining: 1,
  });
  t = pick(applyCommand(t, "a", { type: "main", action: "deploy" }), "a", slot);
  return scoreGame(t).find((r) => r.playerId === "a")!.regions;
}
it.each(["normal", "hard"] as const)(
  "%s 预见收尾放置和移除，按下一轮真实先手比较一手可恢复的区域",
  (difficulty) => {
    const s = board(true);
    const original = structuredClone(s);
    expect(best(s, difficulty)).toBe("A-1:0");
    expect(s).toEqual(original);
    expect(bridge(s, "A-1:0").A).toBe(3);
    expect(bridge(s, "F-2:0").F).toBeUndefined();
    s.firstOverride = 1;
    expect(best(s, difficulty)).toBe("F-2:0");
    s.firstOverride = 0;
    expect(best(s, difficulty)).toBe("A-1:0");
  },
);
it("已经移出的公开角色不会再发动，隐藏手牌和牌堆顺序不影响结论", () => {
  const s = board(true);
  const expected = best(s);
  s.players[1].hand.reverse();
  s.operativeDeck.reverse();
  s.facilityDeck.reverse();
  s.randomState++;
  expect(best(s)).toBe(expected);
  s.players[1].removed.push("fan-hat-2");
  expect(best(s)).toBe("F-2:0");
});
it.each(["normal", "hard"] as const)(
  "%s 官方持续牌按持有标记或实际可付的资源判断收尾部署",
  (difficulty) => {
    const s = board(),
      p = s.players[1];
    p.persistent = [{ roleId: "dorothy", markers: 1, stash: [] }];
    expect(best(s, difficulty)).toBe("F-2:0");
    p.persistent[0].markers = 2;
    expect(best(s, difficulty)).toBe("A-1:0");
    p.persistent = [{ roleId: "mudrock", markers: 0, stash: [] }];
    p.wallet.rock = 1;
    expect(best(s, difficulty)).toBe("F-2:0");
    p.wallet.rock = 2;
    expect(best(s, difficulty)).toBe("A-1:0");
  },
);
