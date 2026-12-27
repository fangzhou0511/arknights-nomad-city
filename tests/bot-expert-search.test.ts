import { describe, expect, it, vi } from "vitest";
import {
  createGame,
  applyCommand,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  chooseBotAction,
  rankBotActions,
  type BotStyle,
} from "../packages/rules/src/bot.ts";
import {
  determinize,
  evaluate,
  lookahead,
  searchOptions,
} from "../packages/rules/src/bot-lookahead.ts";
import { afterResponse } from "../packages/rules/src/bot-response.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
} from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function table() {
  const game = createGame(seats(2), {
    seed: 11,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan", "entrepreneur-mizuki"],
  });
  Object.assign(game, {
    phase: "actions",
    round: 8,
    lap: 2,
    first: 0,
    active: 0,
    mainDone: true,
    mainRemaining: 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b] = game.players;
  a.oripathy!.entrepreneur = "martin";
  b.oripathy!.entrepreneur = "pioneer";
  return game;
}

const style: BotStyle = {
  difficulty: "hard",
  persona: "builder",
  insight: true,
  taste: { seed: "private", used: {}, amplitude: 1 },
};
const neutral: BotStyle = {
  difficulty: "hard",
  persona: "balanced",
  insight: true,
};
type Choose = (view: PlayerView, style: BotStyle) => LegalAction | null;
function probe(game: GameState, choose: Choose = chooseBotAction, width = 4) {
  const view = projectView(game, "a");
  const ranked = rankBotActions(view, style);
  const report = vi.fn();
  const pick = lookahead(
    game,
    view,
    ranked,
    style,
    choose,
    9,
    { ...searchOptions(view), samples: 1, width, response: false },
    1,
    Infinity,
    report,
  );
  return {
    action: pick?.id,
    ranked: ranked.map((r) => r.action.id),
    stats: report.mock.calls[0]?.[0],
  };
}

describe("专家局困难推演", () => {
  it("代理人的秘密预言不影响对手抽样，自己和已公开的预言仍保留", () => {
    const game = table();
    const agent = game.players[1];
    agent.oripathy!.entrepreneur = "fan-caster-agent";
    agent.prediction = { action: "deploy", label: "部署", public: false };
    const sample = () => determinize(game, "a", () => 0.45);
    const first = sample();
    expect(first.players[1].prediction?.action).not.toBe("deploy");
    expect(game.players[1].prediction?.action).toBe("deploy");
    agent.prediction = { action: "build", label: "建设", public: false };
    expect(sample()).toEqual(first);
    expect(determinize(game, "b", () => 0.45).players[1].prediction).toEqual(
      agent.prediction,
    );
    agent.prediction.public = true;
    expect(sample().players[1].prediction).toEqual(agent.prediction);
  });
  it("先由失去标记的对手结算，再比较本方后续得分。对手未完成就舍弃该轮样本", () => {
    const game = table();
    game.sites["A-01"].slots[0] = "b";
    game.decision = {
      playerId: "a",
      kind: "optional",
      title: "选择奖励",
      options: [
        {
          id: "small",
          label: "直接领取",
          steps: [{ kind: "gain", actor: "a", data: { reward: { score: 5 } } }],
        },
        {
          id: "pending",
          label: "移除后领取",
          steps: [
            { kind: "remove-at", actor: "a", data: { slot: "A-01:0" } },
            { kind: "gain", actor: "a", data: { reward: { score: 10 } } },
          ],
        },
      ],
    };
    const before = structuredClone(game);
    const prompts: string[] = [];
    const result = probe(game, (view, strategy) => {
      if (view.me === "b") {
        prompts.push(view.decision!.kind);
        expect(strategy).toEqual(neutral);
      } else expect(strategy).toBe(style);
      return chooseBotAction(view, strategy);
    });
    expect(prompts).toEqual(["o:removed-marker"]);
    expect(result).toMatchObject({
      action: "pending",
      ranked: ["small", "pending"],
      stats: { samples: 1 },
    });
    expect(
      probe(game, (v, p) => (v.me === "b" ? null : chooseBotAction(v, p))),
    ).toMatchObject({
      action: "small",
      stats: { samples: 0 },
    });
    expect(game).toEqual(before);
  });

  it("教宗强制发动箴言时，费用和角色由对手在独立抽样手牌上选择", () => {
    const game = table();
    const [ivan, b] = game.players;
    ivan.oripathy!.entrepreneur = "fan-ivan";
    ivan.oripathy!.dilemmas = [
      { round: 3, side: "A", marker: true, used: false },
    ];
    ivan.revelation = { count: 0 };
    b.revelation = { count: 4 };
    b.hand = ["texas", "closure"];
    game.mainDone = false;
    game.mainRemaining = 1;
    const seen: string[] = [];
    const result = probe(game, (v, p) => {
      if (v.me === "b") {
        expect(v.players[0].hand).toEqual([]);
        expect(p).toEqual(neutral);
        seen.push(v.decision!.kind);
      }
      return chooseBotAction(v, p);
    });
    expect(seen).toContain("fan-sermon");
    expect(seen).toContain("fan-sermon-role");
    expect(result.stats.samples).toBe(1);
    expect(b.revelation.count).toBe(4);
  });

  it("教宗末轮末圈无特殊行动可转换时，保留能换一分的五个启示", () => {
    const game = table();
    const ivan = game.players[0];
    ivan.oripathy!.entrepreneur = "fan-ivan";
    ivan.revelation = { count: 5 };
    ivan.oripathy!.dilemmas = [
      { round: 7, side: "B", marker: true, used: false },
    ];
    const skill = "expert:dilemma:7:quick";
    expect(probe(game)).toMatchObject({
      action: "end",
      ranked: [skill, "end"],
      stats: { candidates: 2 },
    });
    const used = applyCommand(
      game,
      "a",
      projectView(game, "a").actions.find((a) => a.id === skill)!.command,
    );
    expect(evaluate(game, "a") - evaluate(used, "a")).toBe(1);
    game.lap = 1;
    expect(probe(game).action).toBe(skill);
  });

  it("候选拥挤仍比较同一战术的主行动和快速行动，保留首选且不增加宽度", () => {
    const game = table();
    const [a, b] = game.players;
    a.oripathy!.entrepreneur = "agnes";
    a.oripathy!.markers = 2;
    a.oripathy!.dilemmas = [{ round: 1, side: "A", marker: true, used: false }];
    a.city = "A-01";
    b.city = "B-01";
    a.wallet.cash = 60;
    a.wallet.ore = 10;
    game.mainDone = false;
    game.mainRemaining = 1;
    const seen: string[] = [];
    const result = probe(
      game,
      (v) => {
        seen.push(v.decision?.kind + "-" + v.mainDone);
        return null;
      },
      3,
    );
    expect(result.ranked.indexOf("expert:tactical:1:quick")).toBeGreaterThan(2);
    expect(result.stats.candidates).toBe(3);
    expect(seen.sort()).toEqual(["build-true", "place-false", "place-true"]);
  });

  it("水月观望盖牌与手牌在同一池内重抽，交换真实身份不影响样本", () => {
    const game = table();
    const mizuki = game.players[1];
    mizuki.oripathy!.entrepreneur = "fan-mizuki";
    mizuki.instructions = {
      3: {
        roles: ["texas"],
        owners: [],
        resources: [],
        facilities: [],
        spent: [],
      },
    };
    mizuki.hand = ["closure"];
    const copy = structuredClone(game);
    copy.players[1].hand = ["texas"];
    copy.players[1].instructions![3].roles = ["closure"];
    expect(projectView(copy, "a")).toEqual(projectView(game, "a"));
    for (const r of [0.15, 0.83]) {
      const world = determinize(game, "a", () => r);
      expect(world.players[1]).toEqual(
        determinize(copy, "a", () => r).players[1],
      );
      expect(projectView(world, "a")).toEqual(projectView(game, "a"));
      expect(determinize(game, "b", () => r).players[1]).toEqual(mizuki);
    }
  });

  it("下家回应沿用困难档的战术估值，且不使用本方风格", () => {
    const game = table();
    const view = projectView(game, "a");
    const state = applyCommand(game, "a", { type: "end" });
    const start = { state, lead: evaluate(state, "a") };
    const result = afterResponse(
      [[start, start]],
      [0, 1],
      view,
      (v, p) => {
        expect(v.me).toBe("b");
        expect(p).toEqual(neutral);
        return chooseBotAction(v, p);
      },
      evaluate,
      Infinity,
    );
    expect(result).toEqual({ samples: 1, advantage: 0 });
  });
});
