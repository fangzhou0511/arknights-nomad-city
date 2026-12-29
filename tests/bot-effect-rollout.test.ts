import { describe, expect, it, vi } from "vitest";
import { effectRollout } from "../packages/rules/src/bot-effect-rollout.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { PlayerView, Step } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";
import { expert, table } from "./fixtures/pack-table.ts";
import { install, start, until } from "./fixtures/scenario-pack.ts";

function menu(steps: Step[]) {
  const game = createGame(seats(2), {
    seed: 3,
    expansion: true,
    fanCards: ["facility-black-market", "facility-office-tower"],
  });
  Object.assign(game, {
    phase: "actions",
    round: 4,
    lap: 1,
    queue: [],
    parallel: null,
    active: 0,
  });
  game.decision = {
    playerId: "a",
    kind: "optional",
    title: "测试",
    options: [
      { id: "go", label: "发动", steps },
      { id: "skip", label: "跳过", steps: [] },
    ],
  };
  return game;
}
function build() {
  const game = menu([]);
  game.decision = null;
  const p = game.players[0];
  p.wallet.cash = 60;
  p.city = "A-01";
  p.enterprise = { heide: 0 };
  game.activeEnterprises = ["heide"];
  game.market[0] = "fan-black-market@1";
  game.market[1] = "fan-office-tower-blue@1";
  return applyCommand(game, "a", { type: "main", action: "build" });
}
const first = (v: PlayerView) => v.actions[0];
const get = (v: PlayerView, id: string) => v.actions.find((a) => a.id === id)!;
const gain: Step = { kind: "gain", actor: "a", data: { reward: { score: 3 } } };

describe("有限步规则试走", () => {
  it("计入支付、连锁放置与区域分，不把他人的收益计入本方，原局不变", () => {
    const g = menu([
      { kind: "pay", actor: "a", data: { cost: { score: 1 } } },
      gain,
      { ...gain, actor: "b" },
      { kind: "place", actor: "a", data: { count: 1 } },
    ]);
    g.players[0].wallet.score = 1;
    const v = projectView(g, "a");
    const before = structuredClone(g);
    const choose = vi.fn((next: PlayerView) => get(next, "F-1:0"));
    expect(effectRollout(g, v, get(v, "go"), choose)).toBeCloseTo(6);
    expect(choose).toHaveBeenCalledOnce();
    expect(effectRollout(g, v, get(v, "skip"), choose)).toBe(0);
    expect(g).toEqual(before);
  });

  it("手写设施入场可继续升级，黑市真实扣费；牌库顺序和随机种子不影响选择", () => {
    const g = build();
    const trial = (game: typeof g) => {
      const v = projectView(game, "a");
      const cost = effectRollout(
        game,
        v,
        get(v, "fan-black-market@1:0:cash"),
        first,
      );
      const chain = vi.fn(first);
      const tower = effectRollout(
        game,
        v,
        get(v, "fan-office-tower-blue@1:0:cash"),
        chain,
      );
      expect(chain.mock.calls[0][0].decision?.kind).toBe("upgrade");
      expect(chain.mock.calls[0][0].players[1].hand).toEqual([]);
      expect(tower).toBeGreaterThan(1);
      expect(cost).toBeLessThan(0);
      return { cost, tower };
    };
    const copy = structuredClone(g);
    copy.randomState = 17;
    copy.facilityDeck.reverse();
    copy.operativeDeck.reverse();
    expect(projectView(copy, "a")).toEqual(projectView(g, "a"));
    expect(trial(copy)).toEqual(trial(g));
  });

  it("企业家插件的行动经真实规则结算，不从标签推测", () => {
    const { g, me } = table(expert({}, [{ do: "gain", res: { score: 3 } }]));
    const v = projectView(g, me);
    const skill = v.actions.find((a) => a.label === "试一下")!;
    expect(effectRollout(g, v, skill, first)).toBeCloseTo(3);
  });

  it("特殊阶段只算当前一人的一次决定，不继续下位玩家的交易", () => {
    const cards = install({
      phases: [
        {
          name: "集市",
          at: "covered",
          how: "turns",
          laps: 2,
          pass: true,
          text: "得 2 分",
          do: [{ do: "gain", res: { score: 2 } }],
        },
      ],
    });
    const g = until(start(3, cards), (s) => !!s.stage);
    const v = projectView(g, g.decision!.playerId);
    const choose = vi.fn(first);
    expect(effectRollout(g, v, get(v, "go"), choose)).toBeCloseTo(2);
    expect(effectRollout(g, v, get(v, "pass"), choose)).toBe(0);
    expect(choose).not.toHaveBeenCalled();
  });

  it("真掷骰、抽牌以及带私人区域的模组不使用单次样本估价", () => {
    const { g, me } = table(
      expert({}, [
        { do: "dice", sides: 6, as: "die", log: "掷出 {die}" },
        { do: "gain", res: { score: 1 } },
      ]),
    );
    const v = projectView(g, me);
    expect(
      effectRollout(
        g,
        v,
        v.actions.find((a) => a.label === "试一下")!,
        first,
      ),
    ).toBeUndefined();
    const game = menu([{ kind: "operative-draw", actor: "a" }]);
    const roll = () => {
      const view = projectView(game, "a");
      return effectRollout(game, view, get(view, "go"), first);
    };
    expect(roll()).toBeUndefined();
    game.decision!.options[0].steps = [gain];
    game.script = install(
      { rules: { toll: 3 } },
      { zones: { 秘密: { start: "", see: "self" } } },
    )[0];
    expect(roll()).toBeUndefined();
    game.players[1].fanState = { [game.script]: { 秘密: "甲" } };
    expect(roll()).toBeUndefined();
    // Also reject a private zone on another seat's card independently
    // of the scenario itself, even when its secret value changes.
    const module = game.script;
    delete game.script;
    expect(roll()).toBeUndefined();
    game.players[1].fanState[module].秘密 = "乙";
    expect(roll()).toBeUndefined();
  });

  it("拒绝替对手选择、无效候选、未结算的中间状态和过长购买链", () => {
    const g = menu([gain, { kind: "place", actor: "b", data: { count: 1 } }]);
    const v = projectView(g, "a");
    const choose = vi.fn(first);
    expect(effectRollout(g, v, get(v, "go"), choose)).toBeUndefined();
    expect(choose).not.toHaveBeenCalled();
    expect(
      effectRollout(g, v, { ...get(v, "go"), id: "invalid" }, first),
    ).toBeUndefined();
    const game = build(),
      view = projectView(game, "a");
    const buy = get(view, "fan-black-market@1:0:cash");
    expect(effectRollout(game, view, buy, () => null)).toBeUndefined();
    const again = vi.fn((next: PlayerView) => get(next, "ore:1"));
    expect(effectRollout(game, view, buy, again)).toBeUndefined();
    expect(again).toHaveBeenCalledTimes(6);
  });
});
