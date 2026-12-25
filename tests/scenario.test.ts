import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  bannable,
  BAN_KINDS,
  inspectRules,
  readScenario,
  RED_RANGE,
  RULE_NUMBERS,
  ruleDifferences,
  SCENARIO_FORMAT,
  tableShortages,
  tidyRules,
} from "../packages/rules/src/scenario.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import type { GameState, TableRules } from "../packages/rules/src/types.ts";
import { rebuild } from "../apps/server/src/history.ts";
import { breathe, MODES, playOut, seats } from "./fixtures/table-rules.ts";

const start = (n: number, rules?: TableRules, mode = MODES.企业) =>
  createGame(seats(n), { ...mode, seed: 3, rules });
/** Plays until the first turn of a round. */
function until(g: GameState, round: number) {
  const command = (state: GameState) => {
    const id = state.players
      .map((p) => p.id)
      .find((v) => getLegalActions(state, v).length)!;
    const all = getLegalActions(state, id);
    const end = all.find((a) => a.command.type === "end");
    return [id, (end ?? all[0]).command] as const;
  };
  for (let i = 0; i < 4000; i++) {
    if (g.phase === "actions" && g.round >= round && !g.decision) return g;
    g = applyCommand(g, ...command(g));
  }
  throw new Error("走不到这一回合");
}

describe("改数值", () => {
  it("回合数和轮数按剧本走", () => {
    const rounds = new Set<string>();
    const g = playOut(3, MODES.企业, { rounds: 5, laps: 3 }, 1, (s) => {
      if (s.phase === "actions") rounds.add(`${s.round}-${s.lap}`);
    });
    expect(g.round).toBe(5);
    expect(rounds.size).toBe(15);
    expect(g.winners.length).toBeGreaterThan(0);
    const short = new Set<number>();
    playOut(2, MODES.基础, { rounds: 4, laps: 1 }, 1, (s) => {
      if (s.phase === "actions") short.add(s.lap);
    });
    expect([...short]).toEqual([1]);
  });
  it("起始金券、标记、供应区和样式张数", () => {
    const g = until(
      start(3, {
        funds: { 3: [30, 31, 32] },
        tokens: 40,
        supply: 8,
        patterns: [6, 3],
      }),
      1,
    );
    const plain = until(start(3), 1);
    const cash = (s: GameState) => s.players.map((p) => p.wallet.cash);
    expect(cash(g).map((v, i) => v - cash(plain)[i])).toEqual([20, 19, 14]);
    expect(g.players.map((p) => p.tokenLimit)).toEqual([40, 40, 40]);
    expect(g.market).toHaveLength(8);
    expect(g.patterns).toHaveLength(9);
    // Another player count keeps the printed funds.
    expect(cash(until(start(2, { funds: { 3: [30, 31, 32] } }), 1))).toEqual(
      cash(until(start(2), 1)),
    );
  });
  it("城市移动花费", () => {
    const priced = (cityCost?: number) => {
      const g = structuredClone(
        until(start(3, cityCost === undefined ? undefined : { cityCost }), 1),
      );
      const p = g.players[g.active];
      p.wallet.ore = 9;
      const main = () =>
        getLegalActions(g, p.id).filter((a) => /城市移动/.test(a.label));
      const labels = main().map((a) => a.label);
      p.wallet.ore = Math.max(0, (cityCost ?? 3) - 1);
      return [labels.join(), main().length] as const;
    };
    expect(priced()[0]).toContain("支付 3 源石");
    expect(priced()[1]).toBe(0);
    expect(priced(5)[0]).toContain("支付 5 源石");
    expect(priced(5)[1]).toBe(0);
    expect(priced(0)[0]).toContain("支付 0 源石");
  });
  it("红区开放回合，连同那一回合的企业提升", () => {
    const upgrades = (redZone?: number) => {
      const seen = new Set<number>();
      playOut(
        3,
        MODES.企业,
        redZone ? { redZone: { 3: redZone } } : undefined,
        2,
        (s) => {
          if (
            s.phase === "select" &&
            s.queue.filter((q) => q.kind === "upgrade").length === 2
          )
            seen.add(s.round);
        },
      );
      return [...seen];
    };
    expect(upgrades()).toEqual([5]);
    expect(upgrades(2)).toEqual([2]);
    expect(upgrades(12)).toEqual([]);
  });
  it("第 7 回合以后不再抉择，短局轮不到后面的抉择", () => {
    const rounds = (n: number) =>
      playOut(3, MODES.企业家, { rounds: n }, 2).players.map((p) =>
        p.oripathy!.dilemmas.map((d) => d.round),
      );
    expect(rounds(12)).toEqual(Array(3).fill([1, 3, 5, 7]));
    expect(rounds(6)).toEqual(Array(3).fill([1, 3, 5]));
  }, 60000);
  it("开局日志写明改了什么，没改就不写", () => {
    const told = (g: GameState) =>
      g.log.filter((e) => e.text.startsWith("本局改了规则"));
    expect(told(start(3))).toEqual([]);
    expect(told(start(3, { rounds: 6 }))[0].text).toContain("总回合数 6 回合");
    expect(projectView(start(3, { rounds: 6 }), "a").rules).toEqual({
      rounds: 6,
    });
  });
});

describe("每一项改到最小和最大，人机都能打完", () => {
  const games: [string, TableRules][] = [
    ...Object.entries(RULE_NUMBERS).flatMap(([key, { low, high }]) =>
      [low, high].map((n): [string, TableRules] => [
        `${key} ${n}`,
        { [key]: n },
      ]),
    ),
    ["patterns 少", { patterns: [1, 0] }],
    ["patterns 多", { patterns: [8, 4] }],
    ["funds 0", { funds: { 3: [0, 0, 0] } }],
    ["funds 60", { funds: { 3: [60, 60, 60] } }],
    ...RED_RANGE.map((n): [string, TableRules] => [
      `redZone ${n}`,
      { redZone: { 3: n } },
    ]),
  ];
  it.each(games)(
    "%s",
    (_, rules) => {
      expect(playOut(3, MODES.企业, rules).phase).toBe("finished");
    },
    60000,
  );
  it.each([2, 4])(
    "全部调小、全部调大，%i 人企业家局",
    async (n) => {
      const all = (i: 0 | 1): TableRules => ({
        ...Object.fromEntries(
          Object.entries(RULE_NUMBERS).map(([key, v]) => [
            key,
            i ? v.high : v.low,
          ]),
        ),
        patterns: i ? [8, 4] : [1, 0],
        redZone: { [n]: RED_RANGE[i] },
      });
      for (const i of [0, 1] as const) {
        expect(playOut(n, MODES.企业家, all(i)).phase).toBe("finished");
        await breathe();
      }
    },
    120000,
  );
});

describe("禁用卡", () => {
  const banned = [
    ...["liskarm", "mountain"],
    ...bannable("role")
      .slice(-3)
      .map((c) => c.id),
    ...bannable("facility")
      .slice(0, 4)
      .map((c) => c.id),
    bannable("pattern")[0].id,
    ...bannable("company")
      .slice(0, 3)
      .map((c) => c.id),
    bannable("entrepreneur")[0].id,
  ];
  it.each([2, 3, 4])(
    "%i 人局里整局都不出现",
    (n) => {
      playOut(n, MODES.企业家, { banned }, n, (g) => {
        const cards = [
          ...g.market.map((v) => v.split("@")[0]),
          ...g.facilityDeck.map((v) => v.split("@")[0]),
          ...g.operativeDeck,
          ...g.enterpriseDeck,
          ...g.activeEnterprises,
          ...g.patterns,
          ...g.oripathy!.entrepreneurs,
          ...g.players.flatMap((p) => [
            ...p.hand,
            ...p.discard,
            ...p.removed,
            p.selected ?? "",
            p.oripathy!.entrepreneur ?? "",
            ...Object.values(p.built).map((b) => b.cardId),
          ]),
        ];
        const found = banned.filter((id) => cards.includes(id));
        if (found.length) throw new Error(`第 ${g.round} 回合出现了 ${found}`);
      });
    },
    60000,
  );
  it("初始角色禁几张，就少放回几张", () => {
    const hand = (ids: string[]) =>
      until(start(3, { banned: ids }), 1).players[0];
    const size = (p: GameState["players"][number]) =>
      p.hand.length + p.discard.length + (p.selected ? 1 : 0);
    expect(size(hand([]))).toBe(size(hand(["liskarm"])));
    expect(size(hand(["liskarm", "elysium"]))).toBe(size(hand([])));
    expect(size(hand(["liskarm", "elysium", "texas"]))).toBe(
      size(hand([])) - 1,
    );
  });
  it("企业不够每人看两家时，人人仍有得选", () => {
    const ids = bannable("company").filter((c) => c.needs === "expansion");
    const g = start(4, { banned: ids.slice(0, 4).map((c) => c.id) });
    expect(getLegalActions(g, g.players[0].id)).toHaveLength(1);
    expect(until(g, 1).activeEnterprises).toHaveLength(4);
  });
  it("禁到不够用时开不了局，并说出缺哪一类", () => {
    const all = (kind: (typeof BAN_KINDS)[number]["id"]) =>
      bannable(kind).map((c) => c.id);
    for (const [kind, text] of [
      ["role", "初始角色"],
      ["facility", "设施"],
      ["pattern", "样式"],
      ["company", "合作企业"],
      ["entrepreneur", "企业家"],
    ] as const) {
      const rules = { banned: all(kind) };
      expect(tableShortages(rules, MODES.企业家).join()).toContain(text);
      expect(() => start(3, rules, MODES.企业家 as never)).toThrow(text);
    }
    expect(
      tableShortages(
        { patterns: [8, 4], banned: ["military", "efficient"] },
        MODES.企业,
      ).join(),
    ).toMatch(/一级样式只剩 7 张.*二级样式只剩 3 张/);
  });
  it("替换被禁官方卡的自制卡照常进场", () => {
    const hash = registerPack({
      format: "nomad-diy/2",
      name: "替身",
      images: {},
      cards: [{ ...EXAMPLES["role-221"], replaces: "liskarm" }],
    });
    const g = createGame(seats(3), {
      expansion: true,
      seed: 3,
      fanCards: [moduleId(hash, EXAMPLES["role-221"].id)],
      rules: { banned: ["liskarm"] },
    });
    expect(g.players[0].hand.some((id) => id.startsWith(`fan-m${hash}`))).toBe(
      true,
    );
    expect(g.players[0].hand).not.toContain("liskarm");
  });
});

describe("剧本文件", () => {
  const file = (rules: unknown, more = {}) => ({
    format: SCENARIO_FORMAT,
    name: "快局",
    rules,
    ...more,
  });
  it("存下来再读回来一样，和官方相同的项不写", () => {
    const read = readScenario(
      JSON.stringify(file({ rounds: 6, laps: 2, redZone: { 4: 3, 3: 5 } })),
    );
    expect(read.rules).toEqual({ rounds: 6, redZone: { 4: 3 } });
    expect(readScenario(JSON.stringify(read))).toEqual(read);
  });
  it("坏文件不收", () => {
    for (const bad of [
      "{",
      null,
      [],
      { format: "nomad-diy/2", name: "x", rules: {} },
      file({}, { name: "" }),
      file({}, { name: "长".repeat(40) }),
      file({}, { run: "alert(1)" }),
      file({ rounds: 99 }),
      file({ rounds: 5.5 }),
      file({ rounds: "8" }),
      file({ speed: 2 }),
      file({ constructor: 1 }),
      file({ patterns: [4] }),
      file({ funds: { 3: [1, 2] } }),
      file({ funds: { 5: [1, 2, 3, 4] } }),
      file({ funds: { 7: [1, 2, 3, 4, 5, 6, 7] } }),
      file({ redZone: 3 }),
      file({ banned: ["nobody"] }),
      file({ banned: ["core"] }),
      file({ banned: ["liskarm", "liskarm"] }),
      file({ banned: "liskarm" }),
    ])
      expect(() => readScenario(bad), JSON.stringify(bad)).toThrow();
    expect(() => start(3, { rounds: 99 })).toThrow("规则设置有误");
  });
  it("差别清单按人数列出", () => {
    const rules: TableRules = {
      rounds: 6,
      redZone: { 2: 8, 4: 3 },
      banned: ["liskarm"],
    };
    expect(inspectRules(rules)).toEqual([]);
    expect(ruleDifferences(rules, 4).map((v) => [v.label, v.to])).toEqual([
      ["总回合数", "6 回合"],
      ["红区开放", "第 3 回合"],
      ["禁用", "雷蛇"],
    ]);
    expect(ruleDifferences(rules, 2)[1].to).toBe("整局不开放");
    expect(ruleDifferences(rules)).toHaveLength(4);
    expect(ruleDifferences(undefined)).toEqual([]);
    expect(tidyRules({ rounds: 8 })).toBeUndefined();
  });
  it("历史对局按这局自己的规则重放", () => {
    let g = start(3, { rounds: 4, laps: 1, cityCost: 1 });
    const row = (kind: string, body: unknown, state: GameState) =>
      ({
        seq: 0,
        kind,
        logLength: state.log.length,
        body: JSON.stringify(body),
      }) as never;
    const rows = [row("start", g, g)];
    while (g.phase !== "finished") {
      const id = g.players
        .map((p) => p.id)
        .find((v) => getLegalActions(g, v).length)!;
      const all = getLegalActions(g, id);
      const { command } = all.find((a) => a.command.type === "end") ?? all[0];
      g = applyCommand(g, id, command);
      rows.push(
        row("command", { playerId: id, command, engine: "v0.33.2-fan" }, g),
      );
    }
    const last = rebuild(rows, g, g.log.length)!;
    expect(last.round).toBe(4);
    expect(last.finalScores).toEqual(g.finalScores);
    expect(rebuild(rows, g, Math.floor(g.log.length / 2))!.rules).toEqual(
      g.rules,
    );
  });
});
