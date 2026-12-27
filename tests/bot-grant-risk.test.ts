import { expect, it } from "vitest";
import { chooseBotAction, planBotTurn } from "../packages/rules/src/bot.ts";
import {
  assessGrant,
  assessRequest,
} from "../packages/rules/src/bot-requests.ts";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function table() {
  const s = createGame(seats(2), {
    seed: 11,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 1,
    lap: 1,
    first: 0,
    active: 1,
    mainDone: true,
    mainRemaining: 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  b.oripathy!.entrepreneur = "pioneer";
  a.revelation = { count: 0 };
  b.revelation = { count: 4 };
  b.hand = ["elysium", "liskarm", "texas", "mountain", "cannott"];
  return s;
}
const choose = (v: PlayerView) =>
  chooseBotAction(v, {
    persona: "balanced",
    difficulty: "hard",
    insight: true,
  });
const ask = (s: GameState) =>
  applyCommand(s, "b", { type: "ability", action: "guest:0" });
const pick = (s: GameState, id: string, optionId: string) =>
  applyCommand(s, id, { type: "choose", optionId });
const response = (s: GameState) =>
  assessRequest(s, projectView(s, "a"), choose)?.id;

it("首轮拒绝对手低费多放两枚，重采样不受真实手牌顺序影响", () => {
  const s = ask(table());
  const before = structuredClone(s);
  for (const difficulty of ["normal", "hard"] as const)
    expect(
      planBotTurn(
        projectView(s, "a"),
        { persona: "balanced", difficulty },
        undefined,
        "risk",
        s,
      ).action?.id,
    ).toBe("no");
  expect(s).toEqual(before);
  s.players[1].hand.reverse();
  s.operativeDeck.reverse();
  expect(response(s)).toBe("no");
  const start = pick(
    pick(pick(s, "a", "yes"), "b", "3"),
    "b",
    "hand:liskarm:strategy",
  );
  const borrower = (g: GameState) =>
    scoreGame(g).find((r) => r.playerId === "b")!;
  const gain = (g: GameState) => borrower(g).total - borrower(s).total;
  const pieces = (g: GameState) =>
    Object.values(g.sites)
      .flatMap((site) => site.slots)
      .filter((id) => id === "b");

  // The requester can take two regions, independently of the default
  // policy. Both targets must pass the engine's current placement menu.
  const wide = pick(pick(start, "b", "F-1:0"), "b", "E-1:0");
  expect(wide.decision).toBeNull();
  expect(borrower(wide).regions).toEqual({ F: 4, E: 4 });
  expect(gain(wide)).toBeGreaterThanOrEqual(6);

  let t = start;
  for (let n = 0; t.decision && n < 10; n++) {
    const id = t.decision.playerId;
    t = applyCommand(t, id, choose(projectView(t, id))!.command);
  }
  expect(t.decision).toBeNull();
  expect(t.players[0].wallet.score - s.players[0].wallet.score).toBe(1);
  expect(borrower(t).regions).toEqual({ F: 4 });
  expect(gain(t)).toBe(4);

  // Hold the board fixed until the last seat ends the second lap. Resolve
  // the actual scheduled return, including the choice of marker destination.
  for (const branch of [wide, t]) {
    expect(pieces(branch)).toHaveLength(2);
    let end = applyCommand({ ...branch, lap: 2 }, "b", { type: "end" });
    expect(end.phase).toBe("cleanup");
    expect(end.decision).toMatchObject({ kind: "remove", playerId: "b" });
    for (let i = 0; end.phase === "cleanup" && end.decision && i < 5; i++) {
      const id = end.decision.playerId;
      end = applyCommand(end, id, choose(projectView(end, id))!.command);
    }
    expect(end.round).toBe(2);
    expect(pieces(end)).toHaveLength(1);
    expect(gain(end)).toBe(4);
    if (branch === t) expect(borrower(end).regions).toEqual({ F: 4 });
  }
});

it("同样的高收益技能也会挡住主动邀请，低风险时仍可发动", () => {
  const s = table();
  s.active = 0;
  s.round = 3;
  s.players[0].oripathy!.dilemmas = [
    { round: 3, side: "A", marker: true, used: false },
  ];
  const avoid: string[] = [];
  expect(
    assessGrant(s, projectView(s, "a"), choose, (a) => avoid.push(a.id)),
  ).toBeUndefined();
  expect(avoid).toEqual(["expert:dilemma:3:quick"]);
  s.players[1].hand = ["elysium"];
  expect(assessGrant(s, projectView(s, "a"), choose)?.group).toBe("quick");
});

it("同一公开换区效果按实际净支付区别对待，退回费用后不再高估消耗", () => {
  const request = (cost: number, refund: number) => {
    const s = table();
    s.players[1].wallet.cash = 20;
    s.decision = {
      kind: "fan-permission",
      playerId: "a",
      title: "借用",
      options: [
        {
          id: "yes",
          label: "允许",
          steps: [
            { kind: "pay", actor: "b", data: { cost: { cash: cost } } },
            { kind: "place-at", actor: "b", data: { slot: "F-1:0" } },
            { kind: "place-at", actor: "b", data: { slot: "E-1:0" } },
            { kind: "gain", actor: "b", data: { reward: { cash: refund } } },
            { kind: "gain", actor: "a", data: { reward: { score: 1 } } },
          ],
        },
        { id: "no", label: "拒绝", steps: [] },
      ],
    };
    return s;
  };
  const costly = request(20, 0),
    free = request(20, 20);
  const paid = pick(costly, "a", "yes"),
    rebated = pick(free, "a", "yes");
  expect(paid.sites["F-1"].slots[0]).toBe("b");
  expect(paid.sites["E-1"].slots[0]).toBe("b");
  expect(paid.players[1].wallet.cash).toBe(0);
  expect(rebated.players[1].wallet.cash).toBe(20);
  expect(response(costly)).toBe("yes");
  expect(response(free)).toBe("no");
});

it("金券最多的分支不能建造，另一分支补足异铁后仍应预见后续建造", () => {
  const initial = table();
  initial.round = 4;
  initial.players[1].revelation!.count = 3;
  initial.players[1].hand = ["texas", "elysium"];
  initial.players[1].wallet = {
    cash: 0,
    rock: 3,
    ore: 3,
    iron: 0,
    prime: 0,
    score: 0,
  };
  initial.sites["F-2"].slots[0] = "a";
  initial.sites["F-3"].slots[0] = "a";
  initial.market = ["administration@t"];
  initial.facilityDeck = [];
  const s = ask(initial);
  const mains: string[] = [];
  const check = () =>
    assessRequest(s, projectView(s, "a"), (v) => {
      const first = (prefix: string) =>
        v.actions.find((a) => a.id.startsWith(prefix))!;
      if (!v.decision) {
        const a = first("build") ?? first("deploy");
        mains.push(a.id);
        return a;
      }
      if (v.decision.kind === "fan-sermon-role")
        return first("hand:texas:strategy");
      if (v.decision.kind === "place") return first("F-1");
      if (v.decision.kind === "build") return first("administration");
      return v.actions[0];
    })?.id;
  expect(check()).toBe("yes");
  s.mainDone = false;
  s.mainRemaining = 1;
  expect(check()).toBe("no");
  expect(mains).toContain("build");
  expect(mains).toContain("deploy");
});
