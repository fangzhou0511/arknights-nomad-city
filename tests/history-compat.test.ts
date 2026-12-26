import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { describe, expect, it } from "vitest";
import {
  commandRow,
  rebuild,
  snapshotRow,
  type HistoryRow,
} from "../apps/server/src/history.ts";
import * as v024 from "../apps/server/src/replay/v024/engine.ts";
import * as v025 from "../apps/server/src/replay/v025/engine.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { Command, GameState } from "../packages/rules/src/types.ts";

const seats = [
  { id: "a", name: "甲" },
  { id: "b", name: "乙" },
  { id: "c", name: "丙" },
];

function legacyRow(game: GameState, playerId: string, command: Command) {
  return {
    kind: "command" as const,
    logLength: game.log.length,
    body: JSON.stringify({ playerId, command }),
  };
}

const numbered = (rows: Omit<HistoryRow, "seq">[]): HistoryRow[] =>
  rows.map((row, index) => ({ ...row, seq: index + 1 }));

it("v0.29 历史保留 5B 的旧扣费，当前记录按一指令回放", () => {
  const start = createGame(seats, { seed: 7, oripathy: true, expert: true });
  start.queue = [];
  start.phase = "cleanup";
  Object.assign(start.players[0].oripathy!, {
    entrepreneur: "agnes",
    markers: 2,
    dilemmas: [{ round: 5, side: "B", marker: true, used: false }],
  });
  start.decision = {
    kind: "o:entrepreneur-cleanup",
    playerId: "a",
    title: "收尾",
    options: [
      {
        id: "tactical",
        label: "收尾战术",
        steps: [{ kind: "o:cleanup-tactical", actor: "a", data: {} }],
      },
    ],
  };
  for (const legacy of [true, false]) {
    const cmd = { type: "choose", optionId: "tactical" } as const;
    const { legacyCards032: _, ...after } = applyCommand(
      { ...start, legacyCards032: legacy },
      "a",
      cmd,
    );
    const row = commandRow(after, "a", cmd);
    if (legacy) row.body = row.body.replace('"v0.34-settle"', '"v0.29"');
    const result = rebuild(
      numbered([snapshotRow("start", start), row]),
      after,
      after.log.length,
    );
    expect(result).toEqual(after);
    expect(
      applyCommand({ ...result!, legacyCards032: legacy }, "a", {
        type: "choose",
        optionId: "5",
      }).players[0].oripathy!.markers,
    ).toBe(legacy ? 0 : 1);
    expect(
      applyCommand(result!, "a", { type: "choose", optionId: "5" }).players[0]
        .oripathy!.markers,
    ).toBe(1);
    expect(result).toEqual(after);
  }
});

function oldDilemma(side: "A" | "B") {
  const s = v024.createGame(seats, { seed: 7, oripathy: true, expert: true });
  const agnes = s.players[0];
  agnes.oripathy!.entrepreneur = "agnes";
  // Spend the final available marker on the map to reach the old payment prompt.
  agnes.oripathy!.markers = agnes.tokenLimit - 1;
  s.sites["A-02"].slots[0] = agnes.id;
  s.round = 5;
  s.phase = "select";
  s.queue = [];
  s.decision = {
    playerId: agnes.id,
    kind: "o:dilemma",
    title: "企业家抉择",
    options: [
      {
        id: side,
        label: `${side} 方案`,
        steps: [
          { kind: "o:dilemma-at", actor: agnes.id, data: { round: 5, side } },
        ],
      },
    ],
  };
  return v024.applyCommand(s, agnes.id, { type: "choose", optionId: side });
}

describe("v0.24.0 存档和历史兼容", () => {
  it("旧日志保持原样，升级前后的指令可沿同一条时间线回放", () => {
    const start = v024.createGame(seats, { seed: 7 });
    const first = start.decision!.playerId;
    const oldCommand = v024.getLegalActions(start, first)[0].command;
    const oldState = v024.applyCommand(start, first, oldCommand);
    expect(oldState.log[start.log.length].text).toBe(oldCommand.optionId);
    const next = oldState.decision!.playerId;
    const modernCommand = getLegalActions(oldState, next)[0].command;
    const modern = applyCommand(oldState, next, modernCommand);
    expect(modern.log[oldState.log.length].text).toContain(
      `${oldState.decision!.title} →`,
    );
    const history = numbered([
      snapshotRow("start", start),
      legacyRow(oldState, first, oldCommand),
      commandRow(modern, next, modernCommand),
    ]);
    expect(rebuild(history, modern, start.log.length + 1)).toEqual(oldState);
    expect(rebuild(history, modern, oldState.log.length + 1)).toEqual(modern);
    expect(
      rebuild(history.slice(0, 2), modern, oldState.log.length + 1),
    ).toBeNull();
  });

  it("旧 5A 付款确实属于旧历史，回放不会套用新规则改写它", () => {
    const pending = oldDilemma("A");
    const command = v024.getLegalActions(pending, "a")[0].command;
    const after = v024.applyCommand(pending, "a", command);
    expect(after.sites["A-02"].slots[0]).toBeNull();
    expect(after.players[0].oripathy!.dilemmas[0].marker).toBe(true);
    const rows = numbered([
      snapshotRow("start", pending),
      legacyRow(after, "a", command),
    ]);
    expect(rebuild(rows, after, pending.log.length + 1)).toEqual(after);
  });

  it("继续旧 5A 存档时跳过付款，保留影响力并继续指令奖励", () => {
    const saved: GameState = JSON.parse(JSON.stringify(oldDilemma("A")));
    expect(saved.decision?.kind).toBe("o:dilemma-marker");
    const oldPayment = saved.decision!.options[0].id;
    const view = projectView(saved, "a");
    expect(view.decision?.kind).toBe("o:commands");
    expect(view.actions.map(({ command }) => command.optionId)).toEqual(["0"]);
    expect(() =>
      applyCommand(saved, "a", { type: "choose", optionId: oldPayment }),
    ).toThrow();
    const next = applyCommand(saved, "a", view.actions[0].command);
    expect(next.sites["A-02"].slots[0]).toBe("a");
    expect(next.players[0].oripathy!.dilemmas[0].marker).toBe(false);
    expect(next.decision).toBeNull();
    expect(saved.decision?.kind).toBe("o:dilemma-marker");
  });

  it("5B 的合法标记付款在旧存档中仍能处理", () => {
    const saved = oldDilemma("B");
    const view = projectView(saved, "a");
    expect(view.decision?.kind).toBe("o:dilemma-marker");
    const next = applyCommand(saved, "a", view.actions[0].command);
    expect(next.sites["A-02"].slots[0]).toBeNull();
    expect(next.players[0].oripathy!.dilemmas[0].marker).toBe(true);
  });
});

it("复盘 v0.25.1 的指挥中枢行动，并沿原时间线接续新版指令", () => {
  const start = v025.createGame(seats, { seed: 7, oripathy: true });
  start.phase = "actions";
  start.round = 2;
  start.decision = null;
  start.queue = [];
  start.players[0].city = "B-01";
  start.players[0].claims = [
    { patternId: "command-center", cooldown: 0, uses: 2 },
  ];
  start.patterns = ["command-center"];
  const special = { type: "special", patternId: "command-center" } as const;
  const old = v025.applyCommand(start, "a", special);
  expect(old.log).toHaveLength(start.log.length);
  expect(applyCommand(start, "a", special).log.at(-1)?.text).toContain(
    "拓荒指挥中枢",
  );
  const main = v025
    .getLegalActions(old, "a")
    .find((a) => a.command.type === "main")!.command;
  const oldAfter = v025.applyCommand(old, "a", main);
  const pick = getLegalActions(oldAfter, "a")[0].command;
  const current = applyCommand(oldAfter, "a", pick);
  const row25 = (game: GameState, command: Command) => ({
    kind: "command" as const,
    logLength: game.log.length,
    body: JSON.stringify({ playerId: "a", engine: "v0.25", command }),
  });
  const currentRow = commandRow(current, "a", pick);
  expect(JSON.parse(currentRow.body).engine).toBe("v0.34-settle");
  const rows = numbered([
    snapshotRow("start", start),
    row25(old, special),
    row25(oldAfter, main),
    currentRow,
  ]);
  expect(rebuild(rows, current, oldAfter.log.length)).toEqual(oldAfter);
  expect(rebuild(rows, current, current.log.length)).toEqual(current);
});

it("复盘 v0.29 之前马丁用普通建设造图纸的对局，之后的指令按新规则", () => {
  const start = createGame(seats, { seed: 7, oripathy: true });
  start.phase = "actions";
  start.players[0].city = "B-01";
  start.decision = null;
  start.queue = [];
  start.players[0].wallet.cash = 60;
  start.players[0].oripathy!.entrepreneur = "martin";
  start.players[0].oripathy!.blueprint = ["o-urban-red@p0-0"];
  const build = getLegalActions(start, "a").find(
    (a) => a.command.optionId === "build" || a.label.startsWith("建设"),
  )!.command;
  const now = applyCommand(start, "a", build);
  expect(now.decision!.options.some((o) => o.id.startsWith("o-urban-"))).toBe(
    false,
  );
  const open = structuredClone(start);
  open.oripathy!.openBlueprints = true;
  const asked = applyCommand(open, "a", build);
  const pick = asked.decision!.options.find((o) =>
    o.id.startsWith("o-urban-red@p0-0:"),
  )!;
  const choose: Command = { type: "choose", optionId: pick.id };
  const saved: GameState = JSON.parse(JSON.stringify(asked));
  delete saved.oripathy!.openBlueprints;
  expect(projectView(saved, "a").actions).toEqual(
    projectView(now, "a").actions,
  );
  expect(() => applyCommand(saved, "a", choose)).toThrow();
  expect(saved.decision!.options).toContainEqual(pick);
  saved.decision!.options = [pick];
  saved.market = [];
  expect(
    getLegalActions(saved, "a").some((a) => a.command.action === "deploy"),
  ).toBe(true);
  expect(() => applyCommand(saved, "a", choose)).toThrow();
  saved.decision!.kind = "o:mortgage-build";
  expect(() => applyCommand(saved, "a", choose)).toThrow();
  const built = applyCommand(asked, "a", choose);
  const row26 = (game: GameState, command: Command) => ({
    kind: "command" as const,
    logLength: game.log.length,
    body: JSON.stringify({ playerId: "a", engine: "v0.26", command }),
  });
  const rows = numbered([
    snapshotRow("start", start),
    row26(asked, build),
    row26(built, choose),
  ]);
  const shown = rebuild(rows, built, built.log.length)!;
  expect(shown.oripathy!.openBlueprints).toBeUndefined();
  delete built.oripathy!.openBlueprints;
  expect(shown).toEqual(built);
  // The same commands under the new rule do not lead there.
  const tagged = rows.map((r) => ({
    ...r,
    body: r.body.replace('"v0.26"', '"v0.29"'),
  }));
  expect(rebuild(tagged, built, built.log.length)).toBeNull();
});

it("马丁旧档已支付 5B 的 2 金券，恢复后可按原价继续建设且不会重复扣费", () => {
  const start = createGame(seats, { seed: 7, oripathy: true, expert: true });
  start.phase = "actions";
  start.round = 5;
  start.decision = null;
  start.queue = [];
  const p = start.players[0];
  p.city = "B-01";
  p.wallet.cash = 60;
  p.oripathy!.entrepreneur = "martin";
  p.oripathy!.dilemmas = [{ round: 5, side: "B", marker: true, used: false }];
  p.oripathy!.blueprint = ["o-urban-red@p0-0"];
  const paid = applyCommand(start, "a", {
    type: "ability",
    action: "dilemma:5:main",
  });
  expect(paid.players[0].wallet.cash).toBe(58);
  expect(paid.decision!.blueprintOnly).toBe(true);
  const saved: GameState = JSON.parse(JSON.stringify(paid));
  delete saved.decision!.blueprintOnly;
  const command = getLegalActions(paid, "a")[0].command;
  const built = applyCommand(saved, "a", command);
  const nested = structuredClone(saved);
  nested.cause = { actor: "a", text: "额外执行一次主要行动" };
  nested.log.at(-2)!.text = "额外执行一次主要行动 → 马丁 · 建设图纸";
  expect(applyCommand(nested, "a", command).players[0].wallet).toEqual(
    built.players[0].wallet,
  );
  expect(built.players[0].oripathy!.blueprint).toEqual([]);
  expect(built.players[0].wallet).toEqual(
    applyCommand(paid, "a", command).players[0].wallet,
  );
});

it("旧局复盘保留原调度文本与必选移动，新局允许放弃", () => {
  const start = createGame(seats, { seed: 7 });
  start.phase = "actions";
  start.decision = null;
  start.queue = [];
  start.players[0].city = "B-01";
  start.sites["B-01"].slots[0] = "a";
  const command: Command = { type: "main", action: "shift" };
  const { legacyShift: _, ...old } = applyCommand(
    { ...start, legacyShift: true },
    "a",
    command,
  );
  expect(old.log.at(-1)!.text).toBe("调度 · 移动两次影响力");
  expect(old.decision!.options.some((o) => o.id === "skip")).toBe(false);
  for (const engine of ["v0.26", "v0.28", "v0.28.1"]) {
    const rows = numbered([
      snapshotRow("start", start),
      {
        kind: "command" as const,
        logLength: old.log.length,
        body: JSON.stringify({ playerId: "a", engine, command }),
      },
    ]);
    expect(rebuild(rows, old, old.log.length)).toEqual(old);
  }
  expect(
    applyCommand(start, "a", command).decision!.options.some(
      (o) => o.id === "skip",
    ),
  ).toBe(true);
});

it("复盘动员配套体系还是放置影响力时的对局，之后的指令按替换结算", () => {
  const start = createGame(seats, { seed: 7 });
  start.phase = "actions";
  start.players[0].city = "B-01";
  start.decision = null;
  start.queue = [];
  start.patterns = ["mobilize"];
  start.players[0].claims = [{ patternId: "mobilize", cooldown: 0, uses: -1 }];
  const special: Command = { type: "special", patternId: "mobilize" };
  const { mobilizePlaces: _, ...asked } = applyCommand(
    { ...start, mobilizePlaces: true },
    "a",
    special,
  );
  expect(asked.decision!.kind).toBe("place");
  expect(asked.log.at(-1)!.text).toContain("放置 1 个影响力");
  const rows = (engine: string) =>
    numbered([
      snapshotRow("start", start),
      {
        kind: "command" as const,
        logLength: asked.log.length,
        body: JSON.stringify({ playerId: "a", engine, command: special }),
      },
    ]);
  for (const engine of ["v0.26", "v0.28"])
    expect(rebuild(rows(engine), asked, asked.log.length)).toEqual(asked);
  for (const engine of ["v0.28.1", "v0.29"])
    expect(rebuild(rows(engine), asked, asked.log.length)).toBeNull();
});

it("复盘拓荒企业家第一回合 B 还是放置两个影响力时的对局，新局只放置一个", () => {
  const start = createGame(seats, { seed: 7, oripathy: true, expert: true });
  start.players[0].oripathy!.entrepreneur = "pioneer";
  start.round = 1;
  start.phase = "select";
  start.parallel = null;
  start.queue = [];
  start.decision = {
    playerId: "a",
    kind: "o:dilemma",
    title: "企业家抉择",
    options: [
      {
        id: "B",
        label: "B 方案",
        steps: [
          { kind: "o:dilemma-at", actor: "a", data: { round: 1, side: "B" } },
        ],
      },
    ],
  };
  const play = (two: boolean) => {
    const commands: Command[] = [{ type: "choose", optionId: "B" }];
    const first = structuredClone(start);
    if (two) first.legacyCards032 = true;
    const states = [applyCommand(first, "a", commands[0])];
    delete states[0].legacyCards032;
    while (states.at(-1)!.decision?.kind === "place") {
      const command: Command = {
        type: "choose",
        optionId: states.at(-1)!.decision!.options[0].id,
      };
      commands.push(command);
      states.push(applyCommand(states.at(-1)!, "a", command));
    }
    return { commands, states };
  };
  const rows = (
    engine: string,
    { commands, states }: ReturnType<typeof play>,
  ) =>
    numbered([
      snapshotRow("start", start),
      ...commands.map((command, i) => ({
        kind: "command" as const,
        logLength: states[i].log.length,
        body: JSON.stringify({ playerId: "a", engine, command }),
      })),
    ]);
  const then = play(true);
  const now = play(false);
  expect(then.commands).toHaveLength(3);
  expect(now.commands).toHaveLength(2);
  const old = then.states.at(-1)!;
  for (const engine of ["v0.26", "v0.28", "v0.28.1", "v0.29"])
    expect(rebuild(rows(engine, then), old, old.log.length)).toEqual(old);
  expect(rebuild(rows("v0.32.1", then), old, old.log.length)).toBeNull();
  const fresh = now.states.at(-1)!;
  expect(rebuild(rows("v0.32.1", now), fresh, fresh.log.length)).toEqual(fresh);
});

it("复盘城市化区域黄色还是得分时的对局，新局得至纯源石", () => {
  const start = createGame(seats, { seed: 7, oripathy: true, expert: true });
  const p = start.players[0];
  p.oripathy!.entrepreneur = "martin";
  p.built = { "0": { cardId: "core", used: false } };
  start.parallel = null;
  start.queue = [];
  start.decision = {
    playerId: "a",
    kind: "fixture",
    title: "入场效果",
    options: [
      {
        id: "go",
        label: "结算",
        steps: [
          {
            kind: "o:urban-entry",
            actor: "a",
            data: { cardId: "o-urban-yellow" },
          },
        ],
      },
    ],
  };
  const command: Command = { type: "choose", optionId: "go" };
  const { legacyCards: _, ...then } = applyCommand(
    { ...start, legacyCards: true },
    "a",
    command,
  );
  const now = applyCommand(start, "a", command);
  const { score, prime } = p.wallet;
  expect(then.players[0].wallet).toMatchObject({ score: score + 1, prime });
  expect(now.players[0].wallet).toMatchObject({ score, prime: prime + 1 });
  const rows = (engine: string, after: GameState) =>
    numbered([
      snapshotRow("start", start),
      {
        kind: "command" as const,
        logLength: after.log.length,
        body: JSON.stringify({ playerId: "a", engine, command }),
      },
    ]);
  for (const engine of ["v0.29", "v0.32.1", "v0.32.1-cleanup"])
    expect(rebuild(rows(engine, then), then, then.log.length)).toEqual(then);
  for (const engine of ["v0.33-cards", "v0.33-fan"])
    expect(rebuild(rows(engine, now), now, now.log.length)).toEqual(now);
});

it("赫德雷修正前录下的对局按当时的效果重放，之后按新的", () => {
  const start = createGame(seats, {
    seed: 7,
    expansion: true,
    fanCards: ["company-babel"],
  });
  start.phase = "actions";
  start.decision = null;
  start.queue = [];
  start.first = 1;
  start.active = 0;
  const p = start.players[0];
  p.city = "B-01";
  p.selected = "fan-babel-hoederer";
  p.fanDual = { round: start.round, source: "测试" };
  p.wallet.cash = 0;
  const command: Command = { type: "role", mode: "strategy-tactic" };
  const { legacyFan: _, ...then } = applyCommand(
    { ...start, legacyFan: true },
    "a",
    command,
  );
  const now = applyCommand(start, "a", command);
  expect(then.players[0].wallet.cash).toBe(10);
  expect(now.players[0].wallet.cash).toBe(0);
  for (const [engine, after] of [
    ["v0.32.1-cleanup", then],
    ["v0.33-cards", then],
    ["v0.33-fan", now],
  ] as const)
    expect(
      rebuild(
        numbered([
          snapshotRow("start", start),
          {
            kind: "command" as const,
            logLength: after.log.length,
            body: JSON.stringify({ playerId: "a", engine, command }),
          },
        ]),
        after,
        after.log.length,
      ),
    ).toEqual(after);
});

it("被移除的标记先选去处：之前录下的对局按当时的顺序重放，之后按新的", () => {
  const start = createGame(seats, {
    seed: 7,
    expansion: true,
    oripathy: true,
    expert: true,
  });
  const p = start.players[0];
  const road = start.board.roads.find(
    (r) => start.sites[r.id].slots.length > 1,
  )!.id;
  start.phase = "actions";
  start.queue = [];
  p.city = null;
  p.oripathy!.entrepreneur = "agnes";
  p.oripathy!.dilemmas = [{ round: 3, side: "A", used: false, marker: false }];
  p.persistent = [{ roleId: "dorothy", markers: 0, stash: [] }];
  start.sites[road].slots = ["a", "a"];
  start.decision = null;
  p.tokenLimit -= projectView(start, "a").players[0].availableMarkers;
  start.decision = {
    playerId: "a",
    title: "测试",
    kind: "fixture",
    options: [
      {
        id: "go",
        label: "结算",
        steps: [
          {
            kind: "public-road-at",
            actor: "a",
            data: { road, noCompensation: true },
          },
        ],
      },
    ],
  };
  const go: Command = { type: "choose", optionId: "go" },
    keep: Command = { type: "choose", optionId: "yes" };
  const play = (legacy: boolean) => {
    const states = [go, keep].reduce<GameState[]>(
      (all, command) => {
        const { legacySettle: _, ...next } = applyCommand(
          { ...all.at(-1)!, ...(legacy ? { legacySettle: true } : {}) },
          "a",
          command,
        );
        return [...all, next];
      },
      [start],
    );
    return states.slice(1);
  };
  const [then, now] = [play(true), play(false)];
  expect(then[1].decision!.kind).toBe("o:commands");
  expect(now[1].decision!.kind).toBe("capture");
  for (const [engine, states] of [
    ["v0.29", then],
    ["v0.33-fan", then],
    ["v0.33.2-fan", then],
    ["v0.34-settle", now],
  ] as const)
    expect(
      rebuild(
        numbered([
          snapshotRow("start", start),
          ...[go, keep].map((command, i) => ({
            kind: "command" as const,
            logLength: states[i].log.length,
            body: JSON.stringify({ playerId: "a", engine, command }),
          })),
        ]),
        states[1],
        states[1].log.length,
      ),
    ).toEqual(states[1]);
});

it("两条线都写过的 v0.32.1 各按当时的规则复盘，改过的说明仍显示原文", () => {
  const start = createGame(seats, { seed: 7, oripathy: true });
  start.phase = "actions";
  start.decision = null;
  start.queue = [];
  start.first = 1;
  start.active = 0;
  const p = start.players[0];
  p.city = "B-01";
  p.selected = "silverash";
  start.sites["B-01"].slots[0] = "a";
  const command: Command = { type: "role", mode: "tactic" };
  const play = (flags: Partial<GameState>, text?: string) => {
    const after = { ...applyCommand({ ...start, ...flags }, "a", command) };
    for (const flag of Object.keys(flags) as (keyof GameState)[])
      delete after[flag];
    const commands = [command];
    const states: GameState[] = [
      text
        ? {
            ...after,
            log: after.log.map((e) => ({
              ...e,
              text: e.text.replace(
                "依次移除每位玩家各 1 个影响力（包括自己），再放置 2 个影响力；一次性。",
                text,
              ),
            })),
          }
        : after,
    ];
    while (states.at(-1)!.decision?.playerId === "a" && commands.length < 9) {
      const next: Command = {
        type: "choose",
        optionId: states.at(-1)!.decision!.options[0].id,
      };
      const then = {
        ...applyCommand({ ...states.at(-1)!, ...flags }, "a", next),
      };
      for (const flag of Object.keys(flags) as (keyof GameState)[])
        delete then[flag];
      commands.push(next);
      states.push(then);
    }
    const rows = numbered([
      snapshotRow("start", start),
      ...commands.map((command, i) => ({
        kind: "command" as const,
        logLength: states[i].log.length,
        body: JSON.stringify({ playerId: "a", engine: "v0.32.1", command }),
      })),
    ]);
    return { rows, last: states.at(-1)! };
  };
  const fan = play(
    { legacyCards032: true, settled032: "pioneer" },
    "移除每位玩家一个影响力；一次性。",
  );
  const upstream = play({});
  expect(upstream.rows.length).toBe(fan.rows.length + 2);
  for (const { rows, last } of [fan, upstream]) {
    const shown = rebuild(rows, last, last.log.length)!;
    expect(shown.log).toEqual(last.log);
    expect(shown.players).toEqual(last.players);
    expect(shown.sites).toEqual(last.sites);
    expect(shown.legacyCards032).toBeUndefined();
    expect(shown.settled032).toBeUndefined();
  }
});

it("双人局后手以前必须放置影响力，复盘保留当时的提问", () => {
  const start = createGame(seats.slice(0, 2), { seed: 7 });
  start.phase = "setup";
  start.first = 1;
  start.queue = [{ kind: "start-round", actor: "b", data: {} }];
  start.decision = {
    kind: "place",
    playerId: "a",
    title: "放置影响力 · 剩 1 次",
    options: [
      {
        id: "A-1:0",
        label: "A-1",
        steps: [{ kind: "place-at", actor: "a", data: { slot: "A-1:0" } }],
      },
    ],
  };
  const command: Command = { type: "choose", optionId: "A-1:0" };
  const { legacySecondSeat: _, ...then } = applyCommand(
    { ...start, legacySecondSeat: true },
    "a",
    command,
  );
  const now = applyCommand(start, "a", command);
  expect(now.log.map((e) => e.text).join()).toContain("后手可放置");
  expect(then.log.map((e) => e.text).join()).not.toContain("后手可放置");
  for (const [engine, after] of [
    ["v0.29", then],
    ["v0.32.1", then],
    ["v0.33-fan", then],
    ["v0.33.2-fan", now],
  ] as const)
    expect(
      rebuild(
        numbered([
          snapshotRow("start", start),
          {
            kind: "command" as const,
            logLength: after.log.length,
            body: JSON.stringify({ playerId: "a", engine, command }),
          },
        ]),
        after,
        after.log.length,
      ),
    ).toEqual(after);
});

it.each([false, true])(
  "旧局跨版本保存后继续人机行动和回放，感染者 %s",
  (oripathy) => {
    let state = createGame(seats, { seed: 442, oripathy, expansion: true });
    const rows: HistoryRow[] = [{ seq: 1, ...snapshotRow("start", state) }];
    let old = state;
    for (let i = 0; i < 12; i++) {
      const player = state.players.find(
        (p) => getLegalActions(state, p.id).length,
      )!;
      const command = chooseBotCommand(projectView(state, player.id))!;
      state = applyCommand(state, player.id, command);
      const row = commandRow(state, player.id, command);
      if (i < 6) row.body = row.body.replace('"v0.34-settle"', '"v0.33.2-fan"');
      rows.push({ ...row, seq: rows.length + 1 });
      if (i === 5) old = state = JSON.parse(JSON.stringify(state));
    }
    expect(rebuild(rows, state, old.log.length)).toEqual(old);
    expect(rebuild(rows, state, state.log.length)).toEqual(state);
  },
);
