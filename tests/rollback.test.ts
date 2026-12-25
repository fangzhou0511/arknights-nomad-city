import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { Command, GameState } from "../packages/rules/src/types.ts";
import {
  commandRows,
  rebuild,
  snapshotRow,
  type HistoryRow,
} from "../apps/server/src/history.ts";

const SEATS = [
  { id: "a", name: "甲" },
  { id: "b", name: "乙" },
  { id: "c", name: "丙" },
];
const undo: Command = { type: "undo" };
const choose = (s: GameState, optionId = s.decision!.options[0].id) =>
  applyCommand(s, s.decision!.playerId, { type: "choose", optionId });

function table(options = {}, seed = 42) {
  let s = createGame(SEATS, { seed, ...options });
  for (let n = 0; s.phase !== "actions" || s.decision; n++) {
    expect(n).toBeLessThan(300);
    s = choose(s);
  }
  const me = s.players[s.active];
  Object.assign(me.wallet, { rock: 20, ore: 20, iron: 20, cash: 20 });
  return { s, me: me.id };
}
const main = (s: GameState, id: string, action: string) =>
  applyCommand(s, id, { type: "main", action });
/** The table apart from its journal and its revision. */
const board = ({ log, revision, rollback, ...rest }: GameState) =>
  JSON.parse(JSON.stringify(rest));

describe("返回行动选择", () => {
  it("选了建设、还没付钱：牌桌回到选择行动之前，日志只留一条撤回", () => {
    const { s, me } = table();
    const build = main(s, me, "build");
    expect(build.decision?.kind).toBe("build");
    expect(projectView(build, me).undo).toEqual({ label: "建设" });
    const back = applyCommand(build, me, undo);
    // The line about stepping back records balances like any other entry.
    expect({ ...board(back), logWallets: 0 }).toEqual({
      ...board(s),
      logWallets: 0,
    });
    expect(back.revision).toBe(build.revision + 1);
    expect(back.log.length).toBe(s.log.length + 1);
    expect(back.log.at(-1)!.text).toBe("撤回「建设」，重新选择行动");
    expect(projectView(back, me).undo).toBeNull();
    expect(projectView(back, me).actions).toEqual(projectView(s, me).actions);
    // Trying again and again does not fill the journal.
    const again = applyCommand(main(back, me, "build"), me, undo);
    expect(again.log).toEqual(back.log);
  });

  it("付了钱就不能返回", () => {
    const { s, me } = table();
    let now = main(s, me, "build");
    const before = JSON.stringify(s.players.map((p) => p.wallet));
    for (let n = 0; now.decision; n++) {
      expect(n).toBeLessThan(50);
      const paid = JSON.stringify(now.players.map((p) => p.wallet)) !== before;
      if (paid) {
        expect(projectView(now, me).undo).toBeNull();
        expect(() => applyCommand(now, me, undo)).toThrow("不能返回行动选择");
      }
      now = choose(now);
    }
    expect(JSON.stringify(now.players.map((p) => p.wallet))).not.toBe(before);
    expect(now.rollback).toBeUndefined();
    expect(() => applyCommand(now, me, undo)).toThrow("不能返回行动选择");
  });

  it("极境翻面后，即使还没拿资源也不能撤回暗牌", () => {
    let s = createGame(SEATS, { seed: 1 });
    for (let n = 0; s.phase !== "actions" || s.decision; n++) {
      expect(n).toBeLessThan(300);
      const options = s.decision!.options;
      s = choose(s, options[1 % options.length].id);
    }
    const actor = s.players[s.active].id;
    const other = s.players.find((p) => p.id !== actor)!.id;
    const visible = (game: GameState) =>
      projectView(game, other).players.find((p) => p.id === actor)!.selected;
    expect(visible(s)).toBeNull();
    const flipped = applyCommand(s, actor, { type: "role", mode: "strategy" });
    expect(flipped.decision?.kind).toBe("least");
    expect(visible(flipped)).toBe("elysium");
    expect(projectView(flipped, actor).undo).toBeNull();
    expect(() => applyCommand(flipped, actor, undo)).toThrow(
      "不能返回行动选择",
    );
  });

  it("以前撤回过亮牌的对局，照样能一步步回看", () => {
    let s = createGame(SEATS, { seed: 1 });
    for (let n = 0; s.phase !== "actions" || s.decision; n++) {
      expect(n).toBeLessThan(300);
      const options = s.decision!.options;
      s = choose(s, options[1 % options.length].id);
    }
    const me = s.players[s.active].id;
    const rows: HistoryRow[] = [{ seq: 1, ...snapshotRow("start", s) }];
    const states = [s];
    // As the rules stood then: a card turned up could be taken back.
    for (const command of [
      { type: "role", mode: "strategy" },
      undo,
      { type: "main", action: "build" },
    ] as Command[]) {
      const next = applyCommand({ ...s, legacyReveal: true }, me, command);
      delete next.legacyReveal;
      for (const row of commandRows(s, next, me, command))
        rows.push({ seq: rows.length + 1, ...row });
      states.push((s = next));
    }
    expect(s.players[s.active].revealed).toBe(false);
    for (const then of [states[2], states[3]])
      expect(board(rebuild(rows, s, then.log.length)!)).toEqual(board(then));
  });

  it("调度还没挪动时可以返回，挪过一枚就不能了", () => {
    const { s, me } = table();
    // One piece to move about, with room beside it.
    const site = Object.keys(s.sites).find((id) =>
      s.sites[id].slots.every((v) => v === null),
    )!;
    s.sites[site].slots[0] = me;
    let now = main(s, me, "shift");
    const before = JSON.stringify(s.sites);
    for (let n = 0; JSON.stringify(now.sites) === before; n++) {
      expect(n).toBeLessThan(10);
      expect(projectView(now, me).undo).toEqual({ label: "调度" });
      const back = applyCommand(now, me, undo);
      expect(back.mainDone).toBe(false);
      expect(back.mainRemaining).toBe(s.mainRemaining);
      now = choose(now);
    }
    expect(now.decision?.playerId).toBe(me);
    expect(projectView(now, me).undo).toBeNull();
    expect(() => applyCommand(now, me, undo)).toThrow("不能返回行动选择");
  });

  it("还没定下目的地时，探索、移动城市和部署都能返回", () => {
    const { s, me } = table();
    for (const action of ["explore", "city", "deploy"]) {
      const now = main(s, me, action);
      expect(now.decision?.playerId, action).toBe(me);
      expect(projectView(now, me).undo, action).not.toBeNull();
      const back = applyCommand(now, me, undo);
      expect(back.sites, action).toEqual(s.sites);
      expect(projectView(back, me).actions, action).toEqual(
        projectView(s, me).actions,
      );
    }
  });

  it("只有正在行动的玩家能返回，且多余字段被拒绝", () => {
    const { s, me } = table();
    expect(() => applyCommand(s, me, undo)).toThrow("不能返回行动选择");
    const build = main(s, me, "build");
    const other = build.players.find((p) => p.id !== me)!.id;
    expect(projectView(build, other).undo).toBeNull();
    expect(() => applyCommand(build, other, undo)).toThrow("不能返回行动选择");
    expect(() =>
      applyCommand(build, me, { type: "undo", optionId: "x" }),
    ).toThrow("格式无效");
  });

  it("保留的旧牌桌不发给任何人，也不出现在可选行动里", () => {
    const { s, me } = table({ expansion: true, oripathy: true, expert: true });
    const build = main(s, me, "build");
    expect(build.rollback).toBeDefined();
    for (const p of build.players) {
      const view = projectView(build, p.id);
      expect(view).not.toHaveProperty("rollback");
      expect(view.actions.some((a) => a.command.type === "undo")).toBe(false);
    }
  });

  it("整局随机走：凡是能返回的时刻，所有人的资源、牌库与随机数都和行动前一样", () => {
    let count = 0;
    for (const seed of [3, 8]) {
      let s = createGame(SEATS, {
        seed,
        expansion: true,
        oripathy: true,
        expert: true,
      });
      for (let n = 0; s.phase !== "finished" && s.round < 7; n++) {
        expect(n).toBeLessThan(5000);
        const actor = s.players.find(
          (p) => projectView(s, p.id).actions.length,
        )!;
        const before = s;
        s = applyCommand(
          s,
          actor.id,
          chooseBotCommand(projectView(s, actor.id))!,
        );
        if (!s.rollback) continue;
        count++;
        expect(s.decision?.playerId).toBe(s.rollback.actor);
        for (const [index, p] of s.players.entries()) {
          const prior = s.rollback.state.players[index];
          expect(p.revealed).toBe(prior.revealed);
          expect(p.coveredFlows).toEqual(prior.coveredFlows);
          expect(p.played).toEqual(prior.played);
        }
        const back = applyCommand(s, s.rollback.actor, undo);
        expect(back.decision).toBeNull();
        expect(back.mainDone).toBe(s.rollback.state.mainDone);
        expect(back.players.map((p) => p.wallet)).toEqual(
          s.players.map((p) => p.wallet),
        );
        expect(back.sites).toEqual(s.sites);
        expect(back.randomState).toBe(s.randomState);
        expect(back.facilityDeck).toEqual(s.facilityDeck);
        expect(back.operativeDeck).toEqual(s.operativeDeck);
        expect(before.revision).toBeLessThan(back.revision);
      }
    }
    expect(count).toBeGreaterThan(10);
  });

  it("撤回过的对局仍能按日志回看任何一条", () => {
    const { s, me } = table();
    const rows: Omit<HistoryRow, "seq">[] = [snapshotRow("start", s)];
    let now = s;
    const run = (id: string, command: Command) => {
      const next = applyCommand(now, id, command);
      rows.push(...commandRows(now, next, id, command));
      now = next;
    };
    const first = () => now.decision!.options[0].id;
    run(me, { type: "main", action: "build" });
    run(me, undo);
    run(me, { type: "main", action: "deploy" });
    run(me, undo);
    run(me, { type: "main", action: "build" });
    while (now.decision) run(me, { type: "choose", optionId: first() });
    const history = rows.map((r, i) => ({ ...r, seq: i + 1 }));
    for (let seq = s.log.length; seq <= now.log.length; seq++) {
      const state = rebuild(history, now, seq);
      expect(state, `第 ${seq} 条`).not.toBeNull();
      expect(state!.log).toEqual(now.log.slice(0, state!.log.length));
    }
    expect(rebuild(history, now, now.log.length)!.players).toEqual(
      JSON.parse(JSON.stringify(now.players)),
    );
  });
});
