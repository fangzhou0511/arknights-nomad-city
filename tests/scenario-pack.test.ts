import { describe, expect, it } from "vitest";
import {
  applyCommand,
  getLegalActions,
  projectView,
  regionStandings,
  rankedScores,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { officialEvents } from "../packages/rules/src/mods/official-events.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import { shortages, tableRules } from "../packages/rules/src/scenario.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import {
  FAN_CARDS,
  fanMode,
  fanSelection,
  syncPackCards,
} from "../packages/shared/fan-cards.ts";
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
import { acting, MODES } from "./fixtures/table-rules.ts";

describe("流程", () => {
  const TIMES = ["round", "turn", "harvest", "cleanup", "end"] as const;
  it("每个时机只触发一次，中途存档重启也不重复", () => {
    const cards = install({
      rules: { rounds: 4 },
      moments: TIMES.map((at) => ({
        name: at,
        at,
        text: at,
        do: [
          { do: "log", text: `${at} {round} {me.name}` },
          {
            do: "choose",
            title: at,
            options: [
              { label: "甲", then: [{ do: "gain", res: { cash: 1 } }] },
              { label: "乙", then: [] },
            ],
          },
          { do: "log", text: `${at} {round} {me.name} 完` },
        ],
      })),
    });
    for (const restart of [false, true]) {
      let g = start(3, cards);
      const roll = random(5);
      for (let i = 0; g.phase !== "finished" && i < 6000; i++) {
        if (restart) g = JSON.parse(JSON.stringify(g));
        g = applyCommand(g, ...move(g, roll));
      }
      const lines = logs(g).filter((t) =>
        /^(round|turn|harvest|cleanup|end) \d/.test(t),
      );
      for (const at of TIMES)
        for (const round of [1, 2, 3, 4])
          for (const p of g.players)
            for (const tail of ["", " 完"])
              expect(
                lines.filter((t) => t === `${at} ${round} ${p.name}${tail}`),
                `${at} ${round} ${p.name}`,
              ).toHaveLength(at === "turn" ? 2 : 1);
      expect(lines).toHaveLength(4 * 3 * 2 * 6);
    }
    expect(trouble).toEqual([]);
  });
  it("只做一次的效果由起始玩家做，收益写明来源", () => {
    const cards = install({
      moments: [
        {
          name: "补给船",
          at: "round",
          once: true,
          when: "round == 2",
          text: "第 2 回合开始时起始玩家得 9 金券。",
          do: [{ do: "gain", res: { cash: 9 } }],
        },
      ],
    });
    const g = until(start(3, cards), (s) => s.round === 2);
    const event = g.log.filter((e) => e.text === "剧本 · 补给船");
    expect(event.map((e) => e.actor)).toEqual([g.players[g.first].id]);
    expect(g.cause ?? null).toBeNull();
  });
  it("人人可用的行动：条件、次数、主要行动", () => {
    const cards = install({
      actions: [
        {
          id: "beg",
          label: "求助",
          timing: "quick",
          when: "me.cash < 100",
          limit: 2,
          per: "round",
          text: "每回合两次，得 1 金券。",
          do: [{ do: "gain", res: { cash: 1 } }],
        },
        {
          id: "work",
          label: "打工",
          timing: "main",
          text: "得 8 金券。",
          do: [{ do: "gain", res: { cash: 8 } }],
        },
      ],
    });
    let g = until(
      start(2, cards),
      (s) => s.phase === "actions" && !s.decision && !s.queue.length,
    );
    const id = acting(g)!;
    const cash = () => g.players.find((p) => p.id === id)!.wallet.cash;
    const has = (name: string) =>
      getLegalActions(g, id).some((a) => a.id === `table:${name}`);
    const act = (name: string) =>
      (g = applyCommand(g, id, { type: "ability", action: `table:${name}` }));
    const before = cash();
    act("beg");
    act("beg");
    expect(has("beg")).toBe(false);
    expect(() => act("beg")).toThrow();
    act("work");
    expect(cash()).toBe(before + 10);
    expect(g.mainDone).toBe(true);
    expect(has("work")).toBe(false);
    // The second turn of the round still counts, the next round does not.
    g = until(g, (s) => s.lap === 2 && acting(s) === id && !s.decision);
    expect([has("beg"), has("work")]).toEqual([false, true]);
    g = until(
      g,
      (s) =>
        s.round === 2 &&
        s.phase === "actions" &&
        acting(s) === id &&
        !s.decision,
    );
    expect(has("beg")).toBe(true);
  });
  it("提前结束能正常结算，回合数不变", () => {
    const cards = install({
      end: { when: "round >= 3", text: "第三回合打完" },
    });
    const g = botGame(3, cards, MODES.企业, 2);
    expect(g.round).toBe(3);
    expect(g.finalScores).toHaveLength(3);
    expect(g.winners.length).toBeGreaterThan(0);
    expect(logs(g)).toContain("提前结束：第三回合打完");
  });
  it("投票：别人看不到投了什么，回合结束就忘掉", () => {
    const { fair } = SCENARIO_EXAMPLES;
    const hash = registerPack(pack(fair));
    const id = moduleId(hash, fair.id);
    let g = until(
      start(3, [id], MODES.感染者),
      (s) => !!s.decision?.title.startsWith("集市议会"),
    );
    const first = g.decision!.playerId;
    const others = g.players.map((p) => p.id).filter((v) => v !== first);
    for (const v of others)
      expect(JSON.stringify(projectView(g, v))).not.toContain("修路 · 每人");
    g = applyCommand(g, first, {
      type: "choose",
      optionId: g.decision!.options[1].id,
    });
    const vote = (viewer: string) =>
      projectView(g, viewer).players.find((p) => p.id === first)!.fanState![id]
        .投票;
    expect(vote(first)).toBe("路");
    expect(vote(others[0])).toEqual({ hidden: 1 });
    g = until(g, (s) => s.round === 4);
    expect(g.players.map((p) => p.fanState?.[id]?.投票)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(logs(g).filter((t) => t.startsWith("集市议会决定"))).toHaveLength(1);
  });
  it("不把没抽到的事件和牌堆发给任何人", () => {
    const cards = install({
      events: {
        cards: officialEvents().map((e) => ({
          ...e,
          id: `x-${e.id}`,
          name: `秘密${e.name}`,
        })),
      },
    });
    const g = start(4, cards);
    const shown = g.players.map((p) => JSON.stringify(projectView(g, p.id)));
    for (const text of shown) {
      expect(text).not.toContain("eventDecks");
      const names = new Set(text.match(/秘密[^ "·，]*/g));
      expect(names.size).toBeLessThan(5);
    }
  });
});

describe("计分", () => {
  const board = () =>
    structuredClone(until(start(4, undefined), (s) => s.phase === "actions"));
  it("资源换分、区块分数和并列按改过的算", () => {
    const g = board();
    for (const site of Object.values(g.sites))
      site.slots = site.slots.map(() => null);
    for (const p of g.players) {
      p.city = null;
      p.wallet = { rock: 10, ore: 10, iron: 10, prime: 3, cash: 21, score: 0 };
    }
    g.sites["A-01"].slots = ["a", null];
    g.sites["E-01"].slots = ["a", "b"];
    expect(scoreGame(g)[0]).toMatchObject({
      regions: { A: 3 },
      resources: { rock: 1, ore: 1, iron: 1, prime: 3 },
      total: 9,
    });
    g.rules = {
      rates: { rock: 5, ore: 0, prime: 2, cash: 10 },
      regionPoints: { A: 7, E: 5 },
      ties: "half",
    };
    expect(scoreGame(g)[0]).toMatchObject({
      regions: { A: 7, E: 2 },
      resources: { rock: 2, iron: 1, prime: 1, cash: 2 },
      total: 15,
    });
    expect(regionStandings(g).find((r) => r.region === "E")).toMatchObject({
      winner: null,
      shared: ["a", "b"],
      points: 2,
    });
    g.rules.ties = "all";
    expect(scoreGame(g)[1].regions).toEqual({ E: 5 });
  });
  it("同分时按改过的顺序比", () => {
    const last = until(
      start(2, undefined, MODES.基础),
      (s) => s.round === 8 && s.phase === "harvest",
    );
    const finish = (rules: GameState["rules"]) => {
      const g = structuredClone(last);
      g.rules = rules;
      for (const site of Object.values(g.sites))
        site.slots = site.slots.map(() => null);
      for (const p of g.players) p.city = null;
      const end = until(g, (s) => {
        if (s.phase !== "finished")
          s.players.forEach((p, i) => {
            p.wallet = {
              rock: i ? 1 : 2,
              ore: 0,
              iron: 0,
              prime: 0,
              cash: i ? 5 : 4,
              score: 6,
            };
          });
        return s.phase === "finished";
      });
      // 对局列表里的名次和胜者用同一套比法
      expect(
        rankedScores(end)
          .filter((line) => line.rank === 1)
          .map((line) => line.playerId),
      ).toEqual(end.winners);
      return end.winners;
    };
    const names = last.players.map((p) => p.id);
    expect(finish(undefined)).toEqual([names[1]]);
    expect(finish({ tieBreak: ["rock"] })).toEqual([names[0]]);
    expect(finish({ tieBreak: [] })).toEqual(names);
  });
  it("自定义计分写进结算，总分等于各项相加", () => {
    const { fair } = SCENARIO_EXAMPLES;
    const id = moduleId(registerPack(pack(fair)), fair.id);
    for (const seed of [1, 2]) {
      const g = botGame(3, [id], MODES.感染者, seed);
      for (const line of g.finalScores) {
        expect(Object.keys(line.script!)).toContain("商队名声");
        const sum = [line.regions, line.resources, line.expert, line.script]
          .flatMap((v) => Object.values(v ?? {}) as number[])
          .reduce((a, b) => a + b, line.ongoing);
        expect(line.total).toBe(sum);
      }
    }
  }, 60000);
  it("剧本自带的数值和房主改的合在一起，房主的优先", () => {
    const cards = install({ rules: { rounds: 5, tokens: 20 } });
    expect(tableRules({ rounds: 6 }, cards)).toEqual({ rounds: 6, tokens: 20 });
    expect(start(2, cards).rules).toEqual({ rounds: 5, tokens: 20 });
  });
});

describe("授勋", () => {
  const { fair } = SCENARIO_EXAMPLES;
  const id = moduleId(registerPack(pack(fair)), fair.id);
  const hash = id.split("-")[1];
  const medal = `fan-m${hash}-market-medal`;
  const permit = `fan-m${hash}-road-permit`;
  const ready = () => {
    const g = structuredClone(
      until(
        start(3, [id], MODES.感染者),
        (s) => s.phase === "actions" && !s.decision && !s.queue.length,
      ),
    );
    const me = acting(g)!;
    g.decision = {
      playerId: me,
      title: "开始",
      kind: "event",
      private: false,
      options: [
        {
          id: "go",
          label: "开始",
          steps: [{ kind: "award-select", actor: me }],
        },
      ],
    };
    return [
      applyCommand(g, me, { type: "choose", optionId: "go" }),
      me,
    ] as const;
  };
  it("和官方的放在一起选，拿走就没有了", () => {
    let [g, me] = ready();
    expect(g.decision!.options.map((o) => o.id)).toEqual([
      "1184",
      "1185",
      "1186",
      "1187",
      medal,
      permit,
    ]);
    const mine = () => g.players.find((p) => p.id === me)!;
    const cash = mine().wallet.cash;
    g = applyCommand(g, me, { type: "choose", optionId: medal });
    expect(mine().wallet.cash).toBe(cash + 5);
    expect(mine().oripathy!.awards).toEqual([medal]);
    expect(g.oripathy!.awards).not.toContain(medal);
    expect(g.oripathy!.awardsTaken).toEqual({ [medal]: me });
    const end = scoreGame(g).find((l) => l.playerId === me)!;
    expect(end.script).toMatchObject({ "授勋 · 集市奖章": 1 });
    const round = g.round;
    g = until(g, (s) => s.round > round);
    expect(
      logs(g).filter((t) => /集市奖章|1 金券/.test(t)).length,
    ).toBeGreaterThan(0);
  });
  it("一次性的用完就弃掉", () => {
    let [g, me] = ready();
    g = applyCommand(g, me, { type: "choose", optionId: permit });
    const action = `table:award:${permit}`;
    expect(getLegalActions(g, me).map((a) => a.id)).toContain(action);
    g = applyCommand(g, me, { type: "ability", action });
    expect(g.decision?.kind).toBe("place");
    expect(g.players.find((p) => p.id === me)!.oripathy!.awards).toEqual([]);
  });
});

describe("挑选和检查", () => {
  it("一局只能有一个剧本，自带授勋的要开感染者之城", () => {
    const a = install({ rules: { rounds: 5 } });
    const b = install({ rules: { rounds: 6 } });
    syncPackCards();
    expect(fanSelection([...a, ...b])).toEqual(b);
    expect(fanSelection([...b, ...a])).toEqual(a);
    expect(shortages(undefined, { fanCards: [...a, ...b] }, 3)).toEqual([
      "一局只能用一个剧本",
    ]);
    const { fair } = SCENARIO_EXAMPLES;
    const id = moduleId(registerPack(pack(fair)), fair.id);
    syncPackCards();
    expect(FAN_CARDS.find((c) => c.id === id)).toMatchObject({
      category: "scenario",
      name: "荒野集市",
    });
    expect(
      fanMode([id], { expansion: false, oripathy: false, expert: false }),
    ).toEqual({ expansion: true, oripathy: true, expert: false });
  });
  it("写错的地方会指出来", () => {
    const check = (scenario: any, more: any = {}) =>
      inspect(
        pack({ id: "bad", kind: "scenario", name: "坏的", scenario, ...more }),
      ).map((p) => `${p.at.replace("cards.0.scenario.", "")}：${p.text}`);
    expect(
      Object.values(SCENARIO_EXAMPLES).flatMap((c) => inspect(pack(c))),
    ).toEqual([]);
    expect(check({})).toEqual(["cards.0.scenario：剧本还没有内容"]);
    expect(check({ rules: { rounds: 99 } }).join()).toContain("rules.rounds");
    expect(check({ end: { when: "nobody > 3", text: "x" } }).join()).toContain(
      "不认识「nobody」",
    );
    expect(
      check({
        moments: [{ name: "a", at: "noon", text: "a", do: [{ do: "fly" }] }],
      }).join(),
    ).toMatch(/没有这种时机.*没有「fly」这种积木/);
    expect(
      check({
        events: {
          cards: [
            {
              id: "e",
              name: "e",
              tier: "pink",
              resource: "cash",
              amount: 9,
              options: [],
            },
          ],
        },
      }),
    ).toHaveLength(4);
    expect(
      check({
        scores: [1, 2].map(() => ({ name: "同名", points: 1, text: "x" })),
      }).join(),
    ).toContain("重复了");
    expect(
      check({ rules: { rounds: 5 } }, { roles: [{ id: "r" }] }).join(),
    ).toContain("剧本要单独做成一项");
  });
});
