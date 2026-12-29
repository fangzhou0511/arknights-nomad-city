import {
  finishChoice,
  type FinishStats,
} from "../packages/rules/src/bot-final-plan.ts";
import { describe, it, expect } from "vitest";
import { install, start, until } from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";
import {
  projectView,
  applyCommand,
  scoreGame,
  simulateBotStep,
} from "../packages/rules/src/engine.ts";
import {
  facilityReserve,
  openingCounter,
  openingIncome,
} from "../packages/rules/src/bot-response.ts";
import { compareDualPlans } from "../packages/rules/src/bot-dual-plan.ts";
import { placementPlan } from "../packages/rules/src/bot-region-durability.ts";
import { turnSamples } from "../packages/rules/src/bot-extra-action.ts";
import { startingControl } from "../packages/rules/src/bot-starting-control.ts";
import {
  reserveGrant,
  protectTeamPlacement,
  compareTeamSpend,
} from "../packages/rules/src/bot-teams.ts";
import { chooseBotAction, planBotTurn } from "../packages/rules/src/bot.ts";
import { publicGrants } from "../packages/rules/src/mods/public-goals.ts";
import type { TableActionDef } from "../packages/rules/src/mods/compile.ts";

describe("公开短局开局", () => {
  const short = {
    rules: { rounds: 12 },
    end: { when: "round >= 6", text: "六轮结束" },
  };
  it.each([false, true])(
    "首轮选角比较可结算的技能，忽略他人手牌顺序，困难 %s",
    (hard) => {
      const s = until(
        start(2, install(short), MODES.基础, 501001),
        (g) =>
          g.phase === "select" &&
          projectView(g, "a").decision?.kind === "select-role",
      );
      const run = () => {
        const v = projectView(s, "a");
        const ranked = v.actions.map((action, index) => ({
          action,
          index,
          score: 0,
        }));
        compareDualPlans(s, v, ranked, chooseBotAction, hard);
        return ranked.map((r) => [r.action.id, r.score]);
      };
      const original = structuredClone(s);
      const first = run();
      expect(first.some(([, score]) => score !== 0)).toBe(true);
      expect(s).toEqual(original);
      s.players[1].hand.reverse();
      expect(run()).toEqual(first);
      s.round = 2;
      expect(run().every(([, score]) => score === 0)).toBe(true);
    },
  );
  it("两连放接收尾移除只按公开空位和自己的步骤规划", () => {
    const g = until(
      start(2, install(short), MODES.基础, 11),
      (s) => s.phase === "actions" && !s.decision && !s.parallel,
    );
    g.queue = [
      {
        kind: "schedule",
        actor: "a",
        data: {
          at: "cleanup",
          step: { kind: "remove", actor: "a", data: { count: 1, who: "self" } },
        },
      },
    ];
    const slots = Object.entries(g.sites).flatMap(([k, v]) =>
      v.slots.flatMap((p, i) => (p ? [] : [k + ":" + i])),
    );
    g.decision = {
      kind: "place",
      title: "",
      playerId: "a",
      options: slots.map((id) => ({
        id,
        label: id,
        target: id.split(":")[0],
        steps: [
          { kind: "place-at", actor: "a", data: { slot: id } },
          { kind: "place", actor: "a", data: { count: 1 } },
        ],
      })),
    };
    const v = projectView(g, "a"),
      copy = structuredClone(g);
    const plan = placementPlan(v, g, new Set(slots));
    expect(plan?.length).toBe(slots.length);
    expect(plan?.every(Number.isFinite)).toBe(true);
    expect(g).toEqual(copy);
    g.players[1].hand.reverse();
    expect(placementPlan(v, g, new Set(slots))).toEqual(plan);
    g.queue = [];
    expect(placementPlan(v, g, new Set(slots))).toBeUndefined();
  });

  it("同一决策复用首个抽样，后续抽样与原盘独立", () => {
    const s = start(2, install(short), MODES.基础, 11);
    const orig = structuredClone(s);
    const samples = turnSamples(s, "a");
    const first = samples.first();
    expect(samples.first()).toBe(first);
    const second = samples.draw();
    expect(second).not.toBe(first);
    expect(second.players[0]).not.toBe(first.players[0]);
    expect(s).toEqual(orig);
  });
  it("重建费用与后续可用的组合分开估计，末轮没有后续次数", () => {
    const s = until(
      start(2, install(short), MODES.基础, 11),
      (g) => g.phase === "actions" && !g.decision && !g.parallel,
    );
    const p = s.players[0];
    const prior = facilityReserve(s, "a");
    p.built[0] = { cardId: "excavator", used: false };
    expect(facilityReserve(s, "a").replacement).toBeGreaterThan(
      prior.replacement,
    );
    p.claims.push({ patternId: "military", uses: -1, cooldown: 0 });
    expect(facilityReserve(s, "a").opportunities).toBeGreaterThan(
      prior.opportunities,
    );
    s.round = 6;
    expect(facilityReserve(s, "a").opportunities).toBe(0);
  });
  it.each(["normal", "hard"] as const)(
    "%s 只比较合法开局城市，改变暗牌顺序不改变选址",
    (difficulty) => {
      const g = start(2, install(short), MODES.基础, 87501);
      const pick = () =>
        planBotTurn(
          projectView(g, "a"),
          { difficulty, persona: "balanced" },
          undefined,
          "opening",
          g,
        ).action;
      const v = projectView(g, "a"),
        scores = v.actions.map(() => 0);
      startingControl(v, scores, 1);
      expect(new Set(scores).size).toBeGreaterThan(1);
      const action = pick()!;
      expect(v.actions.findIndex((x) => x.id === action.id)).toBe(
        scores.indexOf(Math.max(...scores)),
      );
      g.players[1].hand.reverse();
      expect(pick()?.command).toEqual(action.command);
      const after = until(
        applyCommand(g, "a", action.command),
        (s) => s.decision?.kind === "initial-node",
      );
      const v2 = projectView(after, "b"),
        second = v2.actions.map(() => 0);
      startingControl(v2, second, 1);
      expect(second.every((x) => x === 0)).toBe(true);
    },
  );
  it("按规则结算首轮并等待下轮行动权，未完成的试算不计收益", () => {
    const g = until(
      start(2, install(short), MODES.基础, 11),
      (s) => s.phase === "actions" && !s.decision && !s.parallel,
    );
    const me = g.players[g.active].id;
    const saved = structuredClone(g);
    expect(openingIncome(g, me, chooseBotAction, 0)).toBeUndefined();
    expect(openingIncome(g, me, () => null, Infinity)).toBeUndefined();
    const predicted = openingIncome(g, me, chooseBotAction, Infinity);
    expect(predicted).toBeDefined();
    let s = g;
    const margin = () =>
      scoreGame(s).reduce(
        (n, r) => n + (r.playerId === me ? 1 : -1) * r.total,
        0,
      );
    let income: number | undefined;
    for (let i = 0; i < 52; i++) {
      if (s.round === 2) {
        income ??= margin();
        if (
          s.phase === "actions" &&
          !s.parallel &&
          !s.decision &&
          s.players[s.active].id === me
        )
          break;
      }
      const id =
        s.decision?.playerId ??
        (s.phase === "actions" && !s.parallel
          ? s.players[s.active].id
          : s.players.find((p) => projectView(s, p.id).actions.length)!.id);
      const action = chooseBotAction(projectView(s, id), {
        persona: "balanced",
        insight: true,
      });
      s = applyCommand(s, id, action!.command);
    }
    expect(s.round).toBe(2);
    expect(s.players[s.active].id).toBe(me);
    expect(predicted).toMatchObject({
      income,
      ready: margin(),
      first: s.first,
      lap: s.lap,
    });
    expect(g).toEqual(saved);
  });
  it("首轮改选需两次回击都保留区控与估值收益，缺样本或超时回退", () => {
    const g = until(
      start(2, install(short), MODES.基础, 11),
      (s) => s.phase === "actions" && !s.decision && !s.parallel,
    );
    const me = g.players[g.active].id;
    const v = projectView(g, me);
    const options = v.actions
      .filter((a) => a.group === "main")
      .slice(0, 2)
      .map((action) => ({ action, score: 0 }));
    const reply = structuredClone(g);
    reply.active = 1 - g.active;
    for (const site of Object.values(reply.sites)) site.slots.fill(null);
    const better = structuredClone(reply);
    for (const road of better.board.roads) better.sites[road.id].slots[0] = me;
    const pair = [reply, better].map((state) => ({ state, lead: 0 }));
    const check = (samples: (typeof pair)[], deadline = Infinity) =>
      openingCounter(
        samples,
        options,
        [0, 1],
        v,
        (f) =>
          f.decision
            ? f.actions[0]
            : (f.actions.find((a) => a.id === "deploy") ?? null),
        (s) =>
          Object.values(s.sites).filter((site) => site.slots.includes(me))
            .length,
        deadline,
        1,
      );
    expect(check([pair, pair])).toBe(1);
    expect(check([pair, [pair[0], pair[0]]])).toBe(0);
    expect(check([pair])).toBeUndefined();
    expect(check([pair, pair], 0)).toBeUndefined();
    // A following seat must compare the reply in the next lap. A
    // stale same-lap reply must not be used as a defensive forecast.
    v.round = 2;
    v.first = 1 - v.active;
    for (const x of pair) x.state.round = v.round;
    expect(check([pair, pair])).toBeUndefined();
    for (const x of pair) x.state.lap = v.lap + 1;
    expect(check([pair, pair])).toBe(1);
    expect(check([pair, [pair[0], pair[0]]])).toBe(0);
  });
  it("外区起点可以进城争平时降低估值，平行道路不重复扣分", () => {
    const v = projectView(start(2, install(short), MODES.基础), "a");
    const original = v.board.roads;
    const value = () => {
      const scores = v.actions.map(() => 0);
      startingControl(v, scores, 1);
      return scores;
    };
    v.board.roads = [];
    const base = value();
    const target = v.actions.findIndex(
      (a, i) =>
        base[i] > 0 &&
        v.board.nodes.some(
          (n) =>
            n.id !== a.target &&
            n.tier !== "red" &&
            n.region === v.board.nodes.find((x) => x.id === a.target)?.region,
        ),
    );
    expect(target).toBeGreaterThanOrEqual(0);
    const here = v.board.nodes.find((n) => n.id === v.actions[target].target)!;
    const to = v.board.nodes.find(
      (n) => n.id !== here.id && n.region === here.region && n.tier !== "red",
    )!;
    const from = v.board.nodes.find(
      (n) =>
        n.region !== here.region && v.actions.some((a) => a.target === n.id),
    )!;
    v.rules = {
      ...v.rules,
      regionPoints: { [here.region]: 5, [from.region]: 1 },
    };
    const safe = value()[target];
    const road = { ...original[0], nodes: [from.id, to.id] };
    v.board.roads = [road];
    const once = value()[target];
    expect(once).toBeLessThan(safe);
    v.board.roads.push({ ...road, id: original[1].id });
    expect(value()[target]).toBe(once);
    v.rules.regionPoints = { [here.region]: 5, [from.region]: 5 };
    expect(value()[target]).toBe(safe);
  });
  it("有团队、附加结算或八轮原赛制的剧本不套用短局开局", () => {
    for (const scenario of [
      {
        ...short,
        teams: {
          count: 1,
          goal: { when: "all(players,p => p.total >= 20)", text: "全员20分" },
        },
      },
      {
        ...short,
        scores: [
          { name: "储备", text: "两铁", when: "me.iron >= 2", points: 8 },
        ],
      },
      { rules: { rounds: 8 } },
    ]) {
      const v = projectView(start(2, install(scenario), MODES.基础), "a");
      const scores = v.actions.map(() => 0);
      startingControl(v, scores, 1);
      expect(scores.every((x) => x === 0)).toBe(true);
    }
  });
});

const offer: TableActionDef = {
  id: "share",
  label: "共享",
  timing: "quick",
  per: "game",
  limit: 2,
  text: "分配",
  do: [
    {
      do: "choose",
      title: "分配",
      options: [
        { label: "得分", then: [{ do: "gain", res: { score: 1 } }] },
        {
          each: "teammates",
          as: "ally",
          label: "资助 {ally.name}",
          when: "me.cash >= 2",
          then: [
            { do: "pay", res: { cash: 2 } },
            { do: "gain", who: "ally", res: { prime: 1 } },
          ],
        },
        { label: "取得资源", then: [{ do: "gain", res: { iron: 1 } }] },
      ],
    },
  ],
};
function grant(extra: TableActionDef[] = []) {
  const g = until(
    start(
      2,
      install({
        rules: { rounds: 4 },
        teams: {
          count: 1,
          goal: { when: "all(players,p => p.total >= 20)", text: "全员20分" },
        },
        scores: [
          {
            name: "积累",
            text: "储备",
            points: 7,
            when: "me.prime >= 2 || me.iron >= 2",
          },
        ],
        actions: [offer, ...extra],
      }),
      MODES.基础,
    ),
    (s) => s.phase === "actions" && !s.decision && !s.parallel,
  );
  const me = g.players[g.active],
    mate = g.players[1 - g.active];
  for (const p of g.players)
    Object.assign(p.wallet, { cash: 2, iron: 0, prime: 0 });
  me.scriptUses = { game: { share: 1 } };
  const can = () =>
    reserveGrant(g, projectView(g, me.id)).actions.some(
      (a) => a.id === "table:share",
    );
  return { g, me, mate, can };
}
it("末轮普通应对和反击都算完才比较变体，失败的变体不覆盖主路线", () => {
  const g = until(
    start(2, undefined, MODES.基础, 11),
    (s) => s.phase === "actions" && s.lap === 2 && !s.decision && !s.parallel,
  );
  g.round = 8;
  const v = projectView(g, "a");
  const [shift, deploy, build] = ["shift", "deploy", "build"].map((k) =>
    v.actions.find((a) => a.id === k)!,
  );
  const placing = applyCommand(g, "a", deploy.command);
  const plan = [deploy.command, projectView(placing, "a").actions[0].command];
  const worlds = [g, structuredClone(g)];
  const continuations = new Map(
    worlds.map(
      (w, i) =>
        [
          w,
          new Map(
            [shift, deploy, build].map((a) => {
              const result = structuredClone(w);
              result.phase = "finished";
              result.winners = [a === build || (!i && a === shift) ? "a" : "b"];
              return [a, result] as const;
            }),
          ),
        ] as const,
    ),
  );
  const stats: FinishStats = { lines: 0, passes: 0, changed: false };
  const pick = finishChoice(
    worlds,
    v,
    [{ action: shift }, { action: deploy, comboPlan: plan }, { action: build }],
    { persona: "balanced", difficulty: "hard", insight: true },
    () => null,
    Infinity,
    stats,
    continuations,
  );
  expect(stats).toMatchObject({
    lines: 5,
    primaryLines: 3,
    primaryPasses: 2,
    passes: 0,
    reason: "unresolved",
  });
  expect(pick).toBe(build);
});
it("末轮只在同一抽样内复用移位起点，两个世界各自结算", () => {
  const g = until(
    start(2, undefined, MODES.基础, 11),
    (s) => s.phase === "actions" && s.lap === 2 && !s.decision && !s.parallel,
  );
  g.round = 8;
  const v = projectView(g, "a");
  const shift = v.actions.find((a) => a.id === "shift")!;
  const other = structuredClone(g);
  other.players[1].wallet.score += 10;
  const copy = structuredClone([g, other]);
  const stats: FinishStats = { passes: 0, lines: 0, changed: false };
  const pick = finishChoice(
    [g, other],
    v,
    [{ action: shift }],
    { persona: "balanced", difficulty: "normal", insight: true },
    chooseBotAction,
    Infinity,
    stats,
  );
  expect(pick).toBe(shift);
  expect(stats.passes).toBe(2);
  expect(stats.reusedSteps).toBeGreaterThanOrEqual(2);
  expect([g, other]).toEqual(copy);
});
describe("末轮模拟", () => {
  it("全员达标后避开会争平队友的区，未过线时保留原选", () => {
    const { g, me, mate } = grant();
    g.round = 4;
    me.wallet.score = 35;
    for (const site of Object.values(g.sites)) site.slots.fill(null);
    const deploy = projectView(g, me.id).actions.find(
      (a) => a.id === "deploy",
    )!;
    const s = applyCommand(g, me.id, deploy.command);
    const v = projectView(s, me.id);
    const regions = new Map(
      [...s.board.nodes, ...s.board.roads].map((n) => [n.id, n.region]),
    );
    const free = v.actions.filter(
      (a) =>
        a.target &&
        !s.players.some(
          (p) => p.city && regions.get(p.city) === regions.get(a.target!),
        ),
    );
    const bad = free.find((a) =>
      free.some(
        (b) =>
          b.target !== a.target &&
          regions.get(a.target!) === regions.get(b.target!),
      ),
    )!;
    const held = free.find(
      (b) =>
        b.target !== bad.target &&
        regions.get(b.target!) === regions.get(bad.target!),
    )!;
    const safe = free.find(
      (b) => regions.get(b.target!) !== regions.get(bad.target!),
    )!;
    s.sites[held.target!].slots[0] = mate.id;
    const other = s.players.find((p) => p.id === mate.id)!;
    other.wallet.score +=
      20 - scoreGame(s).find((p) => p.playerId === mate.id)!.total;
    const pick = () =>
      protectTeamPlacement(
        s,
        projectView(s, me.id),
        bad,
        [{ action: bad }, { action: safe }],
        () => structuredClone(s),
      );
    expect(
      scoreGame(applyCommand(s, me.id, bad.command)).find(
        (p) => p.playerId === mate.id,
      )!.total,
    ).toBeLessThan(20);
    expect(pick()).toBe(safe);
    other.wallet.score--;
    expect(pick()).toBe(bad);
  });
  it("只有唯一合法选项时才能跳过评分，结果与原路径逐字段一致", () => {
    const s = start(2, undefined, MODES.基础, 11);
    const id = s.decision!.playerId;
    let calls = 0;
    const choose = () => {
      calls++;
      return projectView(s, id).actions[0].command;
    };
    simulateBotStep(s, id, choose, true);
    expect(calls).toBe(1);
    s.decision!.options = s.decision!.options.slice(0, 1);
    const before = structuredClone(s);
    const actual = simulateBotStep(s, id, choose, true);
    expect(calls).toBe(1);
    expect(actual).toEqual(simulateBotStep(s, id, choose));
    expect(calls).toBe(2);
    expect(s).toEqual(before);
  });
});
describe("合作限次补助", () => {
  it.each([
    [1, 1, "keep"],
    [0, 1, "pay"],
    [2, 12, "pay"],
  ] as const)("已用 %i 次、支付换 %i 分时优先 %s", (uses, gain, expected) => {
    const { g, me, mate } = grant([
      {
        id: "pay",
        label: "支付",
        text: "支付异铁换分",
        timing: "main",
        per: "game",
        limit: 1,
        when: "me.iron >= 2",
        do: [
          { do: "pay", res: { iron: 2 } },
          { do: "gain", res: { score: gain } },
        ],
      },
      {
        id: "keep",
        label: "保留",
        text: "直接拿分",
        timing: "main",
        per: "game",
        limit: 1,
        do: [{ do: "gain", res: { score: 1 } }],
      },
    ]);
    g.round = 4;
    me.wallet.iron = 2;
    me.wallet.score = 0;
    mate.wallet.score = 0;
    me.scriptUses = { game: { share: uses } };
    const v = projectView(g, me.id);
    const ranked = ["pay", "keep"].map((k, i) => ({
      action: v.actions.find((a) => a.id === "table:" + k)!,
      score: 5 - i,
    }));
    expect(ranked.map((r) => r.action?.group)).toEqual(["main", "main"]);
    const before = structuredClone(g);
    compareTeamSpend(
      g,
      v,
      ranked,
      () => g,
      () => null,
    );
    expect(g).toEqual(before);
    expect(ranked[0].action.id).toBe("table:" + expected);
  });
  it("只保留自己的最后一次，不改引擎菜单，最后一圈释放", () => {
    const { g, me, can } = grant();
    expect(can()).toBe(false);
    expect(
      projectView(g, me.id).actions.some((a) => a.id === "table:share"),
    ).toBe(true);
    me.scriptUses = {};
    expect(can()).toBe(true);
    me.scriptUses = { game: { share: 1 } };
    g.round = 4;
    g.lap = 2;
    expect(can()).toBe(true);
  });
  it("按可支付金券与实际奖励门槛判断，不要求队友额外行动", () => {
    const { me, mate, can } = grant();
    mate.wallet.prime = 1;
    expect(can()).toBe(true);
    me.wallet.cash = 1;
    expect(can()).toBe(false);
    me.wallet.iron = 1;
    expect(can()).toBe(true);
    me.wallet.iron = 2;
    expect(can()).toBe(false);
  });
  it("不推测会过期、按轮重置或含动态数量的选项", () => {
    expect(publicGrants(offer)).toHaveLength(3);
    expect(publicGrants({ ...offer, when: "round == 1" })).toBeUndefined();
    expect(publicGrants({ ...offer, per: "round" })).toBeUndefined();
    const dynamic = structuredClone(offer);
    dynamic.do[0].options[2].then[0].res.iron = "me.rock";
    expect(publicGrants(dynamic)).toBeUndefined();
  });
});
