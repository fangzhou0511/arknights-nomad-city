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

function table(round: number, force = false, n: 2 | 3 = 2) {
  const s = createGame(seats(n), {
    seed: 11,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round,
    lap: 1,
    first: 0,
    active: force ? 0 : 1,
    mainDone: true,
    mainRemaining: 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b, c] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  b.oripathy!.entrepreneur = "pioneer";
  if (force)
    a.oripathy!.dilemmas = [{ round: 3, side: "A", marker: true, used: false }];
  a.revelation = { count: 0 };
  b.revelation = { count: 4 };
  b.hand = ["elysium", "liskarm"];
  a.wallet.cash = 0;
  b.wallet.cash = 0;
  if (c) {
    c.oripathy!.entrepreneur = "martin";
    c.revelation = { count: 3 };
    c.hand = ["texas"];
    c.wallet.cash = 0;
  }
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
const answer = (s: GameState) =>
  assessRequest(s, projectView(s, "a"), choose)?.id;
const pick = (s: GameState, id: string, optionId: string) =>
  applyCommand(s, id, { type: "choose", optionId });
function resolve(s: GameState) {
  for (let i = 0; s.decision && i < 10; ++i) {
    const id = s.decision.playerId;
    s = applyCommand(s, id, choose(projectView(s, id))!.command);
  }
  expect(s.decision).toBeNull();
  return s;
}

it("双人前期拿确定得分，不把对手可能暂占的区块全当成终局分", () => {
  const s = ask(table(3));
  const original = structuredClone(s);
  for (const difficulty of ["normal", "hard"] as const)
    expect(
      planBotTurn(
        projectView(s, "a"),
        { persona: "balanced", difficulty },
        undefined,
        "offer",
        s,
      ).action?.id,
    ).toBe("yes");
  expect(s).toEqual(original);
  const accepted = pick(s, "a", "yes");
  for (const n of [3, 4]) {
    const paid = pick(accepted, "b", String(n));
    const t = resolve(pick(paid, "b", "hand:elysium:tactic"));
    expect(t.players[0].wallet.score - s.players[0].wallet.score).toBe(1);
    expect(t.players[0].wallet.cash).toBe(n === 4 ? 4 : 0);
    expect(t.players[0].revelation!.count).toBe(n);
    expect(t.players[1].revelation!.used).toBe(true);
  }
});
it("同一牌面末轮拒绝足以反超的支线，确定无害时仍同意", () => {
  const base = table(8);
  base.players[0].wallet.score = 2;
  const s = ask(base);
  expect(answer(s)).toBe("no");
  const t = pick(
    pick(pick(s, "a", "yes"), "b", "3"),
    "b",
    "hand:liskarm:strategy",
  );
  const scores = scoreGame(resolve(t));
  expect(scores.find((r) => r.playerId === "b")!.total).toBeGreaterThan(
    scores.find((r) => r.playerId === "a")!.total,
  );
  base.players[1].hand = ["elysium"];
  expect(answer(ask(base))).toBe("yes");
});
it("主动邀请按真实角色支付链结算，不占对方主动次数", () => {
  const s = table(3, true);
  const before = structuredClone(s);
  const action = assessGrant(s, projectView(s, "a"), choose)!;
  expect(action?.group).toBe("quick");
  expect(s).toEqual(before);
  const menu = applyCommand(s, "a", action.command);
  const target = assessGrant(menu, projectView(menu, "a"), choose)!;
  expect(target?.id).toBe("b");
  const t = resolve(
    pick(
      pick(applyCommand(menu, "a", target.command), "b", "4"),
      "b",
      "hand:elysium:tactic",
    ),
  );
  expect(t.players[0].wallet.score - s.players[0].wallet.score).toBe(1);
  expect(t.players[0].wallet.cash).toBe(8);
  expect(t.players[1].wallet.cash).toBe(3);
  expect(t.players[1].revelation!.used).not.toBe(true);
});
it("强制行动末轮仅有危险目标时回避，有安全对象时选安全对象", () => {
  const s = table(8, true);
  const avoid: string[] = [];
  expect(
    assessGrant(s, projectView(s, "a"), choose, (a) => avoid.push(a.id)),
  ).toBeUndefined();
  expect(avoid).toEqual(["expert:dilemma:3:quick"]);
  const three = table(8, true, 3);
  const invite = assessGrant(three, projectView(three, "a"), choose)!;
  const menu = applyCommand(three, "a", invite.command);
  expect(assessGrant(menu, projectView(menu, "a"), choose)?.id).toBe("c");
});
it("末轮可选邀请无法结算时留住标记，必选菜单仍能继续", () => {
  for (const round of [3, 8]) {
    const s = table(round, true);
    const v = projectView(s, "a");
    const avoid: string[] = [];
    expect(
      assessGrant(
        s,
        v,
        () => null,
        (a) => avoid.push(a.id),
      ),
    ).toBeUndefined();
    expect(avoid).toEqual(round === 8 ? ["expert:dilemma:3:quick"] : []);
    const menu = applyCommand(
      s,
      "a",
      v.actions.find((a) => a.id === "expert:dilemma:3:quick")!.command,
    );
    const mandatory: string[] = [];
    assessGrant(
      menu,
      projectView(menu, "a"),
      () => null,
      (a) => mandatory.push(a.id),
    );
    expect(mandatory).toEqual([]);
  }
});
it("调换真实暗牌与牌序不改变选择，过期或私密请求不接管", () => {
  const s = ask(table(3));
  const view = projectView(s, "a");
  const before = answer(s);
  s.players[1].hand.reverse();
  s.operativeDeck.reverse();
  s.randomState++;
  expect(answer(s)).toBe(before);
  expect(
    assessRequest(s, { ...view, revision: view.revision + 1 }, choose),
  ).toBeUndefined();
  s.decision!.private = true;
  expect(answer(s)).toBeUndefined();
});
