import { describe, expect, it, vi } from "vitest";
import { chooseBotAction, type BotStyle } from "../packages/rules/src/bot.ts";
import {
  lookahead,
  searchOptions,
  type SearchStats,
} from "../packages/rules/src/bot-lookahead.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

// With E already taken, F is the last open four-point region. If a takes
// D instead, b can take F. If a takes F, b gets only three from D.
function contest() {
  const game = createGame(seats(2), { seed: 11 });
  game.phase = "actions";
  game.round = 8;
  game.lap = 1;
  game.active = game.first = 0;
  game.mainDone = true;
  game.mainRemaining = 0;
  game.queue = [];
  game.decision = {
    playerId: "a",
    title: "放置",
    kind: "optional",
    options: [
      {
        id: "yes",
        label: "是",
        steps: [{ kind: "place", actor: "a", data: { count: 1 } }],
      },
    ],
  };
  game.players[0].city = "A-01";
  game.players[1].city = "B-01";
  for (const id of ["A-01", "B-01"])
    Object.assign(game.sites[id], { resource: "rock", amount: 1 });
  game.sites["E-1"].slots[0] = "a";
  return applyCommand(game, "a", { type: "choose", optionId: "yes" });
}

function probe(
  game: GameState,
  {
    response = true,
    choose = chooseBotAction,
    deadline = Infinity,
    preference = 1.25,
    hard = false,
    pursuit = true,
    reverse = false,
  } = {},
) {
  const v = projectView(game, "a");
  const ranked = ["D-1:0", "F-1:0"].map((id, i) => ({
    action: v.actions.find((a) => a.id === id)!,
    score: i ? 0 : preference,
  }));
  const style: BotStyle = {
    persona: "builder",
    ...(hard ? { difficulty: "hard" as const } : {}),
    insight: true,
    taste: { seed: "private", used: {}, amplitude: 4 },
  };
  let stats!: SearchStats;
  const action = lookahead(
    game,
    v,
    reverse ? ranked.reverse() : ranked,
    style,
    choose,
    9,
    {
      ...searchOptions(v),
      width: 2,
      samples: 2,
      response,
      ...(hard && pursuit ? { openingPursuit: true } : {}),
    },
    1,
    deadline,
    (s) => {
      stats = s;
    },
  );
  return { action: action?.id, stats };
}

describe("开局后动追分", () => {
  function behind() {
    const game = contest();
    game.round = 2;
    game.first = 1;
    game.sites["E-1"].slots[0] = "b";
    return game;
  }

  it("两份重抽都证实四分区值得抢时改变落点，只算完一份则保留原选", () => {
    const game = behind();
    // Map preferences are divided by seven. Start a quarter point
    // ahead, avoiding any dependence on tie order.
    const config = { hard: true, preference: 8.75 };
    expect(probe(game, { ...config, pursuit: false })).toMatchObject({
      action: "D-1:0",
      stats: { responseTried: false },
    });
    expect(probe(game, { ...config, response: false }).action).toBe("D-1:0");
    for (const reverse of [true, false])
      expect(probe(game, { ...config, reverse })).toMatchObject({
        action: "F-1:0",
        stats: { responseSamples: 2, responseChanged: true },
      });
    let ends = 0;
    expect(
      probe(game, {
        ...config,
        choose: (v, style) => {
          const a = chooseBotAction(v, style);
          if (
            v.lap === 2 &&
            v.me === "a" &&
            a?.command.type === "end" &&
            ++ends === 3
          )
            return null;
          return a;
        },
      }),
    ).toMatchObject({
      action: "D-1:0",
      stats: { responseSamples: 1, responseChanged: false },
    });
  });

  it("在同一局面比较两次回应和追回，缺一方时保持原排序", () => {
    const game = behind();
    const before = structuredClone(game);
    const actors = new Set<string>();
    const full = probe(game, {
      hard: true,
      choose: (v, style) => {
        if (v.lap === 2) actors.add(v.me);
        return chooseBotAction(v, style);
      },
    });
    expect(actors).toEqual(new Set(["a", "b"]));
    expect(full.stats.responseSamples).toBe(2);
    const partial = probe(game, {
      hard: true,
      choose: (v, style) =>
        v.me === "a" && v.lap === 2 ? null : chooseBotAction(v, style),
    });
    expect(partial.stats).toMatchObject({
      responseTried: true,
      responseSamples: 0,
      responseChanged: false,
    });
    expect(partial.action).toBe(
      probe(game, { hard: true, response: false }).action,
    );
    expect(game).toEqual(before);
  });

  it("同分、领先或本轮没有下一圈时不启动追分", () => {
    const g = behind();
    g.sites["E-1"].slots[0] = null;
    expect(probe(g, { hard: true }).stats.responseTried).toBe(false);
    g.sites["E-1"].slots[0] = "a";
    expect(probe(g, { hard: true }).stats.responseTried).toBe(false);
    g.sites["E-1"].slots[0] = "b";
    g.lap = 3;
    expect(probe(g, { hard: true }).stats.responseTried).toBe(false);
  });
});

describe("困难档末段预判下家", () => {
  it("末轮复用已走完的部署，单独比较调度停步，不改动原采样配置", () => {
    for (const round of [7, 8]) {
      const g = createGame(seats(2), { seed: 11 });
      Object.assign(g, {
        phase: "actions",
        round,
        lap: 1,
        active: 0,
        first: 0,
        mainDone: false,
        mainRemaining: 1,
        queue: [],
        decision: undefined,
      });
      for (const [i, id] of ["A-01", "B-01"].entries()) {
        g.players[i].city = id;
        Object.assign(g.sites[id], { resource: "rock", amount: 1 });
      }
      g.sites["D-1"].slots[0] = "a";
      const before = structuredClone(g);
      const v = projectView(g, "a");
      const options = { ...searchOptions(v), samples: 5, response: true };
      const ranked = v.actions
        .filter((a) => ["deploy", "shift"].includes(a.id))
        .map((action) => ({ action, score: 1 }));
      let placements = 0;
      let stats!: SearchStats;
      lookahead(
        g,
        v,
        ranked,
        { persona: "balanced", insight: true, difficulty: "hard" },
        (next, style) => {
          if (
            next.me === "a" &&
            next.lap === 1 &&
            next.decision?.kind === "place"
          )
            placements++;
          return chooseBotAction(next, style);
        },
        9,
        options,
        1,
        Infinity,
        (x) => {
          stats = x;
        },
      );
      expect(options.samples).toBe(5);
      expect(stats.samples).toBe(round === 8 ? 3 : 5);
      expect(placements).toBe(stats.samples);
      if (round === 8)
        expect(stats.finish).toMatchObject({ passes: 2, lines: 3 });
      else expect(stats.finish).toBeUndefined();
      expect(g).toEqual(before);
    }
  });

  it("只在原搜索完整跑完后，比较双方都走完的回应，识别会被抢走的四分区", () => {
    const g = contest();
    const before = structuredClone(g);
    expect(probe(g, { response: false })).toMatchObject({
      action: "D-1:0",
      stats: { samples: 2, responseTried: false },
    });
    for (const reverse of [true, false]) {
      expect(probe(g, { reverse })).toMatchObject({
        action: "F-1:0",
        stats: {
          samples: 2,
          responseTried: true,
          responseSamples: 2,
          responseChanged: true,
        },
      });
    }
    expect(g).toEqual(before);
  });

  it("使用下家独立视图和中性策略，看到的抽样暗牌与实际分发和牌库顺序无关", () => {
    const g = contest();
    const [us, other] = g.players;
    us.hand = ["texas"];
    other.hand = ["elysium", "closure"];
    other.selected = "texas";
    other.revealed = false;
    const copy = structuredClone(g);
    copy.players[1].hand = ["texas", "closure"];
    copy.players[1].selected = "elysium";
    copy.randomState = 1234;
    copy.operativeDeck.reverse();
    copy.facilityDeck.reverse();
    expect(projectView(copy, "a")).toEqual(projectView(g, "a"));
    const inspect = (s: GameState) => {
      const replies: string[] = [];
      const choose = (v: PlayerView, style?: BotStyle) => {
        if (v.me === "b") {
          expect(style).toEqual({ persona: "balanced", insight: true });
          expect(v.players[0].hand).toEqual([]);
          replies.push(
            JSON.stringify([
              v.players[1].hand,
              v.players[1].selected,
              v.actions.map((a) => a.id),
            ]),
          );
        }
        return chooseBotAction(v, style);
      };
      const { action } = probe(s, { choose });
      expect(replies.length).toBeGreaterThan(0);
      return { action, replies };
    };
    expect(inspect(copy)).toEqual(inspect(g));
  });

  it("第二个候选回应超时时，第一项单独走完的回应不影响原选择", () => {
    const game = contest();
    let time = 0,
      replies = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => time);
    try {
      const choose = (v: PlayerView, style?: BotStyle) => {
        if (v.me === "b" && !v.decision && ++replies === 2) time = 100;
        return chooseBotAction(v, style);
      };
      expect(probe(game, { choose, deadline: 100 })).toMatchObject({
        action: "D-1:0",
        stats: {
          samples: 2,
          responseTried: true,
          responseSamples: 0,
          responseChanged: false,
        },
      });
      expect(replies).toBe(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("下家需继续选落点时不提前评分，没有完整回应就保留原选择", () => {
    const choose = (v: PlayerView, style?: BotStyle) =>
      v.me === "b" && v.decision ? null : chooseBotAction(v, style);
    expect(probe(contest(), { choose })).toMatchObject({
      action: "D-1:0",
      stats: {
        responseTried: true,
        responseSamples: 0,
        responseChanged: false,
      },
    });
  });

  it("前期和大分差不追加推演，末轮末座进入并行采集后不冒充下家行动", () => {
    const g = contest();
    g.round = 5;
    expect(probe(g).stats.responseTried).toBe(false);
    g.round = 8;
    expect(probe(g, { preference: 10 }).stats.responseTried).toBe(false);
    g.first = 1;
    g.lap = 2;
    expect(probe(g)).toMatchObject({
      stats: { responseSamples: 0, responseChanged: false },
    });
  });
});
