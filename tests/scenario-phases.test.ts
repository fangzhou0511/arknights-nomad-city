/** Moved dilemmas, changed harvests, and phases of a scenario's own. */
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { lastRound } from "../packages/rules/src/data.ts";
import type { PhaseDef } from "../packages/rules/src/mods/compile.ts";
import { PHASE_TIMES } from "../packages/rules/src/mods/compile.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import {
  inspectRules,
  ruleDifferences,
} from "../packages/rules/src/scenario.ts";
import type { GameState, TableRules } from "../packages/rules/src/types.ts";
import {
  botGame,
  install,
  logs,
  move,
  pack,
  random,
  start,
  trouble,
  until,
} from "./fixtures/scenario-pack.ts";
import { MODES, playOut } from "./fixtures/table-rules.ts";

const phase = (more: Partial<PhaseDef> = {}): PhaseDef => ({
  name: "交易阶段",
  at: "covered",
  how: "turns",
  laps: 1,
  text: "每人得 1 金券。",
  do: [{ do: "gain", res: { cash: 1 } }],
  ...more,
});
const PROMPT = "交易阶段 · 轮到你";

describe("抉择放在第几回合", () => {
  it("按改过的回合抉择，记的仍是牌面那一次", () => {
    const seen: Record<number, number[]> = {};
    const g = playOut(
      3,
      MODES.企业家,
      { rounds: 9, dilemmas: [2, 3, 0, 9] },
      2,
      (s) => {
        seen[s.round] = s.players[0].oripathy!.dilemmas.map((d) => d.round);
      },
    );
    expect(seen).toMatchObject({ 1: [], 2: [1], 3: [1, 3], 8: [1, 3] });
    expect(g.players.map((p) => p.oripathy!.dilemmas.length)).toEqual([
      3, 3, 3,
    ]);
    expect(seen[9]).toEqual([1, 3, 7]);
  }, 60000);
  it("牌面和说明对得上那一次抉择，两面都能选", () => {
    const cards = install({ rules: { dilemmas: [1, 4, 5, 7] } });
    const moved = until(
      start(3, cards, MODES.企业家),
      (s) => s.round === 4 && s.decision?.kind === "o:dilemma",
    );
    const who = (g: GameState) =>
      g.players.find((p) => p.id === g.decision!.playerId)!.oripathy!
        .entrepreneur;
    const official = until(
      start(3, undefined, MODES.企业家),
      (s) =>
        s.round === 3 &&
        s.decision?.kind === "o:dilemma" &&
        who(s) === who(moved),
    );
    const faces = (g: GameState) =>
      g.decision!.options.map((o) => [o.label, o.image]);
    expect(faces(moved)).toEqual(faces(official));
    expect(moved.decision!.title).toContain("第 4 回合");
    expect(moved.decision!.title).toContain("牌面第 3 回合");
    const me = moved.decision!.playerId;
    for (const optionId of ["A", "B"]) {
      const next = applyCommand(moved, me, { type: "choose", optionId });
      expect(
        next.players.find((p) => p.id === me)!.oripathy!.dilemmas.at(-1),
      ).toMatchObject({ round: 3, side: optionId });
    }
  });
  it("写错的不收，差别写得清楚", () => {
    const bad = (dilemmas: unknown) =>
      inspectRules({ dilemmas }).map((v) => v.at);
    expect(bad([1, 3, 5, 7])).toEqual([]);
    expect(bad([0, 0, 0, 0])).toEqual([]);
    expect(bad([2, 0, 3, 0])).toEqual([]);
    for (const v of [[1, 3, 5], [3, 3, 5, 7], [5, 0, 4, 7], [1, 3, 5, 13], 3])
      expect(bad(v), JSON.stringify(v)).not.toEqual([]);
    expect(
      ruleDifferences({ dilemmas: [2, 3, 0, 9] }, 3).map((v) => [
        v.label,
        v.to,
      ]),
    ).toEqual([
      ["第一次抉择", "第 2 回合"],
      ["第三次抉择", "不抉择"],
      ["第四次抉择", "整局轮不到"],
    ]);
  });
});

describe("采集", () => {
  const harvests = (g: GameState) =>
    g.log.filter((e) => e.phase === "harvest").length;
  it("每回合采集 0 次：没有采集，角色牌照常收回", () => {
    const g = playOut(3, MODES.感染者, { rounds: 4, harvests: 0 }, 2, (s) =>
      expect(s.parallel?.kind).not.toBe("harvest"),
    );
    expect(logs(g).filter((t) => t === "本回合不采集")).toHaveLength(4);
    expect(harvests(g)).toBe(4);
  }, 60000);
  it("每回合采集 2 次，标题写明第几次", () => {
    const turns = new Set<string>();
    playOut(3, MODES.企业, { rounds: 4, harvests: 2 }, 2, (s) => {
      if (s.parallel?.kind !== "harvest") return;
      turns.add(`${s.round} ${s.parallel.title}`);
      for (const p of s.players) {
        const d = projectView(s, p.id).decision;
        if (d?.kind === "harvest") expect(d.title).toContain(s.parallel.title);
      }
    });
    expect(turns.size).toBe(8);
    expect([...turns][1]).toBe("1 第 2 次采集（共 2 次）");
  }, 60000);
  it("剧本按回合、按玩家决定采几次，超出范围取边上的数", () => {
    const cards = install({
      harvest: {
        times:
          "round == 1 ? 0 : round == 2 ? (me == startPlayer ? 99 : 1) : -5",
        text: "第 2 回合起始玩家多采。",
      },
    });
    const times: Record<number, string[][]> = {};
    let g = start(3, cards);
    const roll = random(4);
    let last = "";
    while (g.round < 4 && g.phase !== "finished") {
      g = JSON.parse(JSON.stringify(applyCommand(g, ...move(g, roll))));
      if (g.parallel?.kind !== "harvest" || g.parallel.id === last) continue;
      last = g.parallel.id;
      (times[g.round] ??= []).push(
        g.parallel.order.filter((id) => g.parallel!.players[id].decision),
      );
    }
    expect(Object.keys(times)).toEqual(["2"]);
    expect(times[2].map((v) => v.length)).toEqual([3, 1, 1]);
    expect(trouble).toEqual([]);
  });
  it("路费按改过的付，收的一方得一样多", () => {
    for (const toll of [0, 5]) {
      const paid = new Set<number>();
      const roll = random(toll + 1);
      let g = start(4, install({ rules: { toll } }));
      while (g.phase !== "finished") {
        const next = applyCommand(g, ...move(g, roll));
        for (const p of g.players)
          for (const o of projectView(g, p.id).decision?.options ?? [])
            for (const v of o.preview?.tolls ?? []) paid.add(v.amount);
        if (g.decision?.kind === "toll")
          for (const o of g.decision.options)
            expect(o.steps[0].data).toMatchObject({ cost: { cash: toll } });
        g = next;
      }
      expect([...paid].sort()).toEqual(toll ? [0, toll] : [0]);
    }
  }, 60000);
});

describe("新阶段", () => {
  it("五个位置各开一次，前后顺序对，存档重启不重复", () => {
    const ats = Object.keys(PHASE_TIMES) as PhaseDef["at"][];
    const cards = install({
      rules: { rounds: 4 },
      phases: ats.map((at, i) =>
        phase({
          name: `阶段${i}`,
          at,
          laps: 2,
          do: [
            {
              do: "choose",
              title: "选",
              options: [
                { label: "甲", then: [{ do: "log", text: `${at} {lap}` }] },
                { label: "乙", then: [{ do: "log", text: `${at} {lap}` }] },
              ],
            },
          ],
        }),
      ),
    });
    for (const restart of [false, true]) {
      let g = start(3, cards);
      const roll = random(5);
      const where: Record<string, Set<string>> = {};
      while (g.phase !== "finished") {
        if (restart) g = JSON.parse(JSON.stringify(g));
        g = applyCommand(g, ...move(g, roll));
        if (g.stage) (where[g.stage.name] ??= new Set()).add(g.phase);
      }
      expect(g.stage).toBeUndefined();
      const lines = g.log.filter((e) => /^\w+ [12]$/.test(e.text));
      expect(lines).toHaveLength(5 * 2 * 3 * 4);
      expect(lines.every((e) => /^阶段\d$/.test(e.stage!))).toBe(true);
      expect(logs(g).filter((t) => t.startsWith("进入「"))).toEqual(
        Array(4)
          .fill(ats.map((_, i) => `进入「阶段${i}」`))
          .flat(),
      );
      expect([...where.阶段1]).toEqual(["select"]);
      expect([...where.阶段2]).toEqual(["harvest"]);
      expect([...where.阶段3]).toEqual(["harvest"]);
      expect([...where.阶段4]).toEqual(["cleanup"]);
    }
    expect(trouble).toEqual([]);
  }, 60000);
  it("可以停手：停了的不再问，全停了就提前结束", () => {
    const cards = install({
      phases: [phase({ pass: true, laps: 3 })],
    });
    let g = until(start(3, cards), (s) => !!s.stage);
    const [a, b, c] = g.players.map((_, i) => g.players[(g.first + i) % 3].id);
    const asked: string[] = [];
    const answer = (optionId: string) => {
      expect(g.decision!.title).toContain(PROMPT);
      asked.push(g.decision!.playerId);
      g = applyCommand(g, g.decision!.playerId, { type: "choose", optionId });
    };
    const cash = (id: string) =>
      g.players.find((p) => p.id === id)!.wallet.cash;
    const before = cash(b);
    for (const v of ["go", "pass", "go"]) answer(v);
    expect(g.stage).toMatchObject({ lap: 2, passed: [b] });
    for (const v of ["pass", "pass"]) answer(v);
    expect(asked).toEqual([a, b, c, a, c]);
    expect(cash(b)).toBe(before);
    expect(g.stage).toBeUndefined();
    expect(g.phase).toBe("actions");
  });
  it("什么时候有、谁能参加、一起选", () => {
    const cards = install({
      phases: [
        phase({ when: "round % 2 == 0", join: "me != startPlayer" }),
        phase({
          name: "表决",
          at: "end",
          how: "once",
          do: [
            {
              do: "together",
              title: "表决",
              options: [
                { label: "是", value: "1" },
                { label: "否", value: "0" },
              ],
              as: "answers",
            },
            { do: "log", text: "表决完" },
          ],
        }),
      ],
    });
    const g = until(start(3, cards), (s) => s.round === 4);
    const own = g.log.filter((e) => e.stage === "交易阶段" && e.actor);
    expect(new Set(own.map((e) => e.round))).toEqual(new Set([2]));
    expect(own).toHaveLength(2);
    expect(logs(g).filter((t) => t === "表决完")).toHaveLength(3);
    expect(trouble).toEqual([]);
  });
  it("秘密选择在阶段里也不外传", () => {
    const cards = install({
      phases: [
        phase({
          do: [
            {
              do: "choose",
              secret: true,
              title: "暗标",
              options: [
                { label: "藏起来的甲", then: [] },
                { label: "藏起来的乙", then: [] },
              ],
            },
          ],
        }),
      ],
    });
    const g = until(start(3, cards), (s) => s.decision?.title === "暗标");
    const owner = g.decision!.playerId;
    for (const p of g.players)
      expect(JSON.stringify(projectView(g, p.id)).includes("藏起来的")).toBe(
        p.id === owner,
      );
  });
  it.each([
    [2, MODES.基础],
    [3, MODES.企业],
    [4, MODES.企业家],
  ])(
    "%i 人局人机都能打完，停手与否都行",
    (n, mode) => {
      const rules: TableRules = {
        harvests: 2,
        toll: 4,
        dilemmas: [2, 4, 6, 8],
      };
      const cards = install({
        rules,
        phases: [
          phase({ pass: true, laps: 9 }),
          phase({ name: "晚市", at: "end", laps: 2 }),
        ],
      });
      const g = botGame(n, cards, mode, 3);
      expect(g.round).toBe(lastRound(g));
      expect(g.winners.length).toBeGreaterThan(0);
      expect(trouble).toEqual([]);
    },
    60000,
  );
  it("写错的不收", () => {
    const check = (phases: unknown, more = {}) =>
      inspect(
        pack({
          id: "x",
          kind: "scenario",
          name: "x",
          scenario: { phases, ...more } as never,
        }),
      ).map((v) => v.at.split(".").slice(3).join("."));
    expect(check([phase()])).toEqual([]);
    expect(check([phase({ at: "turn" as never })])).toEqual(["phases.0.at"]);
    expect(check([phase({ laps: 10 })])).toEqual(["phases.0.laps"]);
    expect(check([phase({ laps: 0 })])).toEqual(["phases.0.laps"]);
    expect(check([phase({ how: "all" as never })])).toEqual(["phases.0.how"]);
    expect(check([phase({ name: "" })]).length).toBeGreaterThan(0);
    expect(check([phase(), phase()])).toEqual(["phases.1.name"]);
    expect(check([phase({ join: "me.cashh" })]).length).toBe(1);
    expect(check(undefined, { harvest: { times: "1" } })).toEqual([
      "harvest.text",
    ]);
  });
  it("不用新功能的剧本里没有多出来的东西", () => {
    const g = until(
      start(3, install({ rules: { rounds: 5 } })),
      (s) => s.round === 2,
    );
    expect("stage" in g).toBe(false);
    expect(g.log.some((e) => "stage" in e)).toBe(false);
    expect(getLegalActions(g, g.players[0].id)).toBeDefined();
  });
});
describe("示例「互市季」", () => {
  const { season } = SCENARIO_EXAMPLES;
  it("写法合格，买卖双方都要对上", () => {
    expect(inspect(pack(season))).toEqual([]);
    const cards = [moduleId(registerPack(pack(season)), season.id)];
    let g = until(
      start(3, cards),
      (s) => !!s.stage && !!s.decision?.title.endsWith("（第 1 / 2 轮）"),
    );
    const buyer = g.decision!.playerId;
    const choose = (optionId: string) =>
      (g = applyCommand(g, g.decision!.playerId, { type: "choose", optionId }));
    g = structuredClone(g);
    for (const p of g.players) p.wallet.rock = 2;
    choose("go");
    const offer = g.decision!.options.find((o) => /买 1 源岩/.test(o.label))!;
    const before = structuredClone(g.players);
    choose(offer.id);
    const asked = g.decision!.playerId;
    expect(asked).not.toBe(buyer);
    choose(g.decision!.options[0].id);
    const cash = (list: GameState["players"], id: string) =>
      list.find((p) => p.id === id)!.wallet.cash;
    expect(cash(g.players, buyer)).toBe(cash(before, buyer) - 4);
    expect(cash(g.players, asked)).toBe(cash(before, asked) + 4);
    const rock = (id: string) =>
      g.players.find((p) => p.id === id)!.wallet.rock;
    expect([rock(buyer), rock(asked)]).toEqual([3, 1]);
  });
  it("四种玩法人机都能打完，两个阶段和采集两次都出现过", () => {
    const cards = [moduleId(registerPack(pack(season)), season.id)];
    for (const [n, mode] of [
      [2, MODES.企业],
      [3, MODES.企业家],
    ] as const) {
      const g = botGame(n, cards, mode, 5, (s) => {
        if (s.parallel?.kind === "harvest" && s.parallel.title)
          expect([4, 8]).toContain(s.round);
      });
      expect(
        logs(g).filter((t) => t === "进入「交易阶段」：玩家之间买卖资源"),
      ).toHaveLength(8);
      expect(
        logs(g).filter((t) => t === "进入「救济阶段」：给金券最少的人补钱"),
      ).toHaveLength(7);
      expect(trouble).toEqual([]);
    }
  }, 60000);
});
