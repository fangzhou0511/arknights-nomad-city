import { describe, it, expect } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction, rankBotActions } from "../packages/rules/src/bot.ts";
import { compareExtraActions } from "../packages/rules/src/bot-extra-action.ts";
import { evaluate } from "../packages/rules/src/bot-lookahead.ts";
import { DEFAULT_WEIGHTS } from "../packages/rules/src/bot-weights.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function game(n: number, count: number) {
  const s = createGame(seats(2), {
    seed: 11,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 8,
    lap: 2,
    first: 0,
    active: 0,
    mainDone: n !== 5,
    mainRemaining: n === 5 ? 1 : 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  b.oripathy!.entrepreneur = "martin";
  a.oripathy!.dilemmas = [{ round: n, side: "A", marker: true, used: false }];
  a.revelation = { count };
  b.revelation = { count: 0 };
  a.hand = ["elysium", "liskarm"];
  a.wallet = { cash: 0, rock: 0, iron: 0, ore: 0, prime: 0, score: 5 };
  return s;
}
const style = {
  difficulty: "hard",
  persona: "balanced",
  insight: true,
} as const;
function rank(s: GameState) {
  const v = projectView(s, "a"),
    rows = rankBotActions(v, style, s);
  compareExtraActions(s, v, rows, (w) => chooseBotAction(w, style));
  return rows;
}
const next = (s: GameState, id: string) =>
  applyCommand(
    s,
    "a",
    projectView(s, "a").actions.find((a) => a.id === id)!.command,
  );
describe("额外角色机会", () => {
  it.each([
    ["liskarm", 1],
    ["w", 2],
  ] as const)(
    "额外使用 %s 只结算本次新增的 %i 次临时影响力收回",
    (role, returns) => {
      const s = game(7, 0);
      const p = s.players[0];
      p.hand = p.hand.filter((id) => id !== role);
      p.coveredFlows = [role];
      const id = "role:flow:" + role + ":strategy";
      const before = structuredClone(s);
      const pick = () => rank(s).find((r) => r.action.id === id)!.score;
      const value = pick();
      expect(s).toEqual(before);
      let played = next(s, id);
      while (played.decision?.kind === "place")
        played = applyCommand(
          played,
          "a",
          chooseBotAction(projectView(played, "a"), style)!.command,
        );
      expect(played.scheduled).toHaveLength(1);
      const start = evaluate(s, "a"),
        instant = evaluate(played, "a") - start;
      played.decision = {
        kind: "test",
        title: "",
        playerId: "a",
        options: [
          {
            id: "return",
            label: "",
            steps: played.scheduled.map((x) => x.step),
          },
        ],
      };
      played.scheduled = [];
      played = next(played, "return");
      for (let i = 0; i < returns; i++) {
        expect(played.decision?.kind).toBe("remove");
        played = applyCommand(
          played,
          "a",
          chooseBotAction(projectView(played, "a"), style)!.command,
        );
      }
      const actual = evaluate(played, "a") - start;
      expect(actual).toBeLessThan(instant);
      expect(value).toBe(
        DEFAULT_WEIGHTS.role_strategy + actual * DEFAULT_WEIGHTS.res_score,
      );
      s.scheduled.push({
        at: "cleanup",
        step: { kind: "remove", actor: "a", data: { count: 1, who: "self" } },
      });
      expect(pick()).toBe(value);
      s.scheduled.push({
        at: "cleanup",
        step: { kind: "gain", actor: "b", data: { reward: { score: 3 } } },
      });
      expect(pick()).toBe(value);
      const v = projectView(s, "a"),
        rows = rankBotActions(v, style, s);
      const prior = rows.find((r) => r.action.id === id)!.score;
      compareExtraActions(s, v, rows, (w) =>
        w.decision?.kind === "remove" ? null : chooseBotAction(w, style),
      );
      expect(rows.find((r) => r.action.id === id)!.score).toBe(prior);
    },
  );
  it("比较盖放后可用技能，优先可争区的角色并实际使用", () => {
    const s = game(7, 4);
    const original = structuredClone(s);
    expect(rank(s)[0].action.id).toBe("expert:dilemma:7:quick");
    const menu = next(s, "expert:dilemma:7:quick");
    expect(rank(menu)[0].action.id).toBe("liskarm");
    const play = next(menu, "liskarm");
    expect(rank(play)[0].action.command.mode).toBe("flow|liskarm|strategy");
    expect(s).toEqual(original);
  });
  it("末圈无法发动时不白付，计分门槛本身有分时保留支付", () => {
    const s = game(7, 4);
    s.roleBlocked = true;
    expect(rank(s)[0].action.id).toBe("end");
    s.players[0].revelation!.count = 3;
    expect(rank(s)[0].action.id).toBe("expert:dilemma:7:quick");
  });
  it("比较费用后本人能发动的技能，等价时不多付", () => {
    const s = game(5, 4);
    const cost = next(s, "expert:dilemma:5:main");
    expect(rank(cost)[0].action.id).toBe("3");
    const menu = next(cost, "3");
    expect(rank(menu)[0].action.id).toBe("hand:liskarm:strategy");
    const copy = structuredClone(menu);
    copy.players[1].hand.reverse();
    copy.operativeDeck.reverse();
    expect(rank(copy)).toEqual(rank(menu));
  });
  it("末圈特派没有出手机会时直接拿分", () => {
    const s = game(7, 0);
    s.decision = {
      kind: "test",
      playerId: "a",
      title: "",
      options: [
        {
          id: "go",
          label: "",
          steps: [{ kind: "operative-draw", actor: "a" }],
        },
      ],
    };
    const menu = next(s, "go");
    expect(projectView(menu, "a").actions.length).toBeGreaterThan(1);
    expect(rank(menu)[0].action.id).toBe("score");
    menu.players[0].oripathy!.dilemmas = [];
    expect(rank(menu)).toEqual(
      rankBotActions(projectView(menu, "a"), style, menu),
    );
  });
  it("本回合最后一圈角色已封锁时，不购买将被弃置的额外牌", () => {
    const s = game(7, 4);
    s.round = 7;
    s.roleBlocked = true;
    expect(rank(s)[0].action.id).toBe("end");
    s.roleBlocked = false;
    expect(rank(s)[0].action.id).toBe("expert:dilemma:7:quick");
  });
  it("部署能立即拿下区块时，低收益的付费主技能不能挤掉部署", () => {
    const s = game(5, 3);
    s.players[0].hand = ["elysium"];
    s.market = [];
    const rows = rank(s);
    const ability = rows.find((r) => r.action.id === "expert:dilemma:5:main")!;
    const deploy = rows.find((r) => r.action.id === "deploy")!;
    expect(deploy.score).toBeGreaterThan(ability.score);
    expect(rows[0].action.id).toBe("deploy");
  });
  it("两档费用合计超过24个技能选项仍能比较，等价优先省下一枚", () => {
    const s = game(5, 4);
    s.players[0].hand = [
      "elysium",
      "texas",
      "cannott",
      "tinman",
      "mountain",
      "mlynar",
      "liskarm",
    ];
    const cost = next(s, "expert:dilemma:5:main");
    expect(
      projectView(next(cost, "3"), "a").actions.length +
        projectView(next(cost, "4"), "a").actions.length,
    ).toBeGreaterThan(24);
    cost.decision!.options.reverse();
    const fees = rank(cost);
    expect(fees[0].score).toBeGreaterThan(0);
    expect(fees[0].action.id).toBe("3");
  });
});
