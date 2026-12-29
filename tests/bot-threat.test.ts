import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { removalThreat } from "../packages/rules/src/bot-threat.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const value = { rock: 1.1, ore: 1.5, iron: 1.7, cash: 0.4, prime: 6, score: 7 };
function table(n = 2) {
  const state = createGame(
    Array.from({ length: n }, (_, i) => ({ id: "p" + i, name: "玩家" + i })),
    { expansion: true, oripathy: true, expert: true, seed: 52 },
  );
  state.round = 6;
  state.phase = "actions";
  state.parallel = null;
  for (const p of state.players) p.city = null;
  for (const site of Object.values(state.sites)) site.slots.fill(null);
  for (const node of ["A-01", "A-02"]) {
    state.sites[node] = { resource: "prime", amount: 1, slots: ["p1", null] };
  }
  state.decision = {
    kind: "remove",
    playerId: "p0",
    title: "移除影响力",
    options: ["A-01", "A-02"].map((target) => ({
      id: target + ":0",
      label: target,
      target,
      steps: [],
    })),
  };
  return state;
}
function bonus(s: GameState, target = "A-01", replace = false) {
  return removalThreat(projectView(s, "p0"), target, 0, replace, value);
}

describe("移除目标的对手威胁和未来收入", () => {
  it.each(["remove", "replace"])(
    "%s 只在普通与困难档优先断高收益点",
    (kind) => {
      const s = table();
      s.decision!.kind = kind;
      s.sites["A-01"].resource = "rock";
      const view = projectView(s, "p0");
      const pick = (difficulty: "normal" | "hard" | "easy" | "beginner") =>
        rankBotActions(view, {
          persona: "balanced",
          insight: true,
          difficulty,
        })[0].action.target;
      expect(pick("hard")).toBe("A-02");
      expect(pick("normal")).toBe("A-02");
      expect(pick("easy")).toBe("A-01");
      expect(pick("beginner")).toBe("A-01");
    },
  );
  it("两个目标收益相等时优先竞争者，资源计分也算入威胁", () => {
    const s = table(3);
    s.sites["A-02"].slots[0] = "p2";
    s.players[2].wallet.prime += 10;
    expect(bonus(s, "A-02")).toBeGreaterThan(bonus(s));
    s.players[1].wallet.score += 20;
    expect(bonus(s)).toBeGreaterThan(bonus(s, "A-02"));
  });
  it("同点还有己方标记、城市或安保合约时仍能采集", () => {
    const s = table();
    expect(bonus(s)).toBeGreaterThan(0);
    s.sites["A-01"].slots[1] = "p1";
    expect(bonus(s)).toBe(0);
    s.sites["A-01"].slots[1] = null;
    s.players[1].city = "A-01";
    expect(bonus(s)).toBe(0);
    s.players[1].city = null;
    s.oripathy!.contracts = ["p1"];
    s.oripathy!.security = ["A-01:1"];
    expect(bonus(s)).toBe(0);
  });
  it("替换占满最后空位，重新部署更难", () => {
    const s = table();
    s.sites["A-01"].slots[1] = "p0";
    expect(bonus(s, "A-01", true)).toBeGreaterThan(bonus(s));
    s.sites["A-01"].slots[0] = "p0";
    expect(bonus(s)).toBe(0);
  });
  it("按剧本剩余采集计算，最后一回合收尾不再计入资源收益", () => {
    const s = table();
    s.rules = { rounds: 6, harvests: 0 };
    expect(bonus(s)).toBe(0);
    s.rules.harvests = 1;
    const once = bonus(s);
    expect(once).toBeGreaterThan(0);
    s.rules.harvests = 2;
    expect(bonus(s)).toBeGreaterThan(once);
    s.phase = "cleanup";
    expect(bonus(s)).toBe(0);
  });
  it("保罗有城市空位可补普通影响力时，移除帮派的收益打折", () => {
    const s = table();
    const p = s.players[1];
    p.city = "A-02";
    p.oripathy!.entrepreneur = "paul";
    p.oripathy!.gangSlots = ["A-01:0"];
    const without = bonus(s);
    p.oripathy!.dilemmas = [
      { round: 1, side: "A", marker: false, used: false },
    ];
    expect(bonus(s)).toBeLessThan(without);
    s.sites["A-02"].slots[1] = "p1";
    expect(bonus(s)).toBe(without);
  });
  it("7B 额外得分只在拆掉区内最后一个帮派时损失，航道也算", () => {
    const s = table();
    s.phase = "cleanup";
    s.round = 8;
    const p = s.players[1].oripathy!;
    p.entrepreneur = "paul";
    p.dilemmas = [{ round: 7, side: "B", marker: false, used: false }];
    p.gangSlots = ["A-01:0"];
    expect(bonus(s)).toBeGreaterThan(0);
    s.sites["A-1"].slots[0] = "p1";
    p.gangSlots.push("A-1:0");
    expect(bonus(s)).toBe(0);
  });
});
