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
import { hitText } from "../apps/web/src/components/RoleHits.tsx";
import { lastingStatus } from "../apps/web/src/role-status.ts";
import type { GameState, Step } from "../packages/rules/src/types.ts";

describe("留场状态按实际配件显示", () => {
  const role = { roleId: "o-jessica", markers: 0, stash: [] };
  it.each(["历法角色", "在光明中行", undefined])(
    "未抵押及旧存档 %s",
    (sourceLabel) => {
      expect(lastingStatus({ ...role, sourceLabel })).toBe("尚未抵押设施");
    },
  );
  it.each([
    ["0", "抵押于城市 1"],
    ["11", "抵押于城市 12"],
    ["instruction", "抵押于指令卡上的设施"],
    ["unknown", "抵押位置未知"],
  ])("抵押位置 %s", (cell, expected) => {
    expect(lastingStatus({ ...role, cell })).toBe(expected);
  });
  it("嘉维尔只有放下指示物后才显示收尾技能", () => {
    const stay = { ...role, roleId: "o-gavial", sourceLabel: "历法角色" };
    expect(lastingStatus(stay, false, { owner: "p1", gavial: null })).toBe(
      "尚未放置指示物",
    );
    expect(
      lastingStatus(stay, false, {
        owner: "p1",
        gavial: { owner: "p2" },
      }),
    ).toBe("尚未放置指示物");
    expect(
      lastingStatus(stay, false, {
        owner: "p1",
        gavial: { owner: "p1" },
      }),
    ).toBe("每次收尾可发动一次");
    // Without the table, as before, it reads its normal lasting effect.
    expect(lastingStatus(stay)).toBe("每次收尾可发动一次");
  });
  it("无持续技能的角色不显示收尾技能，保留持续角色的真实状态", () => {
    const stay = { ...role, sourceLabel: "历法角色" };
    expect(lastingStatus({ ...stay, roleId: "mountain" })).toBe(
      "留场时未发动技能",
    );
    expect(lastingStatus({ ...stay, roleId: "dorothy" })).toBe("标记 0 / 4");
    expect(lastingStatus({ ...stay, roleId: "closure" })).toBe("待建设施 0 张");
    expect(lastingStatus({ ...stay, roleId: "o-swire" })).toBe("合作标记 0");
    expect(lastingStatus({ ...stay, roleId: "fan-archetto" })).toContain(
      "建设得 2 金券",
    );
  });
});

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
function fixture(oripathy = false) {
  let s = createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `玩家 ${i}` })),
    { expansion: true, oripathy, seed: 42 },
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
  it("极境策略结束后用授勋发动黑钢，移除不归入极境的战果", () => {
    let s = fixture(true);
    s.players[0].selected = "elysium";
    s.players[0].oripathy!.awards = ["1184"];
    s = settle(applyCommand(s, "p0", { type: "role", mode: "strategy" }));
    s = applyCommand(s, "p0", { type: "ability", action: "award:1184" });
    s = choose(choose(choose(s, "blacksteel:1"), "remove"), "D-1:0");
    expect(s.sites["D-1"].slots[0]).toBeNull();
    expect(s.players[0].played![0].hits).toBeUndefined();
    expect(s.players[0].oripathy!.awards).not.toContain("1184");
  });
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

  describe("角色牌影响到其他玩家时记下是谁、失去和得到什么", () => {
    const use = (s: GameState, role: string, mode: string, ids: string[]) => {
      s.players[0].selected = role;
      s = applyCommand(s, "p0", { type: "role", mode });
      for (const id of ids) s = choose(s, id);
      return s;
    };
    const lines = (s: GameState) =>
      (s.players[0].played!.at(-1)!.hits ?? []).map(
        (hit) =>
          `${hit.side} ${hit.target} ${hitText(s.players[0].played!.at(-1)!.role, hit)}`,
      );

    it("异客策略：对手、资源和实际拿走的数量", () => {
      const start = fixture();
      start.players[1].wallet.ore = 3;
      expect(lines(use(start, "passenger", "strategy", ["p1:ore"]))).toEqual([
        "strategy p1 被取走 3 源石，获得 1 分",
      ]);
      start.players[1].wallet.ore = 0;
      expect(lines(use(start, "passenger", "strategy", ["p1:ore"]))).toEqual([
        "strategy p1 没有该资源可取，获得 1 分",
      ]);
    });
    it("雷蛇计谋：移除对手的影响力要写，放置和移除自己的不写", () => {
      const other = use(fixture(), "liskarm", "tactic", ["yes", "D-1:0"]);
      expect(lines(other)).toEqual(["tactic p1 D-1 的影响力被移除"]);
      expect(
        projectView(other, "p2").players.find((p) => p.id === "p0")!.played![0]
          .hits,
      ).toHaveLength(1);
      expect(
        lines(use(fixture(), "liskarm", "tactic", ["yes", "A-1:0"])),
      ).toEqual([]);
    });
    it("先计谋后策略：各记在自己那一面", () => {
      const s = fixture(true);
      s.players[0].persistent = [{ roleId: "o-amiya", markers: 0, stash: [] }];
      s.players[1].wallet.rock = 2;
      const after = use(s, "silverash", "tactic-strategy", [
        "A-1:0",
        "D-1:0",
        "D-1:1",
        "A-1:0",
        "D-1:0",
        "rock",
        "p1",
      ]);
      expect(lines(after)).toEqual([
        "tactic p1 D-1 的影响力被移除",
        "tactic p2 D-1 的影响力被移除",
        "strategy p1 售出 2 源岩，获得 8 金券",
      ]);
    });
    it("银灰、坎诺特、玛恩纳：强制出售和共同升级", () => {
      const start = fixture();
      start.players[1].wallet.rock = 2;
      start.players[2].wallet.rock = 5;
      expect(
        lines(use(start, "silverash", "strategy", ["rock", "p2"])),
      ).toEqual(["strategy p2 售出 5 源岩，获得 20 金券"]);
      expect(lines(use(start, "cannott", "tactic", ["rock"]))).toEqual([
        "tactic p1 售出 2 源岩，获得 4 金券",
        "tactic p2 售出 5 源岩，获得 10 金券",
      ]);
    });
    it("W 计谋：两名对手各失去一个影响力", () => {
      expect(
        lines(use(fixture(), "w", "tactic", ["yes", "D-1:0", "D-1:1"])),
      ).toEqual([
        "tactic p1 D-1 的影响力被移除",
        "tactic p2 D-1 的影响力被移除",
      ]);
    });
    it("玛恩纳策略：对手的合作等级和升级奖励", () => {
      const s = fixture();
      for (const p of s.players) p.enterprise.heide = 2;
      expect(lines(use(s, "mlynar", "strategy", ["heide"]))).toEqual([
        "strategy p1 获得 1 分，海德兄弟合作等级 +1",
        "strategy p2 获得 1 分，海德兄弟合作等级 +1",
      ]);
    });
    it("感染者：杰西卡借用谁的特效、诗怀雅请了谁、刻俄柏交给谁", () => {
      expect(
        lines(use(fixture(true), "o-jessica", "strategy", ["p1:heide:1"])),
      ).toEqual(["strategy p1 被借用海德兄弟 1 级特效"]);
      expect(
        lines(use(fixture(true), "o-swire", "tactic", ["p2", "done"])),
      ).toEqual(["tactic p2 放置 1 个合作标记"]);
      const s = fixture(true);
      s.cause = { actor: "p0", text: "刻俄柏 · 计谋", side: "tactic" };
      s.players[0].played = [{ role: "o-ceobe", mode: "tactic" }];
      const given = effect(s, [
        { kind: "o:ceobe-give-at", actor: "p0", data: { to: "p1" } },
      ]);
      expect(lines(given)).toEqual(["tactic p1 收下了这张角色牌"]);
    });
    it("角色结算完，之后的行动不再记到牌上", () => {
      let s = use(fixture(), "passenger", "strategy", ["p1:ore"]);
      const before = lines(s);
      expect(s.decision).toBeNull();
      s = applyCommand(s, "p0", { type: "main", action: "deploy" });
      s = settle(s);
      expect(s.cause?.side).toBeUndefined();
      expect(lines(s)).toEqual(before);
    });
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
