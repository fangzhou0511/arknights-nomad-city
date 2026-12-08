import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  ROLE_BY_ID,
  VERIFIED_ENTERPRISES,
} from "../packages/rules/src/data.ts";
import type { GameState, Step } from "../packages/rules/src/types.ts";

function choose(s: GameState, id?: string) {
  const d = s.decision!;
  const o = id ? d.options.find((o) => o.id === id) : d.options[0];
  expect(o, `缺少选择 ${id}，${d.title}`).toBeDefined();
  return applyCommand(s, d.playerId, { type: "choose", optionId: o!.id });
}
function settle(s: GameState) {
  for (let i = 0; s.decision; i++) {
    expect(i).toBeLessThan(300);
    s = choose(
      s,
      s.decision.kind === "sell" || s.decision.kind === "harvest"
        ? "done"
        : undefined,
    );
  }
  return s;
}
function fixture() {
  let s = createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `玩家 ${i}` })),
    { expansion: true, seed: 42 },
  );
  while (s.phase !== "actions") s = choose(s);
  s.activeEnterprises = [...VERIFIED_ENTERPRISES];
  for (const p of s.players) {
    p.wallet = {
      rock: 100,
      ore: 100,
      iron: 100,
      prime: 10,
      cash: 100,
      score: 0,
    };
    p.enterprise = Object.fromEntries(VERIFIED_ENTERPRISES.map((c) => [c, 5]));
  }
  s.sites["A-1"].slots[0] = "p0";
  s.sites["D-1"].slots = ["p1", "p2"];
  return s;
}
function effect(s: GameState, steps: Step[]) {
  s.decision = {
    playerId: "p0",
    kind: "fixture",
    title: "规则场景",
    options: [{ id: "run", label: "执行", steps }],
  };
  return choose(s, "run");
}
const texts = (s: GameState) => s.log.map((e) => e.text);

describe("本回合使用的角色牌与持续角色的去留", () => {
  it("使用的角色牌和策略或计谋记在玩家身上，其他玩家也看得到，新回合清空", () => {
    let s = fixture();
    s.players[0].selected = "closure";
    s.market = ["garage@0", "garage@1", "quarry-red@0"];
    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    s = settle(s);
    expect(s.players[0].played).toEqual([{ role: "closure", mode: "tactic" }]);
    const seen = projectView(s, "p1").players.find((p) => p.id === "p0")!;
    expect(seen.played).toEqual([{ role: "closure", mode: "tactic" }]);
    // The role is in the discard or lasting, but no longer face down.
    expect(seen.coveredBacks).toEqual([]);
    s = effect(s, [{ kind: "next-round", actor: "p0" }]);
    expect(s.players.every((p) => (p.played ?? []).length === 0)).toBe(true);
  });

  it("持续角色结束时记一条日志，说出角色牌去了哪里", () => {
    let s = fixture();
    const name = ROLE_BY_ID.closure.name;
    s.players[0].selected = "closure";
    s.market = ["garage@0", "garage@1", "quarry-red@0"];
    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    s = choose(s, "garage@0");
    s = choose(s, "quarry-red@0");
    expect(texts(s)).toContain(`${name} 的持续效果生效`);
    expect(texts(s).some((t) => t.includes("持续效果结束"))).toBe(false);
    for (const [card, cell] of [
      ["garage@0", "0"],
      ["quarry-red@0", "1"],
    ]) {
      s.mainDone = false;
      s.mainRemaining = 1;
      s = applyCommand(s, "p0", { type: "main", action: "build" });
      s = settle(choose(s, `${card}:${cell}:cash`));
    }
    expect(s.players[0].persistent).toEqual([]);
    const end = s.log.filter((e) => e.text.includes("持续效果结束"));
    expect(end.map((e) => e.text)).toEqual([
      `${name} 的持续效果结束，角色牌进入弃牌`,
    ]);
    expect(end[0].actor).toBe("p0");
    expect(end[0].round).toBe(s.round);
  });

  it("计谋后移出游戏的角色牌记一条日志", () => {
    let s = fixture();
    s.players[0].selected = "kaltsit";
    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    s = choose(s, "mama");
    s = choose(s, "4");
    s = choose(s, "yes");
    s = choose(s, "2");
    s = choose(s, "yes");
    s = choose(s, "3");
    expect(s.players[0].removed).toContain("kaltsit");
    expect(texts(s)).toContain(`${ROLE_BY_ID.kaltsit.name} 移出游戏`);
  });

  it("持续角色留在场上时不记结束", () => {
    let s = fixture();
    s.players[1].persistent = [{ roleId: "dorothy", markers: 3, stash: [] }];
    s.players[0].selected = "texas";
    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    s = settle(s);
    expect(s.players[1].persistent).toHaveLength(1);
    expect(texts(s).some((t) => t.includes("持续效果结束"))).toBe(false);
  });
});
