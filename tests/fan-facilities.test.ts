import {
  commandRow,
  snapshotRow,
  rebuild,
} from "../apps/server/src/history.ts";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  FACILITIES,
  FACILITY_BY_ID,
  facilityText,
} from "../packages/rules/src/data.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { isFanId } from "../packages/rules/src/fan/index.ts";
import { FAN_CARDS, fanReady } from "../packages/shared/fan-cards.ts";
import type { GameState, Wallet } from "../packages/rules/src/types.ts";

const MARKET = "fan-black-market";
const CANNON = "fan-city-cannon";
const ANNEX = "fan-command-annex";
const BEACH = "fan-artificial-beach";
const STREET = "fan-trade-street";
const OFFICES = ["blue", "yellow", "red"].map((c) => `fan-office-tower-${c}`);
const chosen = FAN_CARDS.filter((c) => c.category === "facility").map(
  (c) => c.id,
);

function choose(s: GameState, id: string) {
  const o = s.decision?.options.find((v) => v.id === id);
  expect(o, `缺少选择 ${id}，${s.decision?.title}`).toBeDefined();
  return applyCommand(s, s.decision!.playerId, {
    type: "choose",
    optionId: id,
  });
}
const ids = (s: GameState) => s.decision?.options.map((o) => o.id) ?? [];
const wallet = (s: GameState) => s.players[0].wallet;
/** A seat about to act with these facilities on offer. */
function table(offer: string[], purse: Partial<Wallet> = {}) {
  let s = createGame(
    ["p0", "p1", "p2"].map((id) => ({ id, name: id })),
    { expansion: true, seed: 42 },
  );
  while (s.phase !== "actions") s = choose(s, s.decision!.options[0].id);
  s.market = offer.map((id) => `${id}@t`);
  s.players[0].wallet = {
    rock: 20,
    ore: 20,
    iron: 20,
    prime: 3,
    cash: 100,
    score: 10,
    ...purse,
  };
  return s;
}
const offers = (s: GameState) =>
  applyCommand(s, "p0", { type: "main", action: "build" });
const build = (s: GameState, id: string, mode = "cash") =>
  choose(offers(s), `${id}@t:0:${mode}`);

describe("同人设施的牌面", () => {
  it("六种设施都已实装，张数与选卡窗口写的一致", () => {
    expect(chosen.every(fanReady)).toBe(true);
    const copies = Object.fromEntries(
      FACILITIES.filter((f) => isFanId(f.id)).map((f) => [f.id, f.copies]),
    );
    expect(copies).toEqual({
      ...Object.fromEntries(OFFICES.map((id) => [id, 1])),
      [MARKET]: 2,
      [CANNON]: 2,
      [ANNEX]: 1,
      [BEACH]: 1,
      [STREET]: 1,
    });
  });
  it("没选时不进牌堆；选了之后牌堆总数不变", () => {
    const deck = (fanCards: string[], seed: number) => {
      const s = createGame(
        ["a", "b", "c"].map((id) => ({ id, name: id })),
        { expansion: true, seed, fanCards },
      );
      return [...s.market, ...s.facilityDeck];
    };
    const seen = new Set<string>();
    for (let seed = 1; seed < 40; seed++) {
      const plain = deck([], seed);
      const mixed = deck(chosen, seed);
      expect(plain.some(isFanId)).toBe(false);
      expect(mixed).toHaveLength(plain.length);
      for (const id of mixed.filter(isFanId)) seen.add(id);
    }
    expect(seen.size).toBe(10);
  });
  it("人工海滩和商贸大街按蓝色牌面算", () => {
    expect(FACILITY_BY_ID[BEACH].color).toBe("blue");
    expect(FACILITY_BY_ID[STREET]).toMatchObject({
      color: "blue",
      cost: { rock: 1, ore: 2, iron: 1 },
      cashCost: 12,
      points: 1,
    });
  });
  it("两种付款方式都按牌面收费，建成得到牌面分数", () => {
    for (const id of [...OFFICES, MARKET, CANNON, ANNEX, STREET])
      for (const mode of ["cash", "resources"]) {
        const card = FACILITY_BY_ID[id];
        const s = build(table([id]), id, mode);
        expect(s.players[0].built["0"].cardId).toBe(id);
        expect(wallet(s)).toEqual({
          rock: 20 - (mode === "cash" ? 0 : (card.cost.rock ?? 0)),
          ore: 20 - (mode === "cash" ? 0 : (card.cost.ore ?? 0)),
          iron: 20 - (mode === "cash" ? 0 : (card.cost.iron ?? 0)),
          prime: 3,
          cash: mode === "cash" ? 100 - card.cashCost : 100,
          score: 10 + card.points,
        });
      }
  });
  it("附属指挥塔没有入场效果，同一座城市只能建一张", () => {
    const s = build(table([ANNEX]), ANNEX);
    expect(s.decision?.kind).not.toBe("build");
    expect(facilityText(ANNEX)).toContain("唯一");
    const again = table([ANNEX, "trade"]);
    again.players[0].built["1"] = { cardId: ANNEX, used: false };
    expect(ids(offers(again)).some((id) => id.startsWith(ANNEX))).toBe(false);
  });
});

describe("高档写字楼", () => {
  it("选一家企业提升 1 级", () => {
    const s = build(table(OFFICES), OFFICES[1]);
    expect(s.decision!.kind).toBe("upgrade");
    const company = s.activeEnterprises[0];
    const before = s.players[0].enterprise[company];
    const after = choose(s, company);
    expect(after.players[0].enterprise[company]).toBe(before + 1);
  });
});

describe("“非法”黑市", () => {
  it("可以多次购买，任意数量都凑得出，随时停手", () => {
    let s = build(table([MARKET], { cash: 46 }), MARKET);
    expect(wallet(s).cash).toBe(40);
    expect(s.decision!.kind).toBe("fan:buy");
    expect(ids(s)).toEqual([
      "done",
      ...["1", "2", "3", "4", "5", "13"].map((n) => `rock:${n}`),
      ...["1", "2", "3", "4", "5", "13"].map((n) => `ore:${n}`),
      ...["1", "2", "3", "4", "5", "10"].map((n) => `iron:${n}`),
    ]);
    s = choose(choose(choose(s, "rock:5"), "rock:1"), "iron:2");
    expect(wallet(s)).toMatchObject({ rock: 26, ore: 20, iron: 22, cash: 14 });
    s = choose(s, "done");
    expect(s.decision?.kind).not.toBe("fan:buy");
  });
  it("只列买得起的数量，钱不够就自动结束", () => {
    const s = build(table([MARKET], { cash: 9 }), MARKET);
    expect(ids(s)).toEqual(["done", "rock:1", "ore:1"]);
    expect(choose(s, "ore:1").decision?.kind).not.toBe("fan:buy");
    const broke = build(table([MARKET], { cash: 8 }), MARKET);
    expect(broke.decision?.kind).not.toBe("fan:buy");
    expect(broke.log.some((l) => l.text.includes("金券不足，没有在黑市"))).toBe(
      true,
    );
  });
});

describe("商贸大街", () => {
  const emptyCash = () =>
    build(table([STREET], { rock: 0, ore: 0, iron: 1, cash: 12 }), STREET);
  it("先卖再买只写一次，零金券可预览，重放后钱包和日志一致", () => {
    const s = emptyCash();
    expect(wallet(s).cash).toBe(0);
    expect(projectView(s, "p0").decision?.trade?.rock).toMatchObject({
      buy: true,
      price: 3,
    });
    expect(projectView(s, "p1").decision?.trade).toBeUndefined();
    const cmd = { type: "trade", trade: { rock: 1, iron: -1 } } as const;
    const next = applyCommand(s, "p0", cmd);
    expect(wallet(next)).toMatchObject({ cash: 1, rock: 1, iron: 0 });
    expect(next.revision).toBe(s.revision + 1);
    expect(next.decision?.kind).not.toBe("fan:trade");
    const rows = [
      { ...snapshotRow("start", s), seq: 1 },
      { ...commandRow(next, "p0", cmd), seq: 2 },
    ];
    expect(rebuild(rows, next, next.log.length)).toEqual(next);
    expect(() => applyCommand(next, "p0", cmd)).toThrow();
  });
  it("拒绝部分成交、越权、超额和同资源回购；旧存档仍可按原选项交易", () => {
    const s = emptyCash();
    const before = structuredClone(s);
    for (const trade of [
      { iron: -1, rock: 2 },
      { iron: -2 },
      { iron: 0 },
      { iron: -0.5 },
      { score: -1 },
      {},
    ]) {
      expect(() => applyCommand(s, "p0", { type: "trade", trade })).toThrow();
    }
    expect(() =>
      applyCommand(s, "p1", { type: "trade", trade: { iron: -1 } }),
    ).toThrow();
    const broken = structuredClone(s);
    broken.decision!.trade!.rock!.price = 1;
    expect(() =>
      applyCommand(broken, "p0", {
        type: "trade",
        trade: { iron: -1, rock: 2 },
      }),
    ).toThrow();
    expect(wallet(broken)).toEqual(wallet(s));
    expect(s).toEqual(before);
    delete s.decision!.trade;
    const sold = choose(s, "sell:iron:1");
    expect(() =>
      applyCommand(sold, "p0", { type: "trade", trade: { iron: 1 } }),
    ).toThrow();
    expect(wallet(choose(sold, "buy:rock:1"))).toMatchObject({
      cash: 1,
      rock: 1,
    });
  });
  it("黑市购买超过五份，仍按单笔提交且不多买", () => {
    const s = build(table([MARKET], { cash: 100, rock: 0, ore: 0 }), MARKET);
    const next = applyCommand(s, "p0", {
      type: "trade",
      trade: { rock: 8, ore: 2 },
    });
    expect(wallet(next)).toMatchObject({
      cash: wallet(s).cash - 30,
      rock: 8,
      ore: 2,
    });
    expect(next.decision?.kind).not.toBe("fan:buy");
  });
  const settle = (s: GameState) => {
    while (s.decision?.kind === "fan:trade") s = choose(s, "done");
    return s;
  };
  it("按单价买入或卖出，买卖可以穿插，随时停手", () => {
    let s = build(
      table([STREET], { rock: 2, ore: 0, iron: 1, cash: 22 }),
      STREET,
    );
    expect(wallet(s)).toMatchObject({ rock: 2, ore: 0, iron: 1, cash: 10 });
    expect(s.decision!.kind).toBe("fan:trade");
    expect(s.decision!.title).toContain("商贸大街");
    expect(ids(s)).toEqual([
      "done",
      ...["1", "2", "3"].map((n) => `buy:rock:${n}`),
      ...["1", "2"].map((n) => `sell:rock:${n}`),
      ...["1", "2", "3"].map((n) => `buy:ore:${n}`),
      ...["1", "2"].map((n) => `buy:iron:${n}`),
      "sell:iron:1",
    ]);
    s = choose(s, "sell:iron:1");
    expect(wallet(s)).toMatchObject({ iron: 0, cash: 14 });
    s = choose(s, "buy:ore:4");
    expect(wallet(s)).toMatchObject({ ore: 4, cash: 2 });
    s = choose(s, "sell:rock:2");
    expect(wallet(s)).toMatchObject({ rock: 0, cash: 8 });
    // Each resource goes one way per visit: no buying back what was sold.
    expect(ids(s).filter((id) => id !== "done")).toEqual([
      "buy:ore:1",
      "buy:ore:2",
    ]);
    s = choose(s, "done");
    expect(s.decision?.kind).not.toBe("fan:trade");
    expect(wallet(s)).toMatchObject({ rock: 0, ore: 4, iron: 0, cash: 8 });
  });
  it("卖出也列出最多的数量；至纯源石不能买卖", () => {
    const s = build(table([STREET], { rock: 9, cash: 12 }), STREET);
    expect(ids(s)).toContain("sell:rock:9");
    expect(ids(s).some((id) => id.includes("prime"))).toBe(false);
    expect(wallet(settle(s)).prime).toBe(3);
  });
  it("人机买卖后一定会停下", () => {
    let s = build(
      table([STREET], { rock: 4, ore: 4, iron: 4, cash: 42 }),
      STREET,
    );
    for (let n = 0; s.decision?.kind === "fan:trade"; n++) {
      expect(n).toBeLessThan(20);
      s = applyCommand(s, "p0", chooseBotCommand(projectView(s, "p0"))!);
    }
  });
  it("没有金券和基础资源时直接结束", () => {
    const s = build(
      table([STREET], { rock: 1, ore: 2, iron: 1, cash: 0 }),
      STREET,
      "resources",
    );
    expect(s.decision?.kind).not.toBe("fan:trade");
    expect(s.log.some((l) => l.text.includes("没有在商贸大街交易"))).toBe(true);
  });
});

describe("城防炮", () => {
  const influence = (s: GameState) =>
    Object.values(s.sites)
      .flatMap((v) => v.slots)
      .filter(Boolean).length;
  it("移除 2 个影响力；场上不够时移除到没有为止", () => {
    for (const [there, left] of [
      [4, 2],
      [2, 0],
      [1, 0],
      [0, 0],
    ]) {
      const ready = table([CANNON]);
      const sites = Object.values(ready.sites);
      for (const site of sites) site.slots.fill(null);
      const free = sites.flatMap((site) =>
        site.slots.map((_, i) => ({ site, i })),
      );
      for (const { site, i } of free.slice(0, there)) site.slots[i] = "p1";
      expect(influence(ready)).toBe(there);
      let s = build(ready, CANNON);
      while (s.decision?.kind === "remove") {
        expect(s.decision.title).toContain("城防炮");
        s = choose(s, ids(s)[0]);
      }
      expect(influence(s)).toBe(left);
    }
  });
});

describe("人工海滩", () => {
  const label = (wilds: string[], mode: string) => {
    const s = table([BEACH]);
    s.players[0].built = Object.fromEntries(
      wilds.map((cardId, i) => [String(11 - i), { cardId, used: false }]),
    );
    return offers(s).decision!.options.find((o) => o.id.endsWith(`:${mode}`))!
      .label;
  };
  it("每种彩色设施减 2 金券，同种只算一次，非彩色不算", () => {
    const price = (wilds: string[]) =>
      Number(/(\d+) 金券/.exec(label(wilds, "cash"))?.[1]);
    expect(price([])).toBe(24);
    expect(price(["core"])).toBe(22);
    expect(price(["core", "trade", "garage"])).toBe(22);
    expect(price(["core", "camp", "camp"])).toBe(20);
    expect(price(["core", "camp", "energy", ANNEX])).toBe(16);
  });
  it("资源付款里的金券也减，减到 0 后只付至纯源石", () => {
    expect(label(["core"], "resources")).toContain("1 至纯源石、6 金券");
    const full = label(["core", "camp", "energy", ANNEX], "resources");
    expect(full).toContain("1 至纯源石");
    expect(full).not.toContain("金券");
    const more = label(
      ["core", "camp", "energy", ANNEX, "federal"],
      "resources",
    );
    expect(more).not.toContain("金券");
  });
  it("实际扣费与显示一致；钱刚好够时也能建", () => {
    const s = table([BEACH], { cash: 22, prime: 0 });
    const built = build(s, BEACH);
    expect(wallet(built)).toMatchObject({ cash: 0, prime: 0, score: 12 });
  });
});

describe("同人设施的完整对局", () => {
  it("人机会建设并结算，能打到终局", () => {
    const built = new Set<string>();
    for (const [oripathy, seed] of [
      [false, 11],
      [true, 12],
    ] as const) {
      let s = createGame(
        ["a", "b", "c"].map((id) => ({ id, name: id })),
        { expansion: true, oripathy, seed, fanCards: chosen },
      );
      // On top of the deck, so that every card turns up.
      const fan = FACILITIES.filter((f) => isFanId(f.id)).map(
        (f) => `${f.id}@x`,
      );
      s.market = fan.slice(0, s.market.length);
      s.facilityDeck = [
        ...fan.slice(s.market.length),
        ...s.facilityDeck.filter((id) => !isFanId(id)),
      ];
      for (let n = 0; s.phase !== "finished"; n++) {
        expect(n).toBeLessThan(6000);
        s = JSON.parse(JSON.stringify(s)) as GameState;
        const id = s.players.find(
          (p) => projectView(s, p.id).actions.length > 0,
        )!.id;
        s = applyCommand(s, id, chooseBotCommand(projectView(s, id))!);
        for (const p of s.players)
          for (const b of Object.values(p.built))
            if (isFanId(b.cardId)) built.add(b.cardId);
      }
      expect(s.queue).toEqual([]);
    }
    expect(built.size).toBeGreaterThanOrEqual(5);
  }, 120000);
});
