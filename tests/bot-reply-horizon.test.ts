import { it, expect } from "vitest";
import {
  createGame,
  applyCommand,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import {
  openingReply,
  openingExchange,
} from "../packages/rules/src/bot-opening-reply.ts";
import { orderedDefense } from "../packages/rules/src/bot-closing-order.ts";
import type { PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";
function board() {
  const s = createGame(seats(2), { seed: 11, oripathy: true, expert: true });
  Object.assign(s, {
    phase: "actions",
    round: 3,
    lap: 1,
    first: 0,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
  });
  return s;
}
const choose = (v: PlayerView) =>
  v.actions.find((a) => a.id === "deploy") ??
  v.actions.find((a) => a.id === "end") ??
  v.actions[0] ??
  null;
it("开局比较走完放置并停在结束前，超时或对方回合放弃", () => {
  const s = board(),
    before = structuredClone(s);
  const end = openingReply(s, "a", choose, Infinity)!;
  expect(end.mainDone).toBe(true);
  expect(end.decision).toBeFalsy();
  expect(end.active).toBe(0);
  expect(openingReply(s, "a", choose, -1)).toBeUndefined();
  expect(openingReply(s, "b", choose, Infinity)).toBeUndefined();
  expect(s).toEqual(before);
});
it("相同后续行动下已入账的分只计一次，不能对比时不估分", () => {
  const s = board(),
    paid = structuredClone(s);
  paid.players[0].wallet.score += 2;
  expect(openingExchange(paid, s, "a", choose, "")).toBeCloseTo(2);
  expect(openingExchange(paid, s, "a", () => null, "")).toBeUndefined();
});
it("公开收尾按对方真正拿到的分结算，超时不采纳部分结果", () => {
  const s = board();
  s.phase = "cleanup";
  s.round = 8;
  s.queue = [{ kind: "next-round", actor: "a" }];
  s.decision = {
    kind: "fan-cleanup",
    playerId: "b",
    title: "收尾",
    options: [
      { id: "skip", label: "跳过", steps: [] },
      {
        id: "gain",
        label: "得分",
        steps: [{ kind: "gain", actor: "b", data: { reward: { score: 30 } } }],
      },
    ],
  };
  const end = applyCommand(s, "b", { type: "choose", optionId: "gain" });
  const gap = scoreGame(end).reduce(
    (n, r) => n + (r.playerId === "a" ? 1 : -1) * r.total,
    0,
  );
  const neutral = (v: PlayerView) => v.actions.find((a) => a.id === "gain")!;
  expect(orderedDefense(s, "a", choose, neutral, Infinity)).toBe(gap);
  expect(orderedDefense(s, "a", choose, neutral, -1)).toBeUndefined();
  expect(s.phase).toBe("cleanup");
});
