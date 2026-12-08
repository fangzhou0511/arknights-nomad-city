import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import {
  commandRows,
  rebuild,
  reviewView,
  snapshotRow,
  type HistoryRow,
} from "../apps/server/src/history.ts";

const SEATS = [
  { id: "a", name: "甲" },
  { id: "b", name: "乙" },
  { id: "c", name: "丙" },
];

/** Bots play; every state is kept, and rows recorded as the server does. */
function play(
  game: GameState,
  rows: Omit<HistoryRow, "seq">[],
  states: GameState[],
  until: (s: GameState) => boolean = (s) => s.phase === "finished",
) {
  let s = game;
  for (let n = 0; !until(s); n++) {
    expect(n).toBeLessThan(20000);
    const actor = s.players.find((p) => projectView(s, p.id).actions.length)!;
    const command = chooseBotCommand(projectView(s, actor.id))!;
    const next = applyCommand(s, actor.id, command);
    rows.push(...commandRows(s, next, actor.id, command));
    states.push(next);
    s = next;
  }
  return s;
}
const numbered = (rows: Omit<HistoryRow, "seq">[]): HistoryRow[] =>
  rows.map((r, i) => ({ ...r, seq: i + 1 }));
/** The state the server should show for entry `seq`: the first to hold it. */
const expected = (states: GameState[], seq: number) =>
  states.find((s) => s.log.length >= seq)!;

describe("从拓荒日志复盘", () => {
  it("按开局快照与每条指令重建任一日志时点的棋桌，与当时的状态完全一致", () => {
    const start = createGame(SEATS, { seed: 7 });
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", start)];
    const states = [start];
    const final = play(start, rows, states);
    expect(final.phase).toBe("finished");
    // Each round leaves a checkpoint, so a replay never runs far.
    expect(rows.filter((r) => r.kind === "checkpoint").length).toBeGreaterThan(
      5,
    );
    const history = numbered(rows);
    const picks = [
      1,
      start.log.length,
      start.log.length + 1,
      Math.floor(final.log.length / 3),
      Math.floor(final.log.length / 2),
      final.log.length - 1,
    ];
    for (const seq of picks) {
      const state = rebuild(history, final, seq)!;
      expect(state, `第 ${seq} 条`).not.toBeNull();
      expect(state).toEqual(expected(states, seq));
    }
    // The finished game itself, once its last entry is written.
    expect(rebuild(history, final, final.log.length)?.log).toEqual(final.log);
  });

  it("复盘视图只读：没有可执行的行动、选择或并行提交", () => {
    const start = createGame(SEATS, { seed: 11 });
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", start)];
    const states = [start];
    const final = play(start, rows, states);
    const state = rebuild(
      numbered(rows),
      final,
      Math.floor(final.log.length / 2),
    )!;
    const view = reviewView(state, "a");
    expect(view.actions).toEqual([]);
    expect(view.decision).toBeNull();
    expect(view.parallel).toBeNull();
    expect(view.me).toBe("a");
    // Other seats' private cards stay hidden, as in the live view.
    expect(view.players.find((p) => p.id === "b")!.hand).toEqual([]);
  });

  it("读取存档后只沿最终对局的那条时间线重建，被放弃的分支不会被当作历史", () => {
    const start = createGame(SEATS, { seed: 3 });
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", start)];
    const states = [start];
    // Play into round 3, save, play on into round 5, then load the save.
    const saved = play(start, rows, states, (s) => s.round >= 3);
    const abandoned = play(saved, rows, [], (s) => s.round >= 5);
    expect(abandoned.log.length).toBeGreaterThan(saved.log.length);
    rows.push(snapshotRow("load", saved));
    const final = play(saved, rows, states);
    const history = numbered(rows);
    for (const seq of [
      start.log.length + 1,
      saved.log.length - 1,
      saved.log.length + 1,
      final.log.length - 1,
    ]) {
      const state = rebuild(history, final, seq)!;
      expect(state, `第 ${seq} 条`).not.toBeNull();
      expect(state).toEqual(expected(states, seq));
    }
  });

  it("缺少操作记录时如实报告无法重建，不以现在的棋桌代替", () => {
    const start = createGame(SEATS, { seed: 5 });
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", start)];
    const states = [start];
    const final = play(start, rows, states);
    // A game begun before history was kept: no rows at all.
    expect(rebuild([], final, 5)).toBeNull();
    // A gap in the commands: replay stops where the log no longer agrees.
    const gap = numbered(
      rows.filter((r, i) => r.kind !== "checkpoint" && i !== 3),
    );
    expect(rebuild(gap, final, final.log.length - 1)).toBeNull();
    // Out of range.
    expect(rebuild(numbered(rows), final, 0)).toBeNull();
    expect(rebuild(numbered(rows), final, final.log.length + 1)).toBeNull();
  });

  it("人机在指令后追加的日志（台词、换人设说明）随指令一同记录，复盘时照样重放", () => {
    const start = createGame(SEATS, { seed: 11 });
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", start)];
    const states: GameState[] = [start];
    let s = start;
    for (let n = 0; n < 40; n++) {
      const actor = s.players.find((p) => projectView(s, p.id).actions.length)!;
      const command = chooseBotCommand(projectView(s, actor.id))!;
      const next = applyCommand(s, actor.id, command);
      const applied = next.log.length;
      // As the server does for bots: entries written after the command.
      if (n % 3 === 0)
        next.log.push({
          seq: next.log.length + 1,
          round: next.round,
          actor: actor.id,
          text: `「第 ${n} 句台词」`,
        });
      rows.push(
        ...commandRows(s, next, actor.id, command, next.log.slice(applied)),
      );
      states.push(next);
      s = next;
    }
    const history = numbered(rows);
    for (const seq of [1, 5, s.log.length - 3, s.log.length])
      expect(rebuild(history, s, seq)).toEqual(expected(states, seq));
    // A remark is itself a journal entry that can be reviewed.
    const remark = s.log.findLast((e) => e.text.startsWith("「第"))!;
    expect(rebuild(history, s, remark.seq)?.log.at(-1)).toEqual(remark);
    // Without the notes the replay disagrees with the journal: no guessing.
    const bare = history.map((r) =>
      r.kind === "command"
        ? {
            ...r,
            body: JSON.stringify({ ...JSON.parse(r.body), notes: undefined }),
          }
        : r,
    );
    expect(rebuild(bare, s, s.log.length)).toBeNull();
  });
});
