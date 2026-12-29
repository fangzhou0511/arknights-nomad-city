import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  finishChoice,
  type FinishStats,
} from "../packages/rules/src/bot-final-plan.ts";
import { seats } from "./fixtures/table-rules.ts";

function closing(gain: number) {
  const s = createGame(seats(2), { seed: 11, oripathy: true, expert: true });
  s.phase = "cleanup";
  s.round = 8;
  s.queue = [{ kind: "next-round", actor: "a" }];
  s.decision = {
    kind: "o:entrepreneur-cleanup",
    playerId: "a",
    title: "收尾",
    options: [
      { id: "skip", label: "跳过", steps: [] },
      {
        id: "gain",
        label: "得分",
        steps: [
          { kind: "gain", actor: "a", data: { reward: { score: gain } } },
        ],
      },
    ],
  };
  return s;
}
function contest(
  states: ReturnType<typeof closing>[],
  deadline = Infinity,
  normal = false,
) {
  const v = projectView(states[0], "a");
  const ranked = v.actions
    .map((action) => ({ action }))
    .sort(
      (a, b) =>
        Number(b.action.command.optionId === "skip") -
        Number(a.action.command.optionId === "skip"),
    );
  const stats: FinishStats = { passes: 0, lines: 0, changed: false };
  const action = finishChoice(
    states,
    v,
    ranked,
    {
      persona: "balanced",
      insight: true,
      difficulty: normal ? "normal" : "hard",
    },
    () => null,
    deadline,
    stats,
  );
  return { stats, pick: action?.command.optionId };
}
describe("末轮完整配对", () => {
  it("模拟只保留近期选择，跨过私有日志，不截断原局或外泄", () => {
    const s = closing(3);
    s.queue.unshift({ kind: "place", actor: "a", data: { count: 1 } });
    s.log = Array.from({ length: 14 }, (_, i) => ({
      seq: i + 1,
      round: 8,
      actor: "b",
      text: "记录" + i,
      ...(i >= 10 ? { visibility: ["b"] } : {}),
    }));
    const before = structuredClone(s);
    const view = projectView(s, "a");
    const stats: FinishStats = { passes: 0, lines: 0, changed: false };
    const seen: string[][] = [];
    finishChoice(
      [s],
      view,
      view.actions.map((action) => ({ action })),
      { persona: "balanced", insight: true },
      (v) => {
        seen.push(v.log.map((e) => e.text));
        return v.actions[0];
      },
      Infinity,
      stats,
    );
    expect(stats.passes).toBe(1);
    expect(seen.length).toBeGreaterThanOrEqual(2);
    for (const log of seen) {
      expect(log).toContain("记录9");
      expect(log).not.toContain("记录10");
      expect(log).not.toContain("记录0");
    }
    expect(s).toEqual(before);
  });
  it("普通档沿用一次完整比较，允许保住胜局并扩大分差", () => {
    const s = closing(40);
    s.players[1].wallet.score = 20;
    expect(contest([s], Infinity, true).pick).toBe("gain");
    const won = closing(40);
    won.players[0].wallet.score = 20;
    expect(contest([won], Infinity, true)).toMatchObject({
      pick: "gain",
      stats: { passes: 1, changed: true },
    });
  });
  it("按引擎胜负比较，实际棋盘不变", () => {
    const s = closing(40),
      before = structuredClone(s);
    const { stats, pick } = contest([s, s]);
    expect(stats).toMatchObject({ passes: 2, lines: 2, changed: true });
    expect(pick).toBe("gain");
    expect(s).toEqual(before);
  });
  it("超时和首轮不完整都不能用单边结果覆盖先验", () => {
    const s = closing(40);
    expect(contest([s], -1)).toMatchObject({
      pick: undefined,
      stats: { reason: "deadline", passes: 0 },
    });
    s.decision!.options.pop();
    const full = closing(40);
    const v = projectView(full, "a");
    const stats: FinishStats = { passes: 0, lines: 0, changed: false };
    expect(
      finishChoice(
        [s],
        v,
        v.actions.map((action) => ({ action })),
        { persona: "balanced", insight: true },
        () => null,
        Infinity,
        stats,
      ),
    ).toBeUndefined();
    expect(stats.passes).toBe(0);
  });
  it("下一轮有选项失效时保留前一轮的完整结论", () => {
    const a = closing(40),
      b = closing(40);
    b.decision!.options.pop();
    expect(contest([a, b])).toMatchObject({
      pick: "gain",
      stats: { passes: 1, reason: "unresolved" },
    });
  });
});
