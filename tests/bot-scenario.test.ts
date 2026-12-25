import { describe, expect, it } from "vitest";
import {
  dilemmaPathPlace,
  scoreChoice,
} from "../packages/rules/src/bot-choices.ts";
import {
  dilemmasAhead,
  dilemmaSlot,
  pace,
  roundsLeft,
} from "../packages/rules/src/bot-pace.ts";
import { personaBonus } from "../packages/rules/src/bot-personas.ts";
import { planCurves } from "../packages/rules/src/bot-plans.ts";
import { planBotTurn } from "../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
  Resource,
  TableRules,
} from "../packages/rules/src/types.ts";
import { acting, seats } from "./fixtures/table-rules.ts";

const at = (round: number, rules?: TableRules) => ({ round, rules });

describe("人机按剧本算回合", () => {
  it("官方 8 回合的局，进度就是回合数", () => {
    for (let round = 1; round <= 8; round++) {
      expect(pace(at(round))).toBe(round);
      expect(pace(at(round, { rounds: 8 }))).toBe(round);
      expect(roundsLeft(at(round))).toBe(9 - round);
    }
  });
  it("长局短局都从 1 走到 8，中间按比例", () => {
    for (const rounds of [2, 5, 6, 10, 12, 20]) {
      expect(pace(at(1, { rounds }))).toBe(1);
      expect(pace(at(rounds, { rounds }))).toBe(8);
      expect(roundsLeft(at(rounds, { rounds }))).toBe(1);
      for (let round = 2; round <= rounds; round++)
        expect(pace(at(round, { rounds }))).toBeGreaterThan(
          pace(at(round - 1, { rounds })),
        );
    }
    expect(pace(at(1, { rounds: 1 }))).toBe(8);
  });
  it("红区按剧本的回合开放", () => {
    const g = createGame(seats(4), { seed: 3, rules: { redZone: { 4: 2 } } });
    const view = { ...projectView(g, "a"), round: 2 };
    const plan = { plan: "prime", cities: {}, vacated: {} };
    const curve = (v: PlayerView) => planCurves(v, plan as never);
    // 官方 4 人第 4 回合才开：第 2 回合还只是走到边上等。
    expect(curve(view).cityRank).toBe(25);
    expect(curve({ ...view, rules: undefined }).cityRank).not.toBe(25);
  });
});

const value: Record<Resource, number> = {
  rock: 1.1,
  ore: 1.5,
  iron: 1.7,
  cash: 0.4,
  prime: 6,
  score: 7,
};
function side(id: "A" | "B", round: number, rules?: TableRules) {
  const view = {
    me: "p0",
    round,
    rules,
    market: ["a@1", "b@2"],
    patterns: [],
    decision: null,
    players: [
      {
        id: "p0",
        enterprise: {},
        availableMarkers: 10,
        oripathy: { entrepreneur: "pioneer", dilemmas: [] },
      },
    ],
  } as unknown as PlayerView;
  const action = { id, label: id, command: { optionId: id } } as LegalAction;
  return {
    path: scoreChoice({
      view,
      action,
      kind: "o:dilemma",
      id,
      value,
      siteValue: () => 0,
    })!,
    lean: personaBonus("company", view, action, "o:dilemma", id, 0),
  };
}

describe("人机选挪过的抉择", () => {
  const moved: TableRules = { dilemmas: [2, 4, 0, 8] };
  it("认得现在是牌面第几回合的抉择，也知道后面还有哪几次", () => {
    expect(dilemmaSlot(at(3))).toBe(3);
    expect(dilemmaSlot(at(2, moved))).toBe(1);
    expect(dilemmaSlot(at(8, moved))).toBe(7);
    expect(dilemmasAhead(at(1))).toEqual([3, 5, 7]);
    expect(dilemmasAhead(at(2, moved))).toEqual([3, 7]);
    // 6 回合的局等不到第 7 回合那次。
    expect(dilemmasAhead(at(1, { rounds: 6 }))).toEqual([3, 5]);
  });
  it("不做的那次不算进路线", () => {
    const place = (ahead?: number[]) =>
      dilemmaPathPlace("pioneer", {}, 3, "B", ahead);
    expect(place([1, 5, 7])).toBe(place());
    expect(place([])).toBeCloseTo(-0.039);
  });
  it("挪了回合还是按那张牌选，不是抛硬币", () => {
    // 拓荒企业家的最后一次抉择，B 面明显更好。
    const gap = (round: number, rules?: TableRules) =>
      side("B", round, rules).path - side("A", round, rules).path;
    expect(gap(7)).toBeGreaterThan(1);
    expect(gap(8, moved)).toBeGreaterThan(1);
  });
  it("短局等不到的那次抉择不影响前面的选择", () => {
    const gap = (rules?: TableRules) =>
      side("B", 3, rules).path - side("A", 3, rules).path;
    // 第 3 回合和第 7 回合有搭配；6 回合的局没有第 7 回合。
    expect(gap({ rounds: 6 })).not.toBeCloseTo(gap());
    expect(gap({ rounds: 8 })).toBeCloseTo(gap());
  });
  it("性格偏爱的那一面也跟着牌走", () => {
    expect(side("A", 7).lean).toBe(1.5);
    expect(side("A", 8, moved).lean).toBe(1.5);
    expect(side("B", 8, moved).lean).toBe(0);
  });
  it("长局、短局、挪了抉择的局，四档人机都打得完", () => {
    const tables: TableRules[] = [
      { rounds: 5, dilemmas: [1, 2, 3, 5] },
      { rounds: 11, dilemmas: [2, 5, 0, 11], redZone: { 3: 2 } },
    ];
    for (const [i, rules] of tables.entries()) {
      let g: GameState = createGame(seats(3), {
        expansion: true,
        oripathy: true,
        expert: true,
        seed: 70 + i,
        rules,
      });
      const memory: Record<string, never> = {};
      const tiers = ["beginner", "easy", "normal", "hard"] as const;
      for (let n = 0; g.phase !== "finished" && n < 6000; n++) {
        const id = acting(g)!;
        const turn = planBotTurn(
          projectView(g, id),
          {
            persona: "company",
            difficulty: tiers[("abc".indexOf(id) + i) % 4],
          },
          memory[id],
          id,
        );
        memory[id] = turn.memory as never;
        g = applyCommand(g, id, turn.action!.command);
      }
      expect(g.phase).toBe("finished");
      for (const p of g.players)
        expect(p.oripathy?.dilemmas.length).toBe(i ? 3 : 4);
    }
  }, 120000);
});
