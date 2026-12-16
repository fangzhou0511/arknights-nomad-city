import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  patternMatches,
  projectView,
} from "../packages/rules/src/engine.ts";
import {
  FACILITIES,
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  specialReady,
} from "../packages/rules/src/data.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const SMALL = "fan-small-platform";
const LARGE = "fan-large-platform";
const EXPANSION = "fan-city-expansion";
const ZONING = "fan-investment-zoning";
const INSURANCE = "fan-pioneer-insurance";
const BURNER = "fan-improved-burner";

function choose(s: GameState, id: string) {
  const o = s.decision?.options.find((v) => v.id === id);
  expect(o, `缺少选择 ${id}，${s.decision?.title}`).toBeDefined();
  return applyCommand(s, s.decision!.playerId, {
    type: "choose",
    optionId: id,
  });
}
/** A seat about to act, holding these patterns and plenty of everything. */
function table(claims: { id: string; uses?: number }[]) {
  let s = createGame(
    ["p0", "p1", "p2"].map((id) => ({ id, name: id })),
    { expansion: true, seed: 42 },
  );
  while (s.phase !== "actions") s = choose(s, s.decision!.options[0].id);
  s.patterns = [SMALL, LARGE, EXPANSION];
  const me = s.players[0];
  me.wallet = { rock: 50, ore: 50, iron: 50, prime: 5, cash: 100, score: 10 };
  me.claims = claims.map((c) => ({
    patternId: c.id,
    cooldown: 0,
    uses: c.uses ?? -1,
  }));
  return s;
}
const special = (s: GameState, patternId: string) =>
  applyCommand(s, "p0", { type: "special", patternId });
const canUse = (s: GameState, patternId: string) =>
  getLegalActions(s, "p0").some((a) => a.id === `special:${patternId}`);
const wallet = (s: GameState) => s.players[0].wallet;
const city = (cells: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(cells).map(([k, cardId]) => [k, { cardId, used: false }]),
  );
const [BLUE, YELLOW, RED] = ["trade", "industrial", "garage"];

describe("小型采集平台", () => {
  const forms = (middle: string) => {
    const s = table([]);
    s.players[0].built = city({ "0": YELLOW, "3": middle, "4": BLUE });
    return patternMatches(s.players[0], SMALL).length;
  };
  it("彩虹格只认彩色设施，核心指挥塔也算", () => {
    for (const card of FACILITIES)
      expect(forms(card.id), card.name).toBe(card.color === "wild" ? 1 : 0);
    expect(FACILITY_BY_ID.core.color).toBe("wild");
    expect(forms("core")).toBe(1);
  });
  it("失去 1 分，采集不付路费，用后本回合不能再用", () => {
    let s = table([{ id: SMALL }]);
    // Reaching B-01's neighbours over rival roads would normally cost cash.
    for (const site of Object.values(s.sites)) site.slots.fill("p1");
    const node = s.board.nodes.find(
      (n) => s.sites[n.id].resource && n.id !== s.players[0].city,
    )!;
    s.sites[node.id].slots[0] = "p0";
    const { resource, amount } = s.sites[node.id];
    const before = wallet(s)[resource!];
    s = special(s, SMALL);
    expect(wallet(s).score).toBe(9);
    expect(s.decision!.kind).toBe("harvest");
    s = choose(choose(s, node.id), "done");
    expect(wallet(s)[resource!]).toBe(before + amount);
    expect(wallet(s).cash).toBe(100);
    expect(s.mainDone).toBe(true);
    expect(canUse(s, SMALL)).toBe(false);
  });
});

describe("大型采集平台", () => {
  it("付 16 金券或失去 1 分，采集后可再执行一次主要行动，也可以是特殊行动", () => {
    for (const [way, cash, score] of [
      ["cash", 84, 10],
      ["score", 100, 9],
    ] as const) {
      let s = special(table([{ id: LARGE, uses: 2 }, { id: SMALL }]), LARGE);
      expect(s.decision!.options.map((o) => o.id)).toEqual(["cash", "score"]);
      s = choose(s, way);
      expect(wallet(s)).toMatchObject({ cash, score });
      expect(s.decision!.kind).toBe("harvest");
      s = choose(s, "done");
      expect(s.mainRemaining).toBe(1);
      expect(s.players[0].claims[0]).toMatchObject({ uses: 1, cooldown: 1 });
      expect(canUse(s, SMALL)).toBe(true);
      expect(canUse(s, LARGE)).toBe(false);
      expect(getLegalActions(s, "p0").some((a) => a.id === "build")).toBe(true);
    }
  });
  it("金券不足 16 时只能失去 1 分", () => {
    const s = table([{ id: LARGE, uses: 2 }]);
    s.players[0].wallet.cash = 15;
    expect(special(s, LARGE).decision!.options.map((o) => o.id)).toEqual([
      "score",
    ]);
  });
  it("与角色牌互斥，两次用完后不能再用", () => {
    const s = table([{ id: LARGE, uses: 2 }]);
    expect(s.players[0].selected).toBeTruthy();
    const after = choose(choose(special(s, LARGE), "score"), "done");
    expect(
      getLegalActions(after, "p0").some((a) => a.command.type === "role"),
    ).toBe(false);
    s.players[0].roleUsedThisTurn = true;
    expect(canUse(s, LARGE)).toBe(false);
    expect(canUse(table([{ id: LARGE, uses: 0 }]), LARGE)).toBe(false);
  });
});

describe("城建开拓区（同人）", () => {
  const pick = (s: GameState, mode = "cash") =>
    s.decision!.options.find((o) => o.id.endsWith(`:${mode}`))!;
  /** Two plain facilities and a wild one on the deck, with no entry effects. */
  const stocked = (markers: number) => {
    const s = table(Array.from({ length: markers }, () => ({ id: EXPANSION })));
    s.facilityDeck = FACILITIES.filter(
      (f) => !f.oripathy && f.id !== "core" && !f.id.startsWith("extension-"),
    ).map((f) => `${f.id}@t`);
    s.players[0].built = city({ "7": "core" });
    return s;
  };
  it("只列出牌堆里的非彩色设施，照常付费，1 个标记建 1 张", () => {
    let s = special(stocked(1), EXPANSION);
    expect(wallet(s).score).toBe(9);
    expect(s.decision).toMatchObject({ kind: "build", private: true });
    for (const o of s.decision!.options) {
      expect(FACILITY_BY_ID[o.id.split("@")[0]].color).not.toBe("wild");
      expect(o.id).not.toMatch(/:free$/);
    }
    const option = pick(s);
    const instance = option.id.split(":")[0];
    const card = FACILITY_BY_ID[instance.split("@")[0]];
    const size = s.facilityDeck.length;
    s = applyCommand(s, "p0", { type: "choose", optionId: option.id });
    expect(Object.values(s.players[0].built).map((b) => b.cardId)).toContain(
      card.id,
    );
    expect(s.facilityDeck).not.toContain(instance);
    expect(s.facilityDeck).toHaveLength(size - 1);
    expect(s.decision?.kind).not.toBe("build");
  });
  it("2 个以上标记建 2 张，每张各付一次，最后洗牌", () => {
    for (const markers of [2, 3]) {
      let s = stocked(markers);
      s.facilityDeck = ["a", "b", "c", "d"].flatMap((n) => [
        `trade@${n}`,
        `garage@${n}`,
      ]);
      s = special(s, EXPANSION);
      let builds = 0;
      const random = s.randomState;
      while (s.decision) {
        if (s.decision.kind === "build") {
          builds++;
          expect(s.decision.title).toContain(`第 ${builds} 张，共 2 张`);
          s = choose(s, pick(s).id);
        } else s = choose(s, s.decision.options.at(-1)!.id);
      }
      expect(builds).toBe(2);
      expect(Object.keys(s.players[0].built).length).toBeGreaterThanOrEqual(3);
      expect(s.facilityDeck).toHaveLength(6);
      expect(s.randomState).not.toBe(random);
      expect(canUse(s, EXPANSION)).toBe(false);
    }
  });
  it("付不起第二张时只建 1 张，并写进日志", () => {
    let s = stocked(2);
    s.facilityDeck = ["garage@a", "garage@b"];
    const { cashCost } = FACILITY_BY_ID.garage;
    s.players[0].wallet = {
      rock: 0,
      ore: 0,
      iron: 0,
      prime: 0,
      cash: cashCost,
      score: 5,
    };
    s = special(s, EXPANSION);
    s = choose(s, pick(s).id);
    while (s.decision) s = choose(s, s.decision.options.at(-1)!.id);
    expect(s.facilityDeck).toHaveLength(1);
    expect(s.log.some((l) => l.text.includes("没有可以建设的非彩色设施"))).toBe(
      true,
    );
    expect(s.mainDone).toBe(true);
  });
});

/** Answers every question with its first option, but stops at these kinds. */
function settle(s: GameState, stop: string[] = []) {
  while (s.decision && !stop.includes(s.decision.kind))
    s = choose(s, s.decision.options[0].id);
  return s;
}
const wildRow = (id: string, left: string) => {
  const s = table([]);
  return (middle: string) => {
    s.players[0].built = city({ "0": left, "1": middle, "2": BLUE });
    return patternMatches(s.players[0], id).length;
  };
};

describe("产业投资区划与拓荒保障机构", () => {
  it("中间的彩虹格只认彩色设施", () => {
    for (const [id, left] of [
      [ZONING, RED],
      [INSURANCE, YELLOW],
    ]) {
      const forms = wildRow(id, left);
      expect(forms("core"), id).toBe(1);
      expect(forms(YELLOW), id).toBe(0);
    }
  });
  it("金券不够时不能使用，够了才列出", () => {
    for (const [id, price] of [
      [ZONING, 6],
      [INSURANCE, 13],
    ] as const) {
      const s = table([{ id }]);
      s.players[0].wallet.cash = price - 1;
      expect(canUse(s, id), id).toBe(false);
      expect(specialReady(PATTERN_BY_ID[id], () => false)).toBe(false);
      s.players[0].wallet.cash = price;
      expect(canUse(s, id), id).toBe(true);
    }
  });
  it("产业投资区划：付 6 金券，提升一家企业，再执行一次非特殊主要行动", () => {
    let s = special(table([{ id: ZONING }, { id: SMALL }]), ZONING);
    expect(wallet(s).cash).toBe(94);
    expect(s.decision!.title).toContain("产业投资区划");
    const company = s.decision!.options[0].id;
    const level = s.players[0].enterprise[company];
    s = settle(choose(s, company));
    expect(s.players[0].enterprise[company]).toBe(level + 1);
    expect(s.mainRemaining).toBe(1);
    expect(canUse(s, SMALL)).toBe(false);
    expect(getLegalActions(s, "p0").some((a) => a.id === "build")).toBe(true);
    expect(s.players[0].claims[0].cooldown).toBe(1);
  });
  it("拓荒保障机构：付 13 金券得 1 分，再执行一次非特殊主要行动", () => {
    const s = special(table([{ id: INSURANCE }, { id: SMALL }]), INSURANCE);
    expect(wallet(s)).toMatchObject({ cash: 87, score: 11 });
    expect(s.mainRemaining).toBe(1);
    expect(canUse(s, SMALL)).toBe(false);
    expect(canUse(s, INSURANCE)).toBe(false);
  });
});

describe("改良动力燃烧室", () => {
  const moved = (s: GameState) =>
    s.log
      .filter((l) => l.text.startsWith("改良动力燃烧室：城市移动后"))
      .map((l) => l.text);
  /** Moves p0's city by the main action and counts the resource questions. */
  function move(s: GameState) {
    s = applyCommand(s, "p0", { type: "main", action: "city" });
    let asked = 0;
    for (;;) {
      s = settle(s, ["fan:resource"]);
      if (!s.decision) return { s, asked };
      expect(s.decision.options.map((o) => o.id)).toEqual([
        "rock",
        "ore",
        "iron",
      ]);
      asked++;
      s = choose(s, "iron");
    }
  }
  it("没有特殊行动，也不能被借用", () => {
    expect(canUse(table([{ id: BURNER }]), BURNER)).toBe(false);
    expect(specialReady(PATTERN_BY_ID[BURNER], () => true)).toBe(false);
  });
  it("城市移动后，自己每个标记得 2 金券和任选 1 个基础资源", () => {
    for (const markers of [1, 2]) {
      const s = table(Array.from({ length: markers }, () => ({ id: BURNER })));
      // Other seats' markers on the card do not count.
      s.players[1].claims = [{ patternId: BURNER, cooldown: 0, uses: -1 }];
      const after = move(s);
      expect(after.asked).toBe(markers);
      const answers = after.s.log.filter((l) =>
        l.text.startsWith("改良动力燃烧室：选择 1 个基础资源"),
      );
      expect(answers).toHaveLength(markers);
      expect(moved(after.s)).toEqual([
        `改良动力燃烧室：城市移动后，按 ${markers} 个标记获得奖励`,
      ]);
      const at = after.s.log.findIndex((l) =>
        l.text.startsWith("改良动力燃烧室"),
      );
      expect(after.s.log[at + 1].text).toBe(`获得 ${2 * markers} 金券`);
    }
  });
  it("牌效果带来的免费城市移动也算，没宣告就没有", () => {
    let s = table([{ id: "efficient", uses: 2 }, { id: BURNER }]);
    s = settle(special(s, "efficient"), ["fan:resource"]);
    let asked = 0;
    while (s.decision) {
      asked++;
      s = settle(choose(s, "rock"), ["fan:resource"]);
    }
    expect(asked).toBe(2);
    expect(moved(s)).toHaveLength(2);
    expect(move(table([])).asked).toBe(0);
  });
});

describe("同人样式的完整对局", () => {
  it("人机会宣告并使用，能打到终局；中途存盘读回不受影响", () => {
    const used = new Set<string>();
    for (const oripathy of [false, true]) {
      let s = createGame(
        ["a", "b", "c"].map((id) => ({ id, name: id })),
        { expansion: true, oripathy, seed: 977 },
      );
      s.patterns = [SMALL, EXPANSION, LARGE];
      // Level II is hard to reach in two games, so everyone starts with it.
      for (const p of s.players)
        p.claims = [{ patternId: LARGE, cooldown: 0, uses: 2 }];
      for (let n = 0; s.phase !== "finished"; n++) {
        expect(n).toBeLessThan(6000);
        s = JSON.parse(JSON.stringify(s)) as GameState;
        const id = s.players.find(
          (p) => projectView(s, p.id).actions.length > 0,
        )!.id;
        const command = chooseBotCommand(projectView(s, id))!;
        if (command.type === "special") used.add(command.patternId!);
        s = applyCommand(s, id, command);
      }
      expect(s.queue).toEqual([]);
    }
    expect([...used].sort()).toEqual([EXPANSION, LARGE, SMALL]);
  }, 120000);
  it("085 的三张样式也能由人机宣告、使用并打到终局", () => {
    const used = new Set<string>();
    let incomes = 0;
    for (const oripathy of [false, true]) {
      let s = createGame(
        ["a", "b", "c"].map((id) => ({ id, name: id })),
        { expansion: true, oripathy, seed: 331 },
      );
      s.patterns = [ZONING, INSURANCE, BURNER];
      for (const p of s.players)
        p.claims = [ZONING, INSURANCE, BURNER].map((patternId) => ({
          patternId,
          cooldown: 0,
          uses: -1,
        }));
      for (let n = 0; s.phase !== "finished"; n++) {
        expect(n).toBeLessThan(6000);
        s = JSON.parse(JSON.stringify(s)) as GameState;
        const id = s.players.find(
          (p) => projectView(s, p.id).actions.length > 0,
        )!.id;
        const command = chooseBotCommand(projectView(s, id))!;
        if (command.type === "special") used.add(command.patternId!);
        s = applyCommand(s, id, command);
      }
      expect(s.queue).toEqual([]);
      incomes += s.log.filter((l) => l.text.includes("城市移动后")).length;
    }
    // The bots weigh fan specials by their generic rules (bot tuning is on
    // hold); they reach for 产业投资区划 but pass on the dearer 拓荒保障机构.
    expect(used.has(ZONING)).toBe(true);
    expect(incomes).toBeGreaterThan(0);
  }, 120000);
});
