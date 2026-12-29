import { describe, expect, it, vi } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  chooseBotCommand,
  planBotTurn,
  rankBotActions,
  chooseBotAction,
} from "../packages/rules/src/bot.ts";
import {
  canLookAhead,
  determinize,
  lookahead,
  searchOptions,
} from "../packages/rules/src/bot-lookahead.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { ROLE_BY_ID } from "../packages/rules/src/data.ts";

function actionsPhase(seed: number, config = {}): GameState {
  let game = createGame(
    [
      { id: "p0", name: "人机" },
      { id: "p1", name: "对手一" },
      { id: "p2", name: "对手二" },
    ],
    { expansion: true, ...config, seed },
  );
  for (let n = 0; n < 4000; n++) {
    if (game.round >= 2 && canLookAhead(game)) {
      const view = projectView(game, "p0");
      if (view.actions.length) return game;
    }
    const view = game.players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
  throw new Error("没有到达行动阶段");
}

describe("困难人机的短程前瞻", () => {
  it("马丁没有私人图纸时跳过付费图纸建设", () => {
    const game = actionsPhase(15, { oripathy: true, expert: true });
    const player = game.players[0];
    const expert = player.oripathy!;
    expert.entrepreneur = "martin";
    expert.dilemmas = [{ round: 5, side: "B", marker: true, used: false }];
    player.wallet.cash = 8;
    game.round = 5;
    game.decision = null;
    game.active = 0;
    const score = () =>
      rankBotActions(projectView(game, player.id)).find(
        (entry) => entry.action.id === "expert:dilemma:5:main",
      )!.score;
    expert.blueprint = [];
    expect(score()).toBeLessThan(-50);
    expert.blueprint = [game.market[0]];
    expect(score()).toBeGreaterThan(40);
  });
  it("企业家主要行动进入候选，推演按阶段分配时间且不带入历史日志", () => {
    const game = actionsPhase(15, { oripathy: true, expert: true });
    const expert = game.players[0].oripathy!;
    expert.entrepreneur = "martin";
    expert.dilemmas = [{ round: 1, side: "A", marker: true, used: false }];
    game.decision = null;
    game.active = 0;
    const view = projectView(game, "p0");
    const style = { persona: "balanced" as const, insight: true };
    const ranked = rankBotActions(view, style);
    const skill = ranked.find((r) => r.action.id === "expert:dilemma:1:main");
    expect(skill?.score).toBeGreaterThan(40);
    expect(searchOptions(view).budgetMs).toBe(900);
    expect(searchOptions({ ...view, round: 6 }).budgetMs).toBe(1500);
    const prior = structuredClone(game.log);
    const report = vi.fn();
    const logs: number[] = [];
    const rest = ranked.filter((r) => r !== skill);
    lookahead(
      game,
      view,
      [...rest, skill!],
      style,
      (next) => {
        logs.push(next.log.length);
        return null;
      },
      7,
      { ...searchOptions(view), samples: 1, width: 2 },
      0,
      Infinity,
      report,
    );
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ samples: 1, candidates: 2 }),
    );
    expect(logs.length).toBeGreaterThan(0);
    expect(Math.max(...logs)).toBeLessThan(prior.length);
    expect(game.log).toEqual(prior);
  });
  it("相同公开局面的暗牌排列不影响抽样，不把基础角色放入罗德岛牌库", () => {
    const game = actionsPhase(15, { oripathy: true, expert: true });
    const opponent = game.players[1];
    opponent.hand = ["texas", "elysium", "closure", "o-flow-a"];
    opponent.selected = "kaltsit";
    opponent.revealed = false;
    opponent.coveredFlows = ["o-flow-b"];
    opponent.privateRemoved = ["liskarm"];
    opponent.removed = ["liskarm"];
    game.operativeDeck = ["silverash", "mudrock"];
    const other = structuredClone(game);
    other.players[1].hand = ["liskarm", "elysium", "silverash", "o-flow-b"];
    other.players[1].selected = "closure";
    other.players[1].coveredFlows = ["o-flow-a"];
    other.players[1].privateRemoved = ["texas"];
    other.players[1].removed = ["texas"];
    other.operativeDeck = ["mudrock", "kaltsit"];
    other.facilityDeck.reverse();
    other.enterpriseDeck.reverse();
    for (const deck of Object.values(other.eventDecks)) deck.reverse();
    const visible = projectView(game, "p0");
    expect(projectView(other, "p0")).toEqual(visible);
    const samples: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const sample = (s: GameState) => {
        let x = seed;
        return determinize(
          s,
          "p0",
          () => (x = (x * 16807) % 2147483647) / 2147483647,
        );
      };
      const world = sample(game);
      expect(world.players).toEqual(sample(other).players);
      expect(world.operativeDeck).toEqual(sample(other).operativeDeck);
      expect(world.facilityDeck).toEqual(sample(other).facilityDeck);
      expect(world.eventDecks).toEqual(sample(other).eventDecks);
      expect(projectView(world, "p0")).toEqual(visible);
      expect(world.operativeDeck.every((id) => ROLE_BY_ID[id]?.operative)).toBe(
        true,
      );
      expect(world.players[0]).toEqual(game.players[0]);
      expect(new Set(world.players[1].hand).size).toBe(
        world.players[1].hand.length,
      );
      samples.push(world.players[1].coveredFlows![0]);
    }
    expect(new Set(samples).size).toBeGreaterThan(1);
  });
  it("灰礼帽和额外盖放的角色牌按牌背重抽，推演不再中断", () => {
    const game = actionsPhase(15, {
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-caster-agent", "entrepreneur-ivan"],
    });
    const [me, agent, ivan] = game.players;
    me.oripathy!.entrepreneur = "martin";
    agent.oripathy!.entrepreneur = "fan-caster-agent";
    ivan.oripathy!.entrepreneur = "fan-ivan";
    game.decision = null;
    game.active = 0;
    agent.hand = ["fan-hat-1", "fan-hat-3", "texas"];
    agent.coveredFlows = [];
    Object.assign(ivan, {
      hand: ["liskarm", "elysium"],
      selected: "closure",
      revealed: false,
      coveredFlows: ["o-flow-a", "fan-hat-2", "texas"],
      singleCovered: ["texas"],
    });
    const visible = projectView(game, "p0");
    const hats = new Set<string>();
    const singles = new Set<string>();
    let x = 7;
    const random = () => (x = (x * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 30; i++) {
      const world = determinize(game, "p0", random);
      expect(projectView(world, "p0")).toEqual(visible);
      const [, owner, covered] = world.players;
      expect(covered.coveredFlows![0]).toBe("o-flow-a");
      hats.add(covered.coveredFlows![1]);
      singles.add(covered.coveredFlows![2]);
      expect(covered.singleCovered).toEqual([covered.coveredFlows![2]]);
      expect(
        [...owner.hand, ...covered.coveredFlows!]
          .filter((role) => role.startsWith("fan-hat"))
          .sort(),
      ).toEqual(["fan-hat-1", "fan-hat-2", "fan-hat-3"]);
      // The agent knows which hat they covered beside the opponent.
      expect(determinize(game, "p1", random).players[2].coveredFlows![1]).toBe(
        "fan-hat-2",
      );
    }
    expect(hats.size).toBe(3);
    expect(singles.size).toBeGreaterThan(1);
    const report = vi.fn();
    const style = { persona: "balanced" as const, insight: true };
    lookahead(
      game,
      visible,
      rankBotActions(visible, style),
      style,
      chooseBotAction,
      7,
      { width: 2, samples: 1, maxSteps: 3, budgetMs: 0 },
      0,
      Infinity,
      report,
    );
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ samples: 1 }),
    );
  });
  it("预算耗尽就返回原评分首选，不强制运行首轮或比较半轮样本", () => {
    const game = actionsPhase(15);
    const view = projectView(game, "p0");
    const style = { persona: "balanced" as const, insight: true };
    const ranked = rankBotActions(view, style);
    expect(ranked.length).toBeGreaterThan(1);
    const choose = vi.fn(chooseBotAction);
    const options = { width: 4, samples: 100, maxSteps: 100, budgetMs: 0 };
    expect(lookahead(game, view, ranked, style, choose, 1, options)).toEqual(
      ranked[0].action,
    );
    expect(choose).not.toHaveBeenCalled();
    let time = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (time += 10));
    try {
      expect(
        lookahead(game, view, ranked, style, choose, 1, {
          ...options,
          budgetMs: 55,
        }),
      ).toEqual(ranked[0].action);
      expect(choose.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      clock.mockRestore();
    }
  });
  it("后续采样超时仍保留已验证的组合，整轮都没跑完则沿用首选", () => {
    const game = actionsPhase(15);
    const view = projectView(game, "p0");
    const style = { persona: "balanced" as const, insight: true };
    const rows = rankBotActions(view, style).slice(0, 2);
    const ranked = [
      { action: rows[0].action, score: 100 },
      { action: rows[1].action, score: 0, comboLead: 500 },
    ];
    let remaining = Infinity;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (--remaining >= 0 ? 0 : 20));
    try {
      const report = vi.fn();
      const run = (samples: number) =>
        lookahead(
          game,
          view,
          ranked,
          style,
          chooseBotAction,
          1,
          { width: 2, samples, maxSteps: 1, budgetMs: 10 },
          1,
          10,
          report,
        );
      expect(run(1)).toEqual(ranked[1].action);
      // Replay exactly one complete pass, then expire inside the next.
      remaining = clock.mock.calls.length;
      expect(run(3)).toEqual(ranked[1].action);
      expect(report).toHaveBeenLastCalledWith(
        expect.objectContaining({ samples: 1 }),
      );
      remaining = 0;
      expect(run(3)).toEqual(ranked[0].action);
      expect(report).toHaveBeenLastCalledWith(
        expect.objectContaining({ samples: 0 }),
      );
    } finally {
      clock.mockRestore();
    }
  });
  it("重抽对手手牌与牌库，但保留自己的手牌和公开局面", () => {
    const game = actionsPhase(8);
    let x = 7;
    const random = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const unseen = (s: GameState) =>
      [
        ...s.players
          .filter((p) => p.id !== "p0")
          .flatMap((p) => [
            ...p.hand,
            ...p.privateRemoved,
            ...(p.coveredFlows ?? []),
            ...(p.selected && !p.revealed ? [p.selected] : []),
          ]),
        ...s.operativeDeck,
      ].sort();
    let changed = false;
    for (let i = 0; i < 5; i++) {
      const world = determinize(game, "p0", random);
      expect(world.players[0].hand).toEqual(game.players[0].hand);
      expect(world.sites).toEqual(game.sites);
      expect(world.players.map((p) => p.hand.length)).toEqual(
        game.players.map((p) => p.hand.length),
      );
      expect(unseen(world)).toEqual(unseen(game));
      if (
        JSON.stringify(world.facilityDeck) !== JSON.stringify(game.facilityDeck)
      )
        changed = true;
    }
    expect(changed).toBe(true);
  });

  it("前瞻后的选择仍是当前合法行动，且不改动传入的对局", () => {
    for (const config of [{}, { oripathy: true, expert: true }]) {
      const game = actionsPhase(15, config);
      const before = JSON.stringify(game);
      const view = projectView(game, "p0");
      const plan = planBotTurn(
        view,
        { persona: "balanced", difficulty: "hard" },
        undefined,
        "room",
        game,
      );
      expect(view.actions).toContainEqual(plan.action);
      expect(JSON.stringify(game)).toBe(before);
    }
  });
});
