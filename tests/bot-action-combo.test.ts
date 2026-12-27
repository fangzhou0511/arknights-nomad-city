import { describe, it, expect, vi } from "vitest";
import {
  createGame,
  projectView,
  applyCommand,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction, rankBotActions } from "../packages/rules/src/bot.ts";
import {
  compareActionCombos,
  replayCombo,
} from "../packages/rules/src/bot-action-combo.ts";
import { determinize, evaluate } from "../packages/rules/src/bot-lookahead.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function game() {
  const s = createGame(seats(2), {
    seed: 11,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 7,
    lap: 1,
    first: 0,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  b.oripathy!.entrepreneur = "martin";
  a.oripathy!.dilemmas = [{ round: 7, side: "A", marker: true, used: false }];
  a.revelation = { count: 4 };
  b.revelation = { count: 0 };
  a.hand = ["eunectes", "mountain"];
  a.wallet = { cash: 40, rock: 3, iron: 3, ore: 4, prime: 0, score: 5 };
  return s;
}
const style = {
  difficulty: "hard",
  persona: "balanced",
  insight: true,
} as const;
const choose = (v: PlayerView) => chooseBotAction(v, style);
function compare(s: GameState, v = projectView(s, "a"), policy = choose) {
  const rows: Parameters<typeof compareActionCombos>[2] = rankBotActions(
    v,
    style,
    s,
  );
  compareActionCombos(s, v, rows, policy, "hard", (f) =>
    rankBotActions(f, style),
  );
  return rows
    .filter((r) => r.comboLead !== undefined)
    .map((r) => [r.action.id, r.comboLead]);
}
const play = (s: GameState, id: string) =>
  applyCommand(
    s,
    "a",
    projectView(s, "a").actions.find((a) => a.id === id)!.command,
  );
function resolve(s: GameState) {
  for (let i = 0; s.decision && i < 10; i++)
    s = applyCommand(s, "a", choose(projectView(s, "a"))!.command);
  expect(s.decision).toBeFalsy();
  return s;
}
describe("跨主行动的额外角色结算", () => {
  it("末轮组合预算耗尽后沿用原排序，不写入局部计划", () => {
    const s = game();
    s.round = 8;
    const v = projectView(s, "a");
    const rows = rankBotActions(v, style, s);
    const prior = structuredClone(rows);
    let calls = 0;
    compareActionCombos(
      s,
      v,
      rows,
      (f) => {
        calls++;
        return choose(f);
      },
      "normal",
      (f) => rankBotActions(f, style),
      0,
    );
    expect(calls).toBe(0);
    expect(rows).toEqual(prior);
  });
  it("沿入围组合重放到真实已支付棋盘，临时失去支付能力时放弃该线", () => {
    const s = game();
    s.round = 8;
    const v = projectView(s, "a");
    const rows: Parameters<typeof compareActionCombos>[2] = rankBotActions(
      v,
      style,
      s,
    );
    compareActionCombos(s, v, rows, choose, "hard", (f) =>
      rankBotActions(f, style),
    );
    const row = rows.find((r) => r.action.id === "deploy")!;
    const before = structuredClone(s);
    expect(row.comboPlan?.[0]).toEqual(row.action.command);
    // The first sampled market has a different refill from the original.
    // A missing target must discard the line, never substitute an action.
    expect(replayCombo(s, "a", row.comboPlan!)).toBeUndefined();
    let seed = 1;
    const world = determinize(
      structuredClone(s),
      "a",
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    const end = replayCombo(world, "a", row.comboPlan!)!;
    expect(end.mainDone).toBe(true);
    expect(end.decision).toBeFalsy();
    expect(end.players[end.active].id).toBe("a");
    expect(end.players[0].revelation!.count).toBeLessThan(
      s.players[0].revelation!.count,
    );
    expect(evaluate(end, "a")).toBe(row.comboLead);
    expect(s).toEqual(before);
    world.players[0].revelation!.count = 0;
    expect(replayCombo(world, "a", row.comboPlan!)).toBeUndefined();
  }, 20000);
  it("用相同的重采样事件比较付费移动和建设后额外角色免费移动", () => {
    const s = game();
    s.first = 1;
    s.players[0].city = s.board.nodes[0].id;
    s.players[1].city = s.board.nodes.at(-1)!.id;
    const menus = new Set<boolean>();
    const v = projectView(s, "a");
    v.actions = v.actions.filter(
      (a) => ["build", "city"].includes(a.id) || a.group === "quick",
    );
    const rows = compare(s, v, (follow) => {
      if (follow.decision?.kind === "city")
        menus.add(follow.actions.some((a) => a.label.includes("免费")));
      return choose(follow);
    });
    expect(menus).toEqual(new Set([true, false]));
    expect(rows.map(([id]) => id)).toEqual(["build", "city"]);
    expect(rows[0][1]).toBeGreaterThan(rows[1][1] as number);
  }, 20000);
  it("用合法支付、本人选牌和完整技能产生的实际分差，保留原局面", () => {
    const s = game(),
      before = structuredClone(s);
    const rows = compare(s);
    expect(s).toEqual(before);
    const main = resolve(play(s, "deploy"));
    const menu = play(main, "expert:dilemma:7:quick");
    const leads = main.players[0].hand.flatMap((id) => {
      const face = play(menu, id);
      return projectView(face, "a")
        .actions.filter((a) => a.command.type === "role")
        .map((a) => evaluate(resolve(play(face, a.id)), "a"));
    });
    expect(rows).toContainEqual(["deploy", Math.max(...leads)]);
    expect(rows.some(([id]) => id === "build")).toBe(true);
  }, 20000);
  it.each([0, 200])(
    "不读取对手手牌次序、牌堆次序或真实随机数（每次计时推进 %i 毫秒）",
    (step) => {
      const s = game();
      // Compare the same search depth on both deals. Exercise both
      // completion and expiry of the optional 120 ms continuation.
      let now = 0;
      const clock = vi
        .spyOn(performance, "now")
        .mockImplementation(() => (now += step));
      try {
        const before = compare(s);
        expect(before.length).toBeGreaterThan(0);
        s.players[1].hand.reverse();
        s.operativeDeck.reverse();
        s.facilityDeck.reverse();
        for (const deck of Object.values(s.eventDecks)) deck.reverse();
        s.randomState++;
        now = 0;
        expect(compare(s)).toEqual(before);
      } finally {
        clock.mockRestore();
      }
    },
    20000,
  );
  it("不为支付不足、禁止发动、早期、过期视图或未完成选择增加分差", () => {
    const s = game(),
      v = projectView(s, "a");
    s.revision++;
    expect(compare(s, v)).toEqual([]);
    s.revision--;
    s.roleBlocked = true;
    expect(compare(s)).toEqual([]);
    s.roleBlocked = false;
    s.round = 2;
    expect(compare(s)).toEqual([]);
    s.round = 7;
    v.actions = v.actions.filter((a) => a.id !== "build");
    expect(compare(s, v, () => null)).toEqual([]);
    s.players[0].revelation!.count = 2;
    expect(compare(s)).toEqual([]);
  });
});
