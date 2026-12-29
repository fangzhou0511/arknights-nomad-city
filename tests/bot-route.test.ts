import { expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { compareDilemmas } from "../packages/rules/src/bot-native-dilemma.ts";
import {
  chooseBotAction,
  planBotTurn,
  rankBotActions,
} from "../packages/rules/src/bot.ts";
import { seats } from "./fixtures/table-rules.ts";

function table(held: number, other: number, recycle = true) {
  const s = createGame(seats(2), {
    seed: 42,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  s.phase = "select";
  s.round = 7;
  s.parallel = null;
  s.queue = [];
  const [p, q] = s.players;
  p.oripathy!.entrepreneur = "fan-ivan";
  p.oripathy!.dilemmas = [
    { round: 5, side: recycle ? "A" : "B", marker: true, used: false },
  ];
  p.revelation = { count: held, supply: 13 - held - other };
  q.revelation = { count: other };
  p.hand = ["elysium", "liskarm", "texas"];
  q.hand = ["mountain", "tinman"];
  s.decision = {
    kind: "test",
    title: "抉择",
    playerId: p.id,
    options: [
      { id: "go", label: "开始", steps: [{ kind: "o:dilemma", actor: p.id }] },
    ],
  };
  return applyCommand(s, p.id, { type: "choose", optionId: "go" });
}
function gap(s: ReturnType<typeof table>) {
  const view = projectView(s, "a");
  const ranked = rankBotActions(
    view,
    { difficulty: "hard", persona: "balanced", insight: true },
    s,
  );
  compareDilemmas(s, view, ranked, () => null);
  const value = (side: string) =>
    ranked.find((r) => r.action.command.optionId === side)!.score;
  return value("A") - value("B");
}
it.each(["normal", "hard"] as const)(
  "%s 本人可立即发动并争夺区块时会重估高库存，不能发动则保留库存",
  (difficulty) => {
    const s = table(12, 0);
    const before = structuredClone(s);
    expect(gap(s)).toBe(-7);
    const bot = planBotTurn(
      projectView(s, "a"),
      { persona: "balanced", difficulty },
      undefined,
      "route",
      s,
    );
    expect(bot.action?.command.optionId).toBe("A");
    expect(s).toEqual(before);
    s.players[0].hand = [];
    s.players[0].discard = [];
    const fallback = planBotTurn(
      projectView(s, "a"),
      { persona: "balanced", difficulty },
      undefined,
      "route",
      s,
    );
    expect(fallback.action?.command.optionId).toBe("B");
  },
);
it("同时计算给对手的分和免许可风险，不读取对手手牌内容", () => {
  const s = table(1, 8);
  // Four for Ivan, two for the opponent, plus a point for retaining veto.
  expect(gap(s)).toBe(21);
  s.players[1].hand = ["silverash", "amiya"];
  expect(gap(s)).toBe(21);
  s.players[1].oripathy!.turnBlocked = true;
  expect(gap(s)).toBe(14);
});
it("公开发放会让对方下一轮达到门槛，库存不足与技能封锁不虚增风险", () => {
  const s = table(8, 1);
  const before = gap(s);
  s.players[0].oripathy!.dilemmas.unshift({
    round: 1,
    side: "B",
    marker: false,
    used: false,
  });
  expect(gap(s)).toBeGreaterThan(before);
  s.players[1].oripathy!.turnBlocked = true;
  expect(gap(s)).toBe(before);
  s.players[1].oripathy!.turnBlocked = false;
  s.players[0].revelation!.supply = 1;
  expect(gap(s)).toBe(before);
});
it("只推演已知角色，实际结算放置与归还，不进入展示手牌或其他座位的选择", () => {
  const s = table(12, 0);
  const style = {
    difficulty: "hard",
    persona: "balanced",
    insight: true,
  } as const;
  const run = () => {
    const seen: string[] = [];
    const view = projectView(s, "a");
    const ranked = rankBotActions(view, style, s);
    compareDilemmas(s, view, ranked, (v) => {
      seen.push(v.me + "/" + v.decision?.kind);
      return chooseBotAction(v, style);
    });
    expect(seen).toContain("a/fan-sermon-role");
    expect(seen).toContain("a/place");
    expect(seen).toContain("a/remove");
    expect(seen).not.toContain("a/fan-role-pick");
    expect(seen.every((v) => v.startsWith("a/"))).toBe(true);
    return ranked.map((x) => [x.action.command.optionId, x.score]);
  };
  const a = run();
  s.players[1].hand = ["silverash", "amiya"];
  expect(run()).toEqual(a);
});
it("支付盖牌会挤占已解锁的箴言，不能在两条路线重复使用同一库存", () => {
  const s = table(8, 0);
  expect(gap(s)).toBe(-14);
  expect(gap(table(8, 0, false))).toBe(-7);
  // Six counters permit two payments and leave an empty stack, scoring the
  // printed empty-stock bonus only after the payments.
  expect(gap(table(6, 0, false))).toBe(21);
});
