import { beforeAll, describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import { labelCost } from "../packages/rules/src/bot-choices.ts";
import type { LegalAction, PlayerView } from "../packages/rules/src/types.ts";

const VALUE = { rock: 1.1, ore: 1.5, iron: 1.7, cash: 0.4, prime: 6, score: 7 };

// 保留并行选择时的座位顺序，只为第一个能行动的玩家构造完整视图。
function nextBotView(game: ReturnType<typeof createGame>) {
  const seat = game.players.find((p) => getLegalActions(game, p.id).length);
  return seat && projectView(game, seat.id);
}

/** Every choice a bot seat makes in an all-bot Oripathy game with entrepreneurs. */
function oripathyChoices(count: number, seed: number) {
  const seen: { view: PlayerView; action: LegalAction }[] = [];
  let game = createGame(
    Array.from({ length: count }, (_, i) => ({
      id: `bot-${i}`,
      name: `人机 ${i}`,
    })),
    { expansion: true, oripathy: true, expert: true, seed },
  );
  for (let n = 0; game.phase !== "finished" && n < 4000; n++) {
    const view = nextBotView(game)!;
    const action = chooseBotAction(view)!;
    seen.push({ view, action });
    game = applyCommand(game, view.me, action.command);
  }
  expect(game.phase).toBe("finished");
  return seen;
}

describe("人机使用正常玩家视图做出合法选择", () => {
  it.each(
    [2, 3, 4].flatMap((count) =>
      [
        { expansion: false, oripathy: false, expert: false },
        { expansion: true, oripathy: false, expert: false },
        { expansion: true, oripathy: true, expert: false },
        { expansion: true, oripathy: true, expert: true },
      ].map((config) => ({ count, ...config })),
    ),
  )(
    "$count 人 / 企业 $expansion / 感染者 $oripathy / 专家 $expert：完成八回合并恢复后继续相同选择",
    ({ count, expansion, oripathy, expert }) => {
      let game = createGame(
        Array.from({ length: count }, (_, i) => ({
          id: `bot-${i}`,
          name: `人机 ${i}`,
        })),
        { expansion, oripathy, expert, seed: 52 },
      );
      for (let n = 0; game.phase !== "finished"; n++) {
        expect(n, `${game.phase}: ${game.decision?.title}`).toBeLessThan(2000);
        const view = nextBotView(game)!;
        expect(view).toBeDefined();
        const before = JSON.stringify(view);
        const action = chooseBotAction(view)!;
        expect(JSON.stringify(view)).toBe(before);
        expect(view.actions).toContainEqual(action);
        if (n % 50 === 0)
          expect(
            chooseBotAction(
              projectView(JSON.parse(JSON.stringify(game)), view.me),
            ),
          ).toEqual(action);
        game = applyCommand(game, view.me, action.command);
      }
      expect(game.round).toBe(8);
      expect(game.finalScores).toHaveLength(count);
      expect(
        game.players.every(
          (p) =>
            projectView(game, p.id).players.find((v) => v.id === p.id)!
              .availableMarkers >= 0,
        ),
      ).toBe(true);
    },
  );
  it("并行采集不会撤回已选节点形成循环，完成后等待其他玩家", () => {
    let game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "朋友" },
      ],
      { seed: 52 },
    );
    for (let n = 0; game.phase !== "actions"; n++) {
      const p = game.players.find(
        (p) => projectView(game, p.id).actions.length,
      )!;
      game = applyCommand(
        game,
        p.id,
        chooseBotAction(projectView(game, p.id))!.command,
      );
    }
    game.phase = "harvest";
    game.parallel = null;
    game.queue = [];
    game.decision = {
      playerId: "p0",
      kind: "fixture",
      title: "准备采集",
      options: [
        {
          id: "begin",
          label: "采集",
          steps: [{ kind: "parallel-harvest", actor: "p0" }],
        },
      ],
    };
    game = applyCommand(game, "p0", { type: "choose", optionId: "begin" });
    for (let n = 0; projectView(game, "p0").actions.length; n++) {
      expect(n).toBeLessThan(12);
      const action = chooseBotAction(projectView(game, "p0"))!;
      expect(action.command.optionId).not.toMatch(/^unselect:|^reset$/);
      game = applyCommand(game, "p0", action.command);
    }
    expect(game.parallel!.players.p0.ready).toBe(true);
    expect(chooseBotAction(projectView(game, "p0"))).toBeNull();
  });
});

describe("人机按局面处理感染者企业家选择", () => {
  let choices: ReturnType<typeof oripathyChoices> = [];
  beforeAll(() => {
    choices = [2, 3, 4].flatMap((count) =>
      [11, 52].flatMap((seed) => oripathyChoices(count, seed)),
    );
  }, 60_000);
  const of = (kind: string) =>
    choices.filter(
      ({ view }) => view.decision?.kind === kind && view.actions.length > 1,
    );

  it("企业家、抉择与合作企业不再固定选择第一项", () => {
    for (const kind of ["o:entrepreneur-draft", "o:dilemma", "company-draft"]) {
      const made = of(kind);
      expect(made.length, kind).toBeGreaterThan(0);
      expect(
        made.some(({ view, action }) => action !== view.actions[0]),
        kind,
      ).toBe(true);
    }
  });

  it("指令与声望取足可用数量", () => {
    for (const kind of ["o:commands", "o:investment-roll"])
      for (const { view, action } of of(kind)) {
        const counts = view.actions.map((a) => Number(/\d+/.exec(a.label)![0]));
        if (view.actions.some((a) => /支付/.test(a.label))) continue;
        expect(Number(/\d+/.exec(action.label)![0])).toBe(Math.max(...counts));
      }
  });

  it("合计费用选择损失最小的组合", () => {
    const payments = [
      "o:basic-payment",
      "o:build-payment",
      "o:investment",
    ].flatMap(of);
    expect(payments.length).toBeGreaterThan(0);
    for (const { view, action } of payments) {
      const cheapest = Math.min(
        ...view.actions.map((a) => labelCost(view, a.label, VALUE)),
      );
      expect(labelCost(view, action.label, VALUE)).toBe(cheapest);
    }
  });

  it("企业家收尾有可用能力时不直接跳过", () => {
    for (const { view, action } of of("o:entrepreneur-cleanup"))
      if (view.actions.some((a) => a.command.optionId === "invest"))
        expect(action.command.optionId).not.toBe("done");
  });
});
