import { describe, expect, it, vi } from "vitest";
import {
  chooseBotAction,
  rankBotActions,
  type BotStyle,
} from "../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  evaluate,
  lookahead,
  searchOptions,
} from "../packages/rules/src/bot-lookahead.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
} from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

const style: BotStyle = {
  persona: "builder",
  insight: true,
  difficulty: "hard",
};
function actions(round = 8) {
  const game = createGame(seats(2), { seed: 11, expansion: true });
  Object.assign(game, {
    phase: "actions",
    round,
    lap: 2,
    first: 0,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
    patterns: [],
  });
  game.players[0].city = "A-01";
  game.players[1].city = "B-01";
  game.players[0].wallet.cash = 32;
  return game;
}
function construction(round = 8, forceSplit = false) {
  const game = actions(round);
  // One open road in F forces the second placement into another region.
  if (forceSplit) {
    game.sites["F-2"].publicRoad = true;
    game.sites["F-3"].publicRoad = true;
  }
  game.market = [
    "administration@1",
    "escort@1",
    "industrial@1",
    "smelter-red@1",
  ];
  const g = applyCommand(game, "a", { type: "main", action: "build" });
  const v = projectView(g, "a");
  const ranked = rankBotActions(v, style, g);
  return { g, v, ranked };
}

function finish(game: GameState, action: LegalAction) {
  let s = applyCommand(game, "a", action.command);
  for (let i = 0; i < 10 && s.active === 0; i++) {
    const next = chooseBotAction(projectView(s, "a"), style)!;
    s = applyCommand(s, "a", next.command);
  }
  expect(s.active).toBe(1);
  return evaluate(s, "a");
}

function rewardMenu() {
  const game = actions();
  game.mainDone = true;
  game.mainRemaining = 0;
  game.decision = {
    playerId: "a",
    kind: "optional",
    title: "选择奖励",
    options: [1, 2].map((score) => ({
      id: String(score),
      label: String(score),
      steps: [{ kind: "gain", actor: "a", data: { reward: { score } } }],
    })),
  };
  return game;
}
type Choose = (v: PlayerView, s: BotStyle) => LegalAction | null;
function pick(
  g: GameState,
  choose: Choose = chooseBotAction,
  deadline = Infinity,
) {
  const v = projectView(g, "a");
  const ranked = v.actions.map((action, i) => ({ action, score: i ? 0 : 24 }));
  return lookahead(
    g,
    v,
    ranked,
    style,
    choose,
    11,
    searchOptions(v),
    1,
    deadline,
  )?.id;
}

describe("困难搜索的建设候选和末轮先验", () => {
  it.each([4, 8])("第 %i 轮同一设施的四个格子不挤掉能拿两区的建设", (round) => {
    const { g, v, ranked } = construction(round, round === 4);
    const before = structuredClone(g);
    expect(
      ranked
        .slice(0, 4)
        .every((r) => r.action.id.startsWith("administration@")),
    ).toBe(true);
    const report = vi.fn();
    const best = lookahead(
      g,
      v,
      ranked,
      style,
      chooseBotAction,
      9,
      { ...searchOptions(v), response: false },
      2,
      Infinity,
      report,
    )!;
    expect(best.id).toBe(
      ranked.find((r) => r.action.id.startsWith("escort@"))!.action.id,
    );
    expect(finish(g, ranked[0].action)).toBe(3);
    expect(finish(g, best)).toBe(8);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ candidates: 4, samples: 3, target: 3 }),
    );
    expect(g).toEqual(before);
  });

  it("第四轮可加固同一区时仍搜索护航调度中心，建造偏好能压过一分的暂时领先", () => {
    const { g, v, ranked } = construction(4);
    const escort = ranked.find((r) =>
      r.action.id.startsWith("escort@"),
    )!.action;
    expect(ranked[0].action.id).toMatch(/^administration@/);
    expect(finish(g, ranked[0].action)).toBe(3);
    expect(finish(g, escort)).toBe(4);
    const search = (prior: number) =>
      lookahead(
        g,
        v,
        ranked,
        style,
        chooseBotAction,
        9,
        { ...searchOptions(v), response: false },
        prior,
        Infinity,
      );
    expect(search(0)).toEqual(escort);
    expect(search(2)).toEqual(ranked[0].action);
  });

  it("不同设施不足四种时按原排名补位，零预算仍返回原首选", () => {
    const { g, v, ranked } = construction();
    const two = ranked.filter((r) =>
      /^(administration|industrial)@/.test(r.action.id),
    );
    const built: string[] = [];
    const capture: Choose = (next, s) => {
      if (next.me === "a") {
        const [cell, b] = Object.entries(next.players[0].built).find(
          ([, p]) => p.cardId !== "core",
        )!;
        built.push(b.cardId + ":" + cell);
      }
      return chooseBotAction(next, s);
    };
    const options = { ...searchOptions(v), samples: 1, response: false };
    expect(lookahead(g, v, two, style, capture, 5, options, 1, 0)).toEqual(
      two[0].action,
    );
    expect(built).toEqual([]);
    lookahead(g, v, two, style, capture, 5, options, 1, Infinity);
    const expected = [
      ...two.slice(0, 3),
      two.find((r) => r.action.id.startsWith("industrial@"))!,
    ];
    expect(built).toEqual(
      expected.map((r) => r.action.id.split(":cash")[0].replace("@1", "")),
    );
  });

  it("只有最后一圈完整交棒且分差稳定时，一分优势才压过强烈偏好", () => {
    const g = rewardMenu();
    expect(pick(g)).toBe("2");
    expect(pick(g, () => null)).toBe("1");
    expect(pick(g, chooseBotAction, 0)).toBe("1");
    g.lap = 1;
    expect(pick(g)).toBe("1");
    g.rules = { laps: 1, rounds: 5 };
    g.round = 5;
    expect(pick(g)).toBe("2");
  });

  it("抽样结果不一致时保留原先验，不把单次的占区分当成稳得", () => {
    const g = rewardMenu();
    g.decision!.options[1].steps = [
      { kind: "place", actor: "a", data: { count: 1 } },
    ];
    let choices = 0;
    const result = pick(g, (v, s) => {
      if (v.decision?.kind !== "place") return chooseBotAction(v, s);
      const id = ++choices === 2 ? "D-1:0" : "F-1:0";
      return v.actions.find((a) => a.id === id)!;
    });
    expect(choices).toBe(3);
    expect(result).toBe("1");
  });
});
