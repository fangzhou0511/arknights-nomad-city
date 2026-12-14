import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  patternMatches,
  projectView,
} from "../packages/rules/src/engine.ts";
import { FACILITIES, FACILITY_BY_ID } from "../packages/rules/src/data.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const SMALL = "fan-small-platform";
const LARGE = "fan-large-platform";
const EXPANSION = "fan-city-expansion";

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
});
