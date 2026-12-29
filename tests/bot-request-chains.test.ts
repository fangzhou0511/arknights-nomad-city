import { describe, it, expect } from "vitest";
import {
  createGame,
  projectView,
  applyCommand,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction, planBotTurn } from "../packages/rules/src/bot.ts";
import { assessRequest } from "../packages/rules/src/bot-requests.ts";
import { seats } from "./fixtures/table-rules.ts";

function ask(roles: string[], markers = 4) {
  const s = createGame(seats(3), {
    seed: 11,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 6,
    lap: 1,
    first: 0,
    active: 1,
    mainDone: true,
    mainRemaining: 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b, c] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  b.oripathy!.entrepreneur = "pioneer";
  c.oripathy!.entrepreneur = "martin";
  c.wallet.score = 40;
  a.revelation = { count: 0 };
  b.revelation = { count: markers };
  b.hand = roles;
  a.wallet.cash = 0;
  b.wallet.cash = 0;
  return applyCommand(s, "b", { type: "ability", action: "guest:0" });
}
describe("借用授权的后续收益", () => {
  it("两档费用后仍检查不同角色；借用者尚未领先也能识别争区", () => {
    const s = ask(["elysium", "liskarm"]);
    const original = structuredClone(s);
    const seen = new Set<string>();
    const response = assessRequest(s, projectView(s, "a"), (v) => {
      seen.add(v.decision?.kind ?? "main");
      if (v.decision?.kind === "fan-sermon-role")
        return v.actions.find((a) => a.id.includes("elysium:tactic"))!;
      return chooseBotAction(v, {
        persona: "balanced",
        difficulty: "hard",
        insight: true,
      });
    });
    expect(seen).toContain("fan-sermon-role");
    expect(seen).toContain("place");
    expect(response?.id).toBe("no");
    for (const difficulty of ["normal", "hard"] as const)
      expect(
        planBotTurn(
          projectView(s, "a"),
          { difficulty, persona: "balanced" },
          undefined,
          "guest",
          s,
        ).action?.id,
      ).toBe("no");
    expect(s).toEqual(original);
  });
  it("可以接受不产生额外收益的借用", () => {
    const s = ask(["elysium"], 3);
    const choose = () =>
      assessRequest(s, projectView(s, "a"), (v) => v.actions[0])?.id;
    expect(choose()).toBe("yes");
    s.operativeDeck.reverse();
    s.players[2].hand.reverse();
    expect(choose()).toBe("yes");
  });
  it("借用补足建造费用才构成威胁，原本能建或已用主要行动则不重复扣分", () => {
    const s = ask(["texas"], 3);
    s.players[1].wallet = {
      cash: 18,
      rock: 0,
      iron: 0,
      ore: 0,
      prime: 0,
      score: 0,
    };
    s.market = ["energy@t", "administration@t"];
    s.facilityDeck = [];
    s.sites["F-2"].slots[0] = "c";
    s.sites["F-3"].slots[0] = "c";
    const choices: string[] = [];
    const check = () =>
      assessRequest(s, projectView(s, "a"), (v) => {
        if (!v.decision) {
          const next =
            v.actions.find((a) => a.id === "build") ??
            v.actions.find((a) => a.id === "deploy")!;
          choices.push(next.id);
          return next;
        }
        if (v.decision.kind === "build")
          return v.actions.find((a) => a.id.startsWith("administration"))!;
        return v.actions[0];
      })?.id;
    expect(check()).toBe("yes");
    s.mainDone = false;
    s.mainRemaining = 1;
    expect(check()).toBe("no");
    expect(choices).toContain("deploy");
    expect(choices).toContain("build");
    s.players[1].wallet.cash = 30;
    expect(check()).toBe("yes");
  });
});
