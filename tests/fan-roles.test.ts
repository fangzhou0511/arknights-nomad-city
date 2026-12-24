import { describe, expect, it } from "vitest";
import {
  applyCommand,
  coveredBacks,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { ROLE_BY_ID, ROLES } from "../packages/rules/src/data.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { isFanId } from "../packages/rules/src/fan/index.ts";
import { fanReady } from "../packages/shared/fan-cards.ts";
import { GUIDE_TOPICS } from "../apps/web/src/components/guide-content.ts";
import { ROLE_SKILL_NAMES } from "../apps/web/src/role-skills.ts";
import { VOICED_ROLES } from "../apps/web/src/voice-catalog.ts";
import type { Command, GameState } from "../packages/rules/src/types.ts";

const HEIDI = "fan-heidi";
const HOOLHEYAK = "fan-hoolheyak";
const FIAMMETTA = "fan-fiammetta";
const BATCH_ONE = ["role-221", "role-236"];

function choose(s: GameState, id: string) {
  const o = s.decision?.options.find((v) => v.id === id);
  expect(o, `缺少选择 ${id}，${s.decision?.title}`).toBeDefined();
  return applyCommand(s, s.decision!.playerId, {
    type: "choose",
    optionId: id,
  });
}
const ids = (s: GameState) => s.decision?.options.map((o) => o.id) ?? [];

/** A 3-player table ready for p0 to act, in either expansion or Oripathy mode. */
function table(oripathy = false) {
  let s = createGame(
    ["p0", "p1", "p2"].map((id) => ({ id, name: id })),
    { expansion: true, oripathy, seed: 42, fanCards: BATCH_ONE },
  );
  while (s.phase !== "actions") s = choose(s, s.decision!.options[0].id);
  s.active = s.first = 0;
  s.players[0].roleUsedThisTurn = false;
  s.players[0].wallet = {
    rock: 10,
    ore: 10,
    iron: 10,
    prime: 2,
    cash: 50,
    score: 5,
  };
  return s;
}

function clearBoard(s: GameState) {
  for (const site of Object.values(s.sites)) site.slots.fill(null);
  if (s.oripathy) {
    s.oripathy.security = [];
    for (const p of s.players) p.oripathy!.gangSlots = [];
  }
}

function settleUntil(s: GameState, stopKind?: string) {
  for (let i = 0; i < 60 && s.decision; i++) {
    if (stopKind && s.decision.kind === stopKind) break;
    s = choose(s, s.decision.options[0].id);
  }
  return s;
}

describe("同人角色的牌面与入口", () => {
  it("海蒂与霍尔海雅已登记为罗德岛干员，牌背、技能名、手册与无语音过滤正常", () => {
    for (const [catId, roleId, name, image, skills] of [
      [
        "role-221",
        HEIDI,
        "海蒂",
        "/assets/fan/221.webp",
        ["私人信使", "情报分享"],
      ],
      [
        "role-236",
        HOOLHEYAK,
        "霍尔海雅",
        "/assets/fan/236.webp",
        ["文献顾问", "博览风云"],
      ],
    ] as const) {
      expect(fanReady(catId)).toBe(true);
      expect(ROLE_BY_ID[roleId]).toMatchObject({
        id: roleId,
        name,
        operative: true,
        image,
      });
      expect(ROLES.some((r) => r.id === roleId)).toBe(true);
      expect(ROLE_SKILL_NAMES[roleId]).toEqual([...skills]);
      const guide = GUIDE_TOPICS.find((t) => t.id === `role:${roleId}`);
      expect(guide?.title).toBe(`${name}（同人）`);

      const s = table();
      s.players[0].selected = roleId;
      s.players[0].revealed = false;
      expect(coveredBacks(s.players[0])).toEqual(["rhodes"]);
    }
    expect(VOICED_ROLES.some((r) => isFanId(r.id))).toBe(false);
  });

  it("没选时不进罗德岛牌堆；选了之后混洗并保持总张数不变", () => {
    const seats = ["a", "b", "c"].map((id) => ({ id, name: id }));
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const plain = createGame(seats, { expansion: true, seed });
      const mixed = createGame(seats, {
        expansion: true,
        seed,
        fanCards: BATCH_ONE,
      });
      expect(plain.operativeDeck.some(isFanId)).toBe(false);
      expect(mixed.operativeDeck).toHaveLength(plain.operativeDeck.length);
      for (const id of mixed.operativeDeck.filter(isFanId)) seen.add(id);
    }
    expect(seen).toEqual(new Set([HEIDI, HOOLHEYAK]));
  });
});

describe("菲亚梅塔（role-335）", () => {
  function cleanup(s: GameState) {
    s.decision = {
      playerId: "p0",
      title: "进入收尾",
      kind: "test",
      options: [
        {
          id: "go",
          label: "进入收尾",
          steps: [{ kind: "cleanup", actor: "p0" }],
        },
      ],
    };
    return choose(s, "go");
  }

  it.each([false, true])(
    "策略依次放置、收回一张并提升（感染者=%s）",
    (oripathy) => {
      let s = table(oripathy);
      const p = s.players[0];
      const [chosen, left] = p.hand.splice(0, 2);
      p.discard = [chosen, left];
      p.selected = FIAMMETTA;
      const company = s.activeEnterprises[0];
      p.enterprise[company] = 0;
      s = applyCommand(s, p.id, { type: "role", mode: "strategy" });
      expect(s.decision?.kind).toBe("place");
      s = choose(s, ids(s)[0]);
      expect(ids(s)).toEqual([chosen, left]);
      const saved = JSON.parse(JSON.stringify(s)) as GameState;
      s = choose(s, chosen);
      expect(s).toEqual(choose(saved, chosen));
      expect(s.decision?.kind).toBe("upgrade");
      s = choose(s, company);
      expect(s.players[0].hand).toContain(chosen);
      expect(s.players[0].discard).toEqual([left, FIAMMETTA]);
      expect(s.players[0].enterprise[company]).toBe(1);
    },
  );

  it.each([false, true])(
    "当回合必须移除一个相邻航道标记（感染者=%s）",
    (oripathy) => {
      let s = table(oripathy);
      clearBoard(s);
      const [cityRoad, influenceRoad, unrelatedRoad] = s.board.roads;
      const city = cityRoad.nodes.find(
        (node) =>
          !influenceRoad.nodes.includes(node) &&
          !unrelatedRoad.nodes.includes(node),
      )!;
      const resource = influenceRoad.nodes.find(
        (node) =>
          !cityRoad.nodes.includes(node) && !unrelatedRoad.nodes.includes(node),
      )!;
      s.players[0].city = city;
      s.players[0].selected = FIAMMETTA;
      s.sites[resource].slots[0] = "p0";
      if (!oripathy) s.sites[cityRoad.id].slots[0] = "p0";
      s.sites[influenceRoad.id].slots[0] = "p1";
      s.sites[unrelatedRoad.id].slots[0] = "p2";
      const security = `${cityRoad.id}:0`;
      if (s.oripathy) s.oripathy.security.push(security);

      s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
      expect(s.players[0].persistent.map((effect) => effect.roleId)).toContain(
        FIAMMETTA,
      );
      s = cleanup(s);
      expect(s.decision?.title).toBe("菲亚梅塔 · 计谋 · 移除影响力 · 剩 1 次");
      expect(ids(s).sort()).toEqual(
        [`${cityRoad.id}:0`, `${influenceRoad.id}:0`].sort(),
      );
      s = choose(s, oripathy ? security : `${cityRoad.id}:0`);
      expect(s.decision?.kind).not.toBe("remove");
      if (oripathy) expect(s.oripathy?.security).not.toContain(security);
      else expect(s.sites[cityRoad.id].slots[0]).toBeNull();
      expect(s.sites[influenceRoad.id].slots[0]).toBe("p1");
      expect(s.sites[unrelatedRoad.id].slots[0]).toBe("p2");
    },
  );

  it("收尾顺序选项有来源，空场时不列出也不询问移除", () => {
    let s = table();
    clearBoard(s);
    s.players[0].selected = FIAMMETTA;
    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    s.scheduled.push({
      at: "cleanup",
      step: { kind: "gain", actor: "p0", data: { reward: { cash: 1 } } },
    });
    const road = s.board.roads.find((r) =>
      r.nodes.includes(s.players[0].city!),
    )!;
    const occupied = structuredClone(s);
    occupied.sites[road.id].slots[0] = "p1";
    const asked = cleanup(occupied);
    expect(asked.decision?.kind).toBe("cleanup-order");
    expect(asked.decision!.options.map((choice) => choice.label)).toContain(
      "菲亚梅塔 · 计谋 · 移除相邻航道的影响力",
    );
    const cash = s.players[0].wallet.cash;
    s = cleanup(s);
    expect(["cleanup-order", "remove"]).not.toContain(s.decision?.kind);
    expect(s.players[0].wallet.cash).toBe(cash + 1);
    expect(s.round).toBe(2);
  });
});

describe("海蒂（role-221）", () => {
  it.each([false, true])(
    "策略「私人信使」（感染者=%s）：触发一家企业，收尾必须提升一家企业",
    (oripathy) => {
      let s = table(oripathy);
      const [c0, c1, c2, c3] = s.activeEnterprises;
      s.players[0].enterprise = { [c0]: 2, [c1]: 0, [c2]: 5, [c3]: 1 };
      s.players[0].selected = HEIDI;

      s = applyCommand(s, "p0", { type: "role", mode: "strategy" });
      expect(s.decision?.kind).toBe("trigger");
      expect(s.decision?.title).toBe("海蒂 · 策略 · 选择一个已解锁的企业特效");
      const clone = JSON.parse(JSON.stringify(s)) as GameState;
      const pick = ids(s)[0];
      expect(choose(clone, pick)).toEqual(choose(s, pick));

      s = settleUntil(choose(s, pick));
      expect(s.players[0].discard).toContain(HEIDI);
      expect(s.players[0].removed).not.toContain(HEIDI);
      expect(s.scheduled).toHaveLength(1);

      s.players[0].persistent.push({
        roleId: "mudrock",
        markers: 0,
        stash: [],
      });
      s.decision = {
        playerId: "p0",
        title: "进入收尾",
        kind: "test",
        options: [
          {
            id: "go",
            label: "进入收尾",
            steps: [{ kind: "cleanup", actor: "p0" }],
          },
        ],
      };
      s.queue = [];
      s = choose(s, "go");

      expect(s.decision?.kind).toBe("cleanup-order");
      const heidiOrder = s.decision!.options.find((o) =>
        o.label.includes("海蒂 · 策略：选择一家企业提升合作等级"),
      );
      expect(heidiOrder).toBeDefined();
      s = choose(s, heidiOrder!.id);

      expect(s.decision?.kind).toBe("upgrade");
      expect(s.decision?.title).toBe("海蒂 · 策略 · 选择提升合作等级的企业");
      expect(ids(s).some((id) => ["skip", "no", "done"].includes(id))).toBe(
        false,
      );
      expect(ids(s)).not.toContain(c2);
      expect(ids(s)).toContain(c1);

      const before = s.players[0].enterprise[c1];
      s = choose(s, c1);
      expect(s.players[0].enterprise[c1]).toBe(before + 1);
    },
  );

  it("策略收尾只有海蒂一个效果时，弹窗标题仍带有海蒂来源", () => {
    let s = table();
    for (const c of s.activeEnterprises) s.players[0].enterprise[c] = 0;
    s.players[0].selected = HEIDI;
    s = applyCommand(s, "p0", { type: "role", mode: "strategy" });
    s.players[0].persistent = [];
    s.decision = {
      playerId: "p0",
      title: "进入收尾",
      kind: "test",
      options: [
        {
          id: "go",
          label: "进入收尾",
          steps: [{ kind: "cleanup", actor: "p0" }],
        },
      ],
    };
    s = choose(s, "go");
    expect(s.decision?.kind).toBe("upgrade");
    expect(s.decision?.title).toBe("海蒂 · 策略 · 选择提升合作等级的企业");
  });

  it("策略边界：无已解锁特效、且收尾所有企业均已满级时自动跳过不卡住", () => {
    let s = table();
    for (const c of s.activeEnterprises) s.players[0].enterprise[c] = 0;
    s.players[0].selected = HEIDI;

    s = applyCommand(s, "p0", { type: "role", mode: "strategy" });
    expect(s.decision).toBeNull();
    expect(s.players[0].discard).toContain(HEIDI);
    expect(s.scheduled).toHaveLength(1);

    for (const c of s.activeEnterprises) s.players[0].enterprise[c] = 5;
    s.decision = {
      playerId: "p0",
      title: "进入收尾",
      kind: "test",
      options: [
        {
          id: "go",
          label: "进入收尾",
          steps: [{ kind: "cleanup", actor: "p0" }],
        },
      ],
    };
    s = settleUntil(choose(s, "go"), "select-role");
    expect(s.round).toBe(2);
  });

  it.each([false, true])(
    "计谋「情报分享」①（感染者=%s）：提升三家不同企业，日志不残留剩余次数，用后放回游戏盒",
    (oripathy) => {
      let s = table(oripathy);
      const [c0, c1, c2, c3] = s.activeEnterprises;
      s.players[0].enterprise = { [c0]: 0, [c1]: 1, [c2]: 2, [c3]: 0 };
      s.players[0].selected = HEIDI;

      s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
      expect(s.decision?.kind).toBe("upgrade");
      expect(s.decision?.title).toBe(
        "海蒂 · 计谋 · 选择提升的不同企业 · 剩 3 次",
      );
      expect(ids(s)).toEqual([c0, c1, c2, c3]);

      s = settleUntil(choose(s, c0), "upgrade");
      expect(s.players[0].enterprise[c0]).toBe(1);
      expect(s.decision?.title).toBe(
        "海蒂 · 计谋 · 选择提升的不同企业 · 剩 2 次",
      );
      expect(ids(s)).toEqual([c1, c2, c3]);

      const mid = JSON.parse(JSON.stringify(s)) as GameState;
      expect(choose(mid, c2)).toEqual(choose(s, c2));

      s = settleUntil(choose(s, c2), "upgrade");
      expect(s.players[0].enterprise[c2]).toBe(3);
      expect(ids(s)).toEqual([c1, c3]);

      s = settleUntil(choose(s, c3));
      expect(s.players[0].enterprise).toEqual({
        [c0]: 1,
        [c1]: 1,
        [c2]: 3,
        [c3]: 1,
      });
      expect(
        s.log.some(
          (e) =>
            e.text.startsWith("海蒂 · 计谋 · 选择提升的不同企业 → ") &&
            !e.text.includes("剩"),
        ),
      ).toBe(true);
      expect(s.players[0].selected).toBeNull();
      expect(s.players[0].removed).toContain(HEIDI);
      expect(s.players[0].discard).not.toContain(HEIDI);
    },
  );

  it.each([2, 1, 0])(
    "计谋边界：仅剩 %i 家企业未满 5 级时，能升几家算几家并放回游戏盒",
    (upgradable) => {
      let s = table();
      s.activeEnterprises.forEach((c, idx) => {
        s.players[0].enterprise[c] = idx < upgradable ? 4 : 5;
      });
      s.players[0].selected = HEIDI;

      s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
      let picks = 0;
      while (s.decision) {
        if (s.decision.kind === "upgrade") picks++;
        s = choose(s, ids(s)[0]);
      }
      expect(picks).toBe(upgradable);
      for (const c of s.activeEnterprises)
        expect(s.players[0].enterprise[c]).toBe(5);
      expect(s.players[0].removed).toContain(HEIDI);
      expect(s.players[0].discard).not.toContain(HEIDI);
    },
  );

  it.each(["strategy-tactic", "tactic-strategy"] as const)(
    "策略与计谋连用（%s）：两边效果均结算，最终移出游戏且收尾保留提升",
    (mode) => {
      let s = table();
      const [c0, c1, c2, c3] = s.activeEnterprises;
      s.players[0].enterprise = {
        [c0]: mode === "strategy-tactic" ? 1 : 0,
        [c1]: 0,
        [c2]: 0,
        [c3]: 0,
      };
      s.players[0].selected = HEIDI;

      s = applyCommand(s, "p0", { type: "role", mode });
      let triggered = false;
      while (s.decision) {
        if (s.decision.kind === "trigger") triggered = true;
        s = choose(s, ids(s)[0]);
      }
      expect(triggered).toBe(true);
      expect(s.players[0].removed).toContain(HEIDI);
      expect(s.players[0].discard).not.toContain(HEIDI);
      expect(s.scheduled).toHaveLength(1);
    },
  );
});

describe("霍尔海雅（role-236）", () => {
  it.each([false, true])(
    "策略「文献顾问」（感染者=%s）：付 16 金券或 1 至纯源石，同一企业可触发同特效两次或不同特效各一次",
    (oripathy) => {
      let s = table(oripathy);
      s.activeEnterprises = ["bank", "heide", "mama", "blacksteel"];
      for (const p of s.players)
        p.enterprise = { bank: 3, heide: 1, mama: 1, blacksteel: 0 };
      s.players[0].selected = HOOLHEYAK;

      s = applyCommand(s, "p0", { type: "role", mode: "strategy" });
      expect(s.decision?.title).toBe("霍尔海雅 · 策略 · 选择支付方式");
      expect(ids(s)).toEqual(["cash", "prime", "skip"]);

      const clone = JSON.parse(JSON.stringify(s)) as GameState;
      expect(choose(clone, "cash")).toEqual(choose(s, "cash"));
      s = choose(s, "cash");

      expect(s.decision?.title).toBe("霍尔海雅 · 策略 · 选择触发两次的企业");
      expect(ids(s)).toEqual(["bank", "heide"]);
      s = choose(s, "bank");

      expect(s.decision?.title).toBe(
        "霍尔海雅 · 策略 · 选择一个已解锁的企业特效",
      );
      expect(ids(s)).toEqual(["bank:1", "bank:3"]);
      s = choose(s, "bank:1");
      expect(ids(s)).toEqual(["bank:1", "bank:3"]);
      s = choose(s, "bank:3");

      expect(s.players[0].wallet.cash).toBe(62);
      expect(s.players[0].discard).toContain(HOOLHEYAK);

      let s2 = table(oripathy);
      s2.activeEnterprises = ["bank", "heide", "mama", "blacksteel"];
      for (const p of s2.players)
        p.enterprise = { bank: 1, heide: 0, mama: 0, blacksteel: 0 };
      s2.players[0].wallet.cash = 10;
      s2.players[0].wallet.prime = 1;
      s2.players[0].selected = HOOLHEYAK;

      s2 = applyCommand(s2, "p0", { type: "role", mode: "strategy" });
      expect(ids(s2)).toEqual(["prime", "skip"]);
      s2 = choose(choose(s2, "prime"), "bank");
      s2 = choose(choose(s2, "bank:1"), "bank:1");
      expect(s2.players[0].wallet.prime).toBe(0);
      expect(s2.players[0].wallet.cash).toBe(26);
    },
  );

  it("策略边界：可选择跳过；两种都付不起或无已解锁特效时写日志不卡住", () => {
    let skip = table();
    skip.players[0].selected = HOOLHEYAK;
    skip = choose(
      applyCommand(skip, "p0", { type: "role", mode: "strategy" }),
      "skip",
    );
    expect(skip.decision).toBeNull();
    expect(skip.players[0].wallet).toMatchObject({ cash: 50, prime: 2 });
    expect(skip.players[0].discard).toContain(HOOLHEYAK);

    let broke = table();
    broke.players[0].wallet.cash = 15;
    broke.players[0].wallet.prime = 0;
    broke.players[0].selected = HOOLHEYAK;
    broke = applyCommand(broke, "p0", { type: "role", mode: "strategy" });
    expect(broke.decision).toBeNull();
    expect(broke.log.some((e) => e.text.includes("没有发动文献顾问"))).toBe(
      true,
    );

    let noEffects = table();
    for (const c of noEffects.activeEnterprises)
      noEffects.players[0].enterprise[c] = 0;
    noEffects.players[0].selected = HOOLHEYAK;
    noEffects = choose(
      applyCommand(noEffects, "p0", { type: "role", mode: "strategy" }),
      "cash",
    );
    expect(noEffects.decision).toBeNull();
    expect(noEffects.players[0].wallet.cash).toBe(34);
    expect(
      noEffects.log.some((e) => e.text.includes("没有已解锁的企业特效")),
    ).toBe(true);
  });

  it.each([false, true])(
    "计谋「博览风云」（感染者=%s）：第一遍移除对手并移动另一名对手，第二遍移除自己改为移动自己、提升企业并得 1 至纯源石",
    (oripathy) => {
      let s = table(oripathy);
      clearBoard(s);
      s.activeEnterprises = ["bank", "heide", "rhodes", "blacksteel"];
      for (const p of s.players)
        p.enterprise = { bank: 0, heide: 0, rhodes: 0, blacksteel: 0 };
      s.players[0].city = "A-01";
      s.players[1].city = "B-01";
      s.players[2].city = "C-01";
      s.sites["A-1"].slots[0] = "p1";
      s.sites["B-1"].slots[0] = "p2";
      s.sites["C-1"].slots[0] = "p0";
      s.sites["F-2"].slots[0] = "p0";
      s.players[0].selected = HOOLHEYAK;

      s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
      expect(s.decision?.title).toBe("霍尔海雅 · 计谋 · 移除影响力 · 剩 2 次");
      expect(ids(s)).toContain("skip");

      const clone = JSON.parse(JSON.stringify(s)) as GameState;
      expect(choose(clone, "A-1:0")).toEqual(choose(s, "A-1:0"));
      s = choose(s, "A-1:0");

      expect(s.decision?.kind).toBe("shift-from");
      expect(s.decision?.title).toBe("霍尔海雅 · 计谋 · 移动影响力 · 剩 1 次");
      expect(ids(s)).toEqual(["B-1:0"]);
      s = choose(s, "B-1:0");
      expect(s.decision?.kind).toBe("shift-to");
      s = choose(s, "A-1:0");
      expect(s.sites["B-1"].slots[0]).toBeNull();
      expect(s.sites["A-1"].slots[0]).toBe("p2");

      expect(s.decision?.title).toBe("霍尔海雅 · 计谋 · 移除影响力 · 剩 1 次");
      s = choose(s, "C-1:0");
      expect(s.decision?.kind).toBe("shift-from");
      expect(ids(s)).toEqual(["F-2:0"]);
      s = choose(choose(s, "F-2:0"), "B-1:0");
      expect(s.sites["B-1"].slots[0]).toBe("p0");

      expect(s.decision?.kind).toBe("upgrade");
      expect(s.decision?.title).toBe(
        "霍尔海雅 · 计谋 · 选择提升合作等级的企业",
      );
      s = choose(s, "bank");

      expect(s.decision).toBeNull();
      expect(s.players[0].enterprise.bank).toBe(1);
      expect(s.players[0].wallet.prime).toBe(3);
      expect(s.players[0].discard).toContain(HOOLHEYAK);
      expect(
        s.log.some(
          (e) =>
            e.text.startsWith("霍尔海雅 · 计谋 · 移除影响力 → ") &&
            !e.text.includes("剩"),
        ),
      ).toBe(true);
    },
  );

  it("计谋感染者局：移除岩蹄安保标记按对手分支处理，且移动候选不包含岩蹄安保", () => {
    let s = table(true);
    clearBoard(s);
    s.oripathy!.security = ["A-1:0", "F-2:0"];
    s.sites["B-1"].slots[0] = "p2";
    s.sites["C-1"].slots[0] = "p0";
    s.players[0].selected = HOOLHEYAK;

    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    expect(ids(s)).toContain("A-1:0");
    s = choose(s, "A-1:0");
    expect(s.oripathy!.security).toEqual(["F-2:0"]);

    expect(s.decision?.kind).toBe("shift-from");
    expect(ids(s)).toEqual(["B-1:0"]);
    s = choose(choose(s, "B-1:0"), "A-1:0");

    expect(s.decision?.title).toBe("霍尔海雅 · 计谋 · 移除影响力 · 剩 1 次");
    s = choose(s, "skip");
    expect(s.decision).toBeNull();
    expect(s.players[0].wallet.prime).toBe(2);
  });

  it("计谋边界：每遍可单独跳过；空场写日志跳过；移除唯一己方棋子且企业全满级仍得 1 至纯源石", () => {
    let skipFirst = table();
    clearBoard(skipFirst);
    skipFirst.sites["A-1"].slots[0] = "p1";
    skipFirst.players[0].selected = HOOLHEYAK;
    skipFirst = applyCommand(skipFirst, "p0", { type: "role", mode: "tactic" });
    skipFirst = choose(skipFirst, "skip");
    expect(skipFirst.decision?.title).toBe(
      "霍尔海雅 · 计谋 · 移除影响力 · 剩 1 次",
    );
    skipFirst = choose(skipFirst, "A-1:0");
    expect(skipFirst.decision).toBeNull();

    let empty = table();
    clearBoard(empty);
    empty.players[0].selected = HOOLHEYAK;
    empty = applyCommand(empty, "p0", { type: "role", mode: "tactic" });
    expect(empty.decision).toBeNull();
    expect(
      empty.log.some((e) => e.text.includes("场上没有可移除的影响力")),
    ).toBe(true);

    let solo = table();
    clearBoard(solo);
    for (const c of solo.activeEnterprises) solo.players[0].enterprise[c] = 5;
    solo.sites["A-1"].slots[0] = "p0";
    solo.players[0].wallet.prime = 0;
    solo.players[0].selected = HOOLHEYAK;
    solo = choose(
      applyCommand(solo, "p0", { type: "role", mode: "tactic" }),
      "A-1:0",
    );
    expect(solo.decision).toBeNull();
    expect(solo.players[0].wallet.prime).toBe(1);
  });

  it.each(["strategy-tactic", "tactic-strategy"] as const)(
    "策略与计谋连用（%s）：两种顺序均正确结算并进入弃牌区",
    (mode) => {
      let s = table();
      clearBoard(s);
      s.activeEnterprises = ["bank", "heide", "rhodes", "blacksteel"];
      for (const p of s.players)
        p.enterprise = {
          bank: mode === "strategy-tactic" ? 1 : 0,
          heide: 0,
          rhodes: 0,
          blacksteel: 0,
        };
      s.sites["A-1"].slots[0] = "p0";
      s.players[0].wallet = {
        rock: 0,
        ore: 0,
        iron: 0,
        prime: mode === "strategy-tactic" ? 1 : 0,
        cash: 0,
        score: 0,
      };
      s.players[0].selected = HOOLHEYAK;

      s = applyCommand(s, "p0", { type: "role", mode });
      while (s.decision) {
        const pick = ids(s).includes("prime")
          ? "prime"
          : ids(s).includes("bank")
            ? "bank"
            : ids(s)[0];
        s = choose(s, pick);
      }
      expect(s.players[0].wallet.cash).toBe(16);
      expect(s.players[0].wallet.prime).toBe(
        mode === "strategy-tactic" ? 1 : 0,
      );
      expect(s.players[0].discard).toContain(HOOLHEYAK);
    },
  );
});

describe("同人角色的整局与回放", () => {
  it("人机整局（普通企业局与感染者局）：海蒂与霍尔海雅均在局中被使用并打到终局", () => {
    const used = new Set<string>();
    for (const [oripathy, seed] of [
      [false, 21],
      [true, 22],
    ] as const) {
      let s = createGame(
        ["a", "b", "c"].map((id) => ({ id, name: id })),
        { expansion: true, oripathy, seed, fanCards: BATCH_ONE },
      );
      while (s.decision?.kind !== "trim" && s.phase !== "select")
        s = choose(s, s.decision!.options[0].id);
      s.operativeDeck = s.operativeDeck.filter(
        (id) => id !== HEIDI && id !== HOOLHEYAK,
      );
      s.players[0].hand = [HEIDI, HOOLHEYAK, ...s.players[0].hand.slice(2)];
      s.players[1].hand = [HOOLHEYAK, HEIDI, ...s.players[1].hand.slice(2)];
      while (s.decision?.kind === "trim") {
        const keep =
          s.decision.options.find(
            (o) => o.id !== HEIDI && o.id !== HOOLHEYAK,
          ) ?? s.decision.options[0];
        s = choose(s, keep.id);
      }

      for (let n = 0; s.phase !== "finished"; n++) {
        expect(n).toBeLessThan(6000);
        s = JSON.parse(JSON.stringify(s)) as GameState;
        const id = s.players.find(
          (p) => projectView(s, p.id).actions.length > 0,
        )!.id;
        s = applyCommand(s, id, chooseBotCommand(projectView(s, id))!);
      }
      if (s.log.some((e) => e.text.startsWith("使用 海蒂 · "))) used.add(HEIDI);
      if (s.log.some((e) => e.text.startsWith("使用 霍尔海雅 · ")))
        used.add(HOOLHEYAK);
      expect(s.queue).toEqual([]);
    }
    expect(used).toEqual(new Set([HEIDI, HOOLHEYAK]));
  }, 120000);

  it("随机行动整局与指令重放：库存一致，从头回放最终状态完全相同", () => {
    const seats = ["p0", "p1", "p2"].map((id) => ({ id, name: id }));
    const config = { expansion: true, seed: 307, fanCards: BATCH_ONE };
    const prepare = () => {
      const g = createGame(seats, config);
      g.operativeDeck = g.operativeDeck.filter(
        (r) => r !== HEIDI && r !== HOOLHEYAK,
      );
      g.players[0].hand.push(HEIDI, HOOLHEYAK);
      return g;
    };

    let s = prepare();
    const history: { actor: string; command: Command }[] = [];
    let rng = 307 * 89;
    const random = () => {
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      return (rng >>> 0) / 4294967296;
    };

    for (let turn = 0; s.phase !== "finished"; turn++) {
      expect(turn).toBeLessThan(3500);
      const actor = s.decision?.playerId ?? s.players[s.active].id;
      const view = projectView(s, actor);
      expect(view.actions.length).toBeGreaterThan(0);
      let candidates = view.actions;
      const finish = candidates.find((a) =>
        ["done", "skip", "no", "keep"].includes(a.id),
      );
      if (finish && random() < 0.35) candidates = [finish];
      const command =
        candidates[Math.floor(random() * candidates.length)].command;
      history.push({ actor, command });
      s = applyCommand(s, actor, command);

      for (const p of s.players) {
        for (const [r, n] of Object.entries(p.wallet)) {
          expect(Number.isSafeInteger(n)).toBe(true);
          if (r !== "score") expect(n).toBeGreaterThanOrEqual(0);
        }
        expect(
          projectView(s, p.id).players.find((v) => v.id === p.id)!
            .availableMarkers,
        ).toBeGreaterThanOrEqual(0);
      }
    }

    let replay = prepare();
    for (const step of history)
      replay = applyCommand(replay, step.actor, step.command);
    expect(replay).toEqual(s);
  }, 120000);
});
