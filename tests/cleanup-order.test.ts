import { expect, it } from "vitest";
import { applyCommand, createGame } from "../packages/rules/src/engine.ts";
import type { GameState, Step } from "../packages/rules/src/types.ts";
import {
  commandRow,
  rebuild,
  snapshotRow,
  type HistoryRow,
} from "../apps/server/src/history.ts";

const THERESA = "魔王 · 计谋 · 获得下回合双用机会";
const MUDROCK = "泥岩：支付 2 源岩，放置 1 个影响力";
const pick = (s: GameState, id: string) =>
  applyCommand(s, s.decision!.playerId, { type: "choose", optionId: id });

/** p0 one choice before the cleanup, holding these roles in play. */
function before(
  persistent: [role: string, markers: number][],
  scheduled: Step[] = [],
) {
  let s = createGame(
    ["p0", "p1"].map((id) => ({ id, name: id })),
    { expansion: true, seed: 42 },
  );
  while (s.phase !== "actions") s = pick(s, s.decision!.options[0].id);
  s.first = s.active = 0;
  s.round = 3;
  for (const p of s.players) p.persistent = [];
  s.players[0].wallet = {
    rock: 5,
    ore: 5,
    iron: 5,
    prime: 1,
    cash: 20,
    score: 0,
  };
  s.players[0].persistent = persistent.map(([roleId, markers]) => ({
    roleId,
    markers,
    stash: [],
  }));
  s.scheduled = scheduled.map((step) => ({ at: "cleanup", step }));
  s.queue = [];
  s.decision = {
    playerId: "p0",
    title: "进入收尾",
    kind: "test",
    options: [
      { id: "go", label: "go", steps: [{ kind: "cleanup", actor: "p0" }] },
    ],
  };
  return s;
}
const labels = (s: GameState) => s.decision?.options.map((o) => o.label);

it("魔王标记不足 3 个时不进收尾列表，够 3 个才列出", () => {
  const few = pick(
    before([
      ["fan-theresa", 2],
      ["mudrock", 0],
    ]),
    "go",
  );
  expect(few.decision?.kind).toBe("optional");
  expect(few.decision?.title).toContain("支付 2 源岩");

  const enough = pick(
    before([
      ["fan-theresa", 3],
      ["mudrock", 0],
    ]),
    "go",
  );
  expect(enough.decision?.kind).toBe("cleanup-order");
  expect(labels(enough)).toEqual([THERESA, MUDROCK]);

  const last = before([
    ["fan-theresa", 3],
    ["mudrock", 0],
  ]);
  last.round = 8;
  expect(pick(last, "go").decision?.kind).toBe("optional");
});

it("唯一的收尾付不起时不再弹出只有跳过的窗口", () => {
  const s = before([["mudrock", 0]]);
  s.players[0].wallet.rock = 1;
  const after = pick(s, "go");
  expect(after.phase).toBe("select");
  expect(after.round).toBe(4);
});

it("前一个收尾让后一个变得可用时，后一个照常询问", () => {
  const s = before(
    [["mudrock", 0]],
    [{ kind: "gain", actor: "p0", data: { reward: { rock: 2 } } }],
  );
  s.players[0].wallet.rock = 0;
  const after = pick(s, "go");
  expect(after.decision?.kind).toBe("optional");
  expect(after.decision?.options.map((o) => o.id)).toEqual(["yes", "no"]);
});

it("试算不改动局面，也不在日志里留下痕迹", () => {
  const s = before([
    ["fan-theresa", 3],
    ["mudrock", 0],
  ]);
  const after = pick(s, "go");
  expect(after.players[0].persistent[0].markers).toBe(3);
  expect(after.players[0].wallet.rock).toBe(5);
  expect(after.randomState).toEqual(s.randomState);
  expect(
    after.log
      .slice(s.log.length)
      .map((v) => v.text)
      .join(),
  ).not.toContain("支付");
});

it("复盘旧对局仍按当时的完整收尾列表重放", () => {
  const start = before([
    ["fan-theresa", 0],
    ["mudrock", 0],
  ]);
  const play = (state: GameState, choices: string[], all: boolean) => {
    const states: GameState[] = [];
    for (const id of choices) {
      const { listIdleCleanup: _, ...next } = pick(
        {
          ...(states.at(-1) ?? state),
          ...(all ? { listIdleCleanup: true } : {}),
        },
        id,
      );
      states.push(next);
    }
    return states;
  };
  const rows = (states: GameState[], choices: string[], engine?: string) =>
    [
      snapshotRow("start", start),
      ...states.map((state, i) => {
        const row = commandRow(state, "p0", {
          type: "choose",
          optionId: choices[i],
        });
        return engine
          ? {
              ...row,
              body: JSON.stringify({ ...JSON.parse(row.body), engine }),
            }
          : row;
      }),
    ].map((row, seq) => ({ ...row, seq })) as HistoryRow[];
  // Then: the order was asked, 魔王 first though it could do nothing.
  const oldChoices = ["go", "0", "no"];
  const old = play(start, oldChoices, true);
  expect(old[0].decision?.kind).toBe("cleanup-order");
  const end = old.at(-1)!;
  for (const engine of ["v0.26", "v0.29", "v0.32.1"])
    expect(rebuild(rows(old, oldChoices, engine), end, end.log.length)).toEqual(
      end,
    );
  expect(rebuild(rows(old, oldChoices), end, end.log.length)).toBeNull();
  // Now: straight to the one that can.
  const choices = ["go", "no"];
  const fresh = play(start, choices, false);
  const now = fresh.at(-1)!;
  expect(rebuild(rows(fresh, choices), now, now.log.length)).toEqual(now);
});
