import { expect, it } from "vitest";
import { compareClosingReplies } from "../packages/rules/src/bot-closing-reply.ts";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

// F is worth four. Tying it removes four from b, but b can answer on
// another road. The only reachable slot in A secures three for a.
function board(first = 0) {
  const s = createGame(seats(2), { seed: 11 });
  Object.assign(s, {
    phase: "actions",
    round: 8,
    lap: 2,
    first,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
  });
  const open = ["A-1", "F-1", "F-2", "F-3"];
  for (const r of s.board.roads)
    if (!open.includes(r.id)) s.sites[r.id].publicRoad = true;
  for (const id of open) s.sites[id].slots = [null];
  s.sites["F-1"].slots[0] = "b";
  return s;
}
const deploy = (s: GameState, id = "a") =>
  applyCommand(s, id, { type: "main", action: "deploy" });
const pick = (s: GameState, id: string, optionId: string) =>
  applyCommand(s, id, { type: "choose", optionId });
const difference = (s: GameState) => {
  const rows = scoreGame(s);
  return (
    rows.find((x) => x.playerId === "a")!.total -
    rows.find((x) => x.playerId === "b")!.total
  );
};
function compare(
  s: GameState,
  choices = ["F-2:0", "A-1:0"],
  choose: (v: PlayerView) => PlayerView["actions"][number] | null = (v) =>
    v.actions[0],
) {
  const v = projectView(s, "a");
  const rows = choices.map((id, index) => ({
    index,
    score: 2 - index,
    action: v.actions.find((a) => a.id === id)!,
  }));
  expect(rows.every((r) => r.action)).toBe(true);
  compareClosingReplies(s, v, rows, choose);
  return rows;
}
it("末圈先手预见同圈反制，后手不再多给对方一次部署", () => {
  const s = deploy(board());
  const before = structuredClone(s);
  expect(compare(s)[0].action.id).toBe("A-1:0");
  expect(s).toEqual(before);
  const tie = pick(s, "a", "F-2:0"),
    secured = pick(s, "a", "A-1:0");
  expect(difference(tie)).toBeGreaterThan(difference(secured));
  const reply = (x: GameState) =>
    pick(deploy(applyCommand(x, "a", { type: "end" }), "b"), "b", "F-3:0");
  expect(difference(reply(tie))).toBeLessThan(difference(reply(secured)));
  expect(compare(deploy(board(1)))[0].action.id).toBe("F-2:0");
});
it("对手没有标记时不虚构反制，重排隐藏牌不改变比较", () => {
  const s = deploy(board());
  const rows = compare(s);
  s.operativeDeck.reverse();
  s.players[1].hand.reverse();
  s.facilityDeck.reverse();
  s.randomState++;
  expect(compare(s)).toEqual(rows);
  s.players[1].tokenLimit = 1;
  expect(projectView(s, "b").players[1].availableMarkers).toBe(0);
  expect(compare(s)[0].action.id).toBe("F-2:0");
});
function main(first = 0) {
  const s = board(first);
  s.sites["A-1"].publicRoad = true;
  s.market = ["administration@test"];
  s.facilityDeck = [];
  s.players[0].wallet.cash = 30;
  return s;
}
it("相同主行动中先手保住建设分，后手直接拿四分区", () => {
  for (const first of [0, 1]) {
    const seen = new Set<string>();
    const rows = compare(main(first), ["deploy", "build"], (v) => {
      seen.add(v.decision!.kind);
      return (
        v.actions.find(
          (a) => a.id.startsWith("administration") || a.id === "F-2:0",
        ) ?? null
      );
    });
    expect(seen).toEqual(new Set(["place", "build"]));
    expect(rows[0].action.id).toBe(first ? "deploy" : "build");
  }
});
it("只接管倒数两轮的末圈，额外主行动、未知分支与过期状态保留原排序", () => {
  const choices = ["deploy", "build"];
  for (const changes of [
    { round: 6 },
    { lap: 1 },
    { mainRemaining: 2 },
    { script: "mod-unknown" },
  ]) {
    const s = Object.assign(main(), changes);
    let calls = 0;
    const rows = compare(s, choices, (v) => {
      calls++;
      return v.actions[0];
    });
    expect(calls).toBe(0);
    expect(rows.map((r) => r.score)).toEqual([2, 1]);
  }
  expect(compare(main(), choices, () => null).map((r) => r.score)).toEqual([
    2, 1,
  ]);
  const s = main(),
    v = projectView(s, "a"),
    rows = compare(s, choices, () => null);
  s.revision++;
  compareClosingReplies(s, v, rows, (v) => v.actions[0]);
  expect(rows.map((r) => r.score)).toEqual([2, 1]);
  const late = main();
  late.round = 7;
  expect(compare(late, choices)[0].action.id).toBe("build");
});
