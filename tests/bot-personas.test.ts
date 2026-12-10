import { describe, expect, it } from "vitest";
import { setImmediate } from "node:timers/promises";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  chooseBotAction,
  chooseBotCommand,
  planBotTurn,
  rankBotActions,
} from "../packages/rules/src/bot.ts";
import { DEFAULT_WEIGHTS } from "../packages/rules/src/bot-weights.ts";
import {
  measure,
  personaBonus,
  reviewPlan,
  startMemory,
  personasFor,
  type BotMemory,
  type BotPersona,
  type BotProfile,
} from "../packages/rules/src/bot-personas.ts";
import { PATTERN_BY_ID } from "../packages/rules/src/data.ts";
import type { GameState } from "../packages/rules/src/types.ts";

type Config = { expansion?: boolean; oripathy?: boolean; expert?: boolean };

/** One persona seat against standard bots; returns its main actions and memory. */
function play(profile: BotProfile, config: Config, seed: number, count = 3) {
  const players = Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `人机 ${i}`,
  }));
  let game: GameState = createGame(players, { ...config, seed });
  let memory: BotMemory | undefined;
  const mains: Record<string, number> = {};
  const rounds = { firstClaim: 9 };
  for (let n = 0; game.phase !== "finished"; n++) {
    expect(n).toBeLessThan(6000);
    const view = players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    if (view.me === "p0") {
      const plan = planBotTurn(view, profile, memory, `room-${seed}`);
      memory = plan.memory;
      expect(view.actions).toContainEqual(plan.action);
      const command = plan.action!.command;
      if (command.type === "main")
        mains[command.action!] = (mains[command.action!] ?? 0) + 1;
      game = applyCommand(game, view.me, command);
      if (rounds.firstClaim === 9 && game.players[0].claims.length)
        rounds.firstClaim = game.round;
    } else game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
  return { mains, memory: memory!, game, rounds };
}
describe("人机风格与难度", () => {
  // Every persona builds whenever it can afford to (a build outranks a
  // deployment by about 19 points), so the styles show in what they declare
  // and when. Over 30 seeds the aggressive seat always declared in round 1
  // and never a level II pattern; the builder declared later in 18 and took
  // a level II pattern in 13, including these two.
  it("感染者局中侵略型第一回合就宣告且不做Ⅱ级样式，建设型等着做Ⅱ级样式", async () => {
    const claims = async (persona: BotProfile["persona"]) => {
      const out = { first: 0, level2: 0 };
      for (const seed of [8, 13]) {
        // Whole games run synchronously; yield so vitest's worker RPC stays alive.
        await setImmediate();
        const { game, rounds } = play(
          { persona, difficulty: "hard" },
          { expansion: true, oripathy: true, expert: true },
          seed,
        );
        const me = game.players.find((p) => p.id === "p0")!;
        out.first += rounds.firstClaim;
        out.level2 += me.claims.filter(
          (c) => PATTERN_BY_ID[c.patternId]?.level === 2,
        ).length;
      }
      return out;
    };
    const aggressive = await claims("aggressive");
    const builder = await claims("builder");
    expect(aggressive.first).toBe(2);
    expect(aggressive.level2).toBe(0);
    expect(builder.first).toBeGreaterThan(aggressive.first);
    expect(builder.level2).toBeGreaterThan(0);
  }, 60_000);

  it("本体局禁用企业型：随机不会抽到，指定的也按随机抽取且不公开换路线", () => {
    const game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "对手" },
      ],
      { seed: 9 },
    );
    const plan = planBotTurn(
      projectView(game, "p0"),
      { persona: "company", difficulty: "hard" },
      undefined,
      "room",
    );
    expect(plan.memory.persona).not.toBe("company");
    expect(plan.memory.initial).toBe(plan.memory.persona);
    expect(plan.switched).toBeUndefined();
    expect(personasFor(false)).not.toContain("company");
    expect(personasFor(true)).toContain("company");
    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      const random = planBotTurn(
        projectView(game, "p0"),
        { persona: "random", difficulty: "hard" },
        undefined,
        seed,
      );
      expect(random.memory.persona).not.toBe("company");
    }
  });

  it("侵略型连续两回合失去阵地时改换路线，一回合受阻不切换", () => {
    let game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "对手" },
      ],
      { expansion: true, seed: 21 },
    );
    while (game.round < 3) {
      const view = game.players
        .map((p) => projectView(game, p.id))
        .find((v) => v.actions.length)!;
      game = applyCommand(game, view.me, chooseBotCommand(view)!);
    }
    const view = projectView(game, "p0");
    const now = measure(view);
    // Last round this seat held two more influence than it does now.
    const stalled: BotMemory = {
      ...startMemory(view, { persona: "aggressive", difficulty: "hard" }, "r"),
      round: view.round - 1,
      mark: { ...now, influence: now.influence + 2, gap: now.gap },
    };
    const once = reviewPlan(view, stalled);
    expect(once.persona).toBe("aggressive");
    expect(once.strikes).toBe(1);
    const twice = reviewPlan(view, { ...once, ...stalled, strikes: 1 });
    expect(twice.persona).not.toBe("aggressive");
    expect(twice.switches).toHaveLength(1);
    expect(twice.switches[0].reason).toContain("2 回合");
    const held = reviewPlan(view, { ...stalled, strikes: 1, mark: now });
    expect(held.persona).toBe("aggressive");
    expect(held.strikes).toBe(0);
  });

  it("守住阵地但被领先者连续拉开差距时同样改换路线", () => {
    let game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "对手" },
      ],
      { expansion: true, seed: 21 },
    );
    while (game.round < 5) {
      const view = game.players
        .map((p) => projectView(game, p.id))
        .find((v) => v.actions.length)!;
      game = applyCommand(game, view.me, chooseBotCommand(view)!);
    }
    const view = projectView(game, "p0");
    view.players.find((p) => p.id === "p1")!.wallet.score += 30;
    const now = measure(view);
    expect(now.gap).toBeGreaterThan(0);
    const memory: BotMemory = {
      ...startMemory(view, { persona: "builder", difficulty: "hard" }, "r"),
      round: view.round - 1,
      mark: { ...now, gap: now.gap - 5, built: now.built - 1 },
      strikes: 1,
    };
    const next = reviewPlan(view, memory);
    expect(next.persona).not.toBe("builder");
    expect(next.switches[0].reason).toBe("连续被领先者拉开差距 2 回合");
  });

  it("随机风格按种子固定，恢复后重复同一选择", () => {
    const game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "对手" },
      ],
      { expansion: true, seed: 4 },
    );
    const view = projectView(game, "p0");
    const random: BotProfile = { persona: "random", difficulty: "random" };
    const first = planBotTurn(view, random, undefined, "ABC123");
    const again = planBotTurn(
      JSON.parse(JSON.stringify(view)),
      random,
      undefined,
      "ABC123",
    );
    expect(again).toEqual(first);
    expect(first.memory.persona).not.toBe("balanced");
    const personas = new Set(
      ["a", "b", "c", "d", "e", "f", "g", "h"].map(
        (seed) => planBotTurn(view, random, undefined, seed).memory.persona,
      ),
    );
    expect(personas.size).toBeGreaterThan(1);
  });

  it("各难度在感染者企业家局中都只做合法选择并完成整局", async () => {
    for (const difficulty of ["easy", "normal", "hard"] as const) {
      await setImmediate();
      const { game, memory } = play(
        { persona: "random", difficulty },
        { expansion: true, oripathy: true, expert: true },
        31,
        4,
      );
      expect(game.phase).toBe("finished");
      expect(memory.difficulty).toBe(difficulty);
    }
  }, 60_000);
});

describe("人机权重表", () => {
  it("全部为有限数值，并可替换单项权重改变选择", () => {
    expect(
      Object.values(DEFAULT_WEIGHTS).every((v) => Number.isFinite(v)),
    ).toBe(true);
    let game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "对手" },
      ],
      { seed: 12 },
    );
    let checked = 0;
    for (let n = 0; game.phase !== "finished" && checked < 5; n++) {
      const view = game.players
        .map((p) => projectView(game, p.id))
        .find((v) => v.actions.length)!;
      const explore = view.actions.find(
        (a) => a.command.type === "main" && a.command.action === "explore",
      );
      if (explore) {
        const picked = chooseBotAction(view, {
          persona: "balanced",
          insight: true,
          weights: {
            ...DEFAULT_WEIGHTS,
            main_explore_early: 999,
            main_explore_late: 999,
          },
        });
        expect(picked).toEqual(explore);
        checked++;
      }
      game = applyCommand(game, view.me, chooseBotCommand(view)!);
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("风格决定企业家怎么打", () => {
  /** p0's first dilemma choice in an Oripathy game with entrepreneurs. */
  function dilemma(entrepreneur: string, seed = 23) {
    const players = ["p0", "p1", "p2"].map((id) => ({ id, name: id }));
    let game: GameState = createGame(players, {
      expansion: true,
      oripathy: true,
      expert: true,
      seed,
    });
    for (;;) {
      const view = players
        .map((p) => projectView(game, p.id))
        .find((v) => v.actions.length)!;
      if (view.me === "p0" && view.decision?.kind === "o:dilemma") {
        view.players.find((p) => p.id === "p0")!.oripathy!.entrepreneur =
          entrepreneur;
        return view;
      }
      game = applyCommand(game, view.me, chooseBotCommand(view)!);
    }
  }
  const side = (view: ReturnType<typeof dilemma>, persona: BotPersona) =>
    rankBotActions(view, { persona, insight: true })[0].action.command.optionId;

  it("同一位企业家，不同风格选不同的抉择面", () => {
    const agnes = dilemma("agnes");
    expect(agnes.round).toBe(1);
    // Placing once for good against twice with one piece leaving.
    expect(side(agnes, "conservative")).toBe("A");
    expect(side(agnes, "aggressive")).toBe("B");
    // Prime for the company's stock against placing twice.
    const pioneer = dilemma("pioneer");
    expect(side(pioneer, "company")).toBe("A");
    expect(side(pioneer, "aggressive")).toBe("B");
  });

  it("两面差不多时各局抽到的面不同，明显更强的一面总是选它", () => {
    // Pioneer's first board is even, its last clearly favours B.
    const sides = new Set<string | undefined>();
    for (const seed of [23, 24, 25, 26, 27, 28, 29, 30]) {
      const view = dilemma("pioneer", seed);
      sides.add(side(view, "balanced"));
      view.round = 7;
      expect(side(view, "balanced")).toBe("B");
      expect(side(view, "conservative")).toBe("B");
    }
    expect(sides).toEqual(new Set(["A", "B"]));
  });

  it("挑设施时侵略型看放置移动，保守型看多放影响力，企业型看企业与产资源", () => {
    const view = dilemma("agnes");
    const build = (facility: string, persona: BotPersona) => {
      const id = `${facility}@0:0:cash`;
      return personaBonus(
        persona,
        view,
        {
          id,
          label: id,
          group: "choice",
          command: { type: "choose", optionId: id },
        },
        "build",
        id,
      );
    };
    expect(build("escort", "aggressive")).toBeGreaterThan(0);
    expect(build("escort", "conservative")).toBeGreaterThan(0);
    expect(build("mercenary", "aggressive")).toBeGreaterThan(0);
    expect(build("mercenary", "conservative")).toBe(0);
    expect(build("office-red", "company")).toBeGreaterThan(0);
    expect(build("office-red", "aggressive")).toBe(0);
    expect(build("quarry-red", "company")).toBeGreaterThan(0);
    expect(build("quarry-red", "conservative")).toBe(0);
  });

  it("保守型的放置类角色偏好：本体局只在分差 1 以内选，有企业扩展时关闭", () => {
    const players = ["p0", "p1", "p2"].map((id) => ({ id, name: id }));
    const role = (expansion: boolean, persona: BotPersona, gap: number) => {
      const view = projectView(
        createGame(players, { expansion, seed: 5 }),
        "p0",
      );
      return personaBonus(
        persona,
        view,
        {
          id: "liskarm",
          label: "liskarm",
          group: "choice",
          command: { type: "choose", optionId: "liskarm" },
        },
        "select-role",
        "liskarm",
        gap,
      );
    };
    expect(role(false, "conservative", 0)).toBeGreaterThan(0);
    expect(role(false, "conservative", 1)).toBeGreaterThan(0);
    expect(role(false, "conservative", 2)).toBe(0);
    expect(role(false, "aggressive", 0)).toBe(0);
    expect(role(true, "conservative", 0)).toBe(0);
    expect(role(true, "aggressive", 0)).toBeGreaterThan(0);
  });
});
