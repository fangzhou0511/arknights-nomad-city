import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  buryValue,
  drawPatternPlan,
  facilityAppeal,
  layoutFit,
  patternProgress,
  paulScore,
  placeableMarkers,
  placementRoom,
  reservedLayout,
  specialGains,
  specialYield,
} from "../packages/rules/src/bot-patterns.ts";
import type { GameState } from "../packages/rules/src/types.ts";

/** A three-player base game with exactly the given patterns in play. */
function game(patterns: string[]): GameState {
  const state = createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    { seed: 5 },
  );
  state.patterns = patterns;
  return state;
}

describe("人机按场上城市样式建设", () => {
  it("补上最后一格得样式分，没摆出的样式不算", () => {
    const state = game(["mobilize"]);
    state.players[0].built["0"] = { cardId: "quarry-yellow", used: false };
    state.players[0].built["1"] = { cardId: "excavator", used: false };
    const view = projectView(state, "p0");
    // Red at cell 2 finishes yellow-yellow-red along the top row.
    expect(patternProgress(view, "quarry-red", 2)).toBe(3);
    // A blue facility fits nowhere in the pattern.
    expect(patternProgress(view, "logistics", 2)).toBe(0);
    // military is not in play, so its yellow-red shape earns nothing.
    expect(patternProgress(projectView(game([]), "p0"), "quarry-red", 2)).toBe(
      0,
    );
  });

  it("可以旋转摆放，已使用的设施不再计入", () => {
    const state = game(["military"]);
    state.players[0].built["0"] = { cardId: "logistics", used: false };
    // Red straight below blue: the pattern turned a quarter.
    expect(patternProgress(projectView(state, "p0"), "quarry-red", 3)).toBe(2);
    state.players[0].built["0"].used = true;
    expect(
      patternProgress(projectView(state, "p0"), "quarry-red", 3),
    ).toBeLessThan(2);
  });

  it("宣告过的样式可以用新的设施再宣告", () => {
    const state = game(["military"]);
    state.players[0].built["0"] = { cardId: "logistics", used: false };
    state.players[0].claims = [
      { patternId: "military", cooldown: 0, uses: -1 },
    ];
    expect(patternProgress(projectView(state, "p0"), "quarry-red", 1)).toBe(2);
  });

  it("流形乙只把对手更需要的设施放到牌堆底", () => {
    const state = game(["mobilize"]);
    // p1 needs one red to finish mobilize; p0 has nothing that fits.
    state.players[1].built["0"] = { cardId: "quarry-yellow", used: false };
    state.players[1].built["1"] = { cardId: "excavator", used: false };
    const view = projectView(state, "p0");
    expect(facilityAppeal(view, "quarry-red", "p1")).toBeGreaterThan(
      facilityAppeal(view, "quarry-red", "p0"),
    );
    expect(buryValue(view, "quarry-red@1")).toBeGreaterThan(0);
    // A plain card nobody needs is not worth burying.
    expect(buryValue(view, "extension-blue@1")).toBeLessThan(0);
  });
});

describe("人机的城市样式路线", () => {
  it("按种子抽取路线，本局没有Ⅱ级样式时不抽", () => {
    const view = projectView(game(["military", "efficient"]), "p0");
    expect(drawPatternPlan(view, "s", { late: 0, early: 1 })).toEqual({
      target: "efficient",
      holdFrom: 1,
      fillFrom: 1,
    });
    expect(drawPatternPlan(view, "s", { late: 1, early: 0 })?.fillFrom).toBe(3);
    expect(drawPatternPlan(view, "s", { late: 0, early: 0 })).toBeUndefined();
    expect(
      drawPatternPlan(projectView(game(["military"]), "p0"), "s", {
        late: 0,
        early: 1,
      }),
    ).toBeUndefined();
  });

  it("为目标样式留出六格，避开已用过的设施，宣告后不再保留", () => {
    const state = game(["military", "efficient"]);
    state.players[0].built["0"] = { cardId: "logistics", used: true };
    state.players[0].built["1"] = { cardId: "quarry-red", used: true };
    const layout = reservedLayout(projectView(state, "p0"), "efficient", "s")!;
    expect(layout.size).toBe(6);
    expect(layout.has("0") || layout.has("1")).toBe(false);
    state.players[0].claims = [
      { patternId: "efficient", cooldown: 0, uses: 2 },
    ];
    expect(
      reservedLayout(projectView(state, "p0"), "efficient", "s"),
    ).toBeUndefined();
  });

  it("留出的格子只欢迎颜色相符的设施", () => {
    const layout = reservedLayout(
      projectView(game(["efficient"]), "p0"),
      "efficient",
      "s",
    )!;
    const [cell, color] = [...layout].find(([, c]) => c === "red")!;
    expect(color).toBe("red");
    expect(
      layoutFit(layout, "efficient", "quarry-red", Number(cell)),
    ).toBeGreaterThan(0);
    expect(
      layoutFit(layout, "efficient", "logistics", Number(cell)),
    ).toBeLessThan(0);
    expect(
      layoutFit(layout, "efficient", "core", Number(cell)),
    ).toBeGreaterThan(0);
    const outside = [...Array(12).keys()].find((c) => !layout.has(String(c)))!;
    expect(layoutFit(layout, "efficient", "logistics", outside)).toBe(0);
  });
});

describe("地图摆满时的样式特殊行动", () => {
  it("没有空位或标记时，放影响力的特殊行动不再有价值", () => {
    const state = game(["military", "mobilize"]);
    state.players[0].claims = [
      { patternId: "military", cooldown: 0, uses: -1 },
      { patternId: "military", cooldown: 0, uses: -1 },
    ];
    const open = projectView(state, "p0");
    expect(placementRoom(open)).toBeGreaterThan(0);
    expect(specialYield(open, "military")).toBe(1);
    // Fill every slot on the map with a rival's influence.
    for (const site of Object.values(state.sites))
      site.slots = site.slots.map(() => "p1");
    const full = projectView(state, "p0");
    expect(placementRoom(full)).toBe(0);
    expect(specialYield(full, "military")).toBe(0);
    expect(specialYield(full, "mobilize")).toBe(0);
  });

  it("标记用完时同样不放", () => {
    const state = game(["military"]);
    state.players[0].tokenLimit = 0;
    expect(placementRoom(projectView(state, "p0"))).toBe(0);
  });
});

describe("样式特殊行动按效果估值", () => {
  it("付不起费用的特殊行动不做", () => {
    const state = game(["industrial-core", "efficient"]);
    state.players[0].wallet.cash = 5;
    state.players[0].wallet.ore = 2;
    const view = projectView(state, "p0");
    expect(specialYield(view, "industrial-core")).toBe(0);
    expect(specialYield(view, "efficient")).toBe(0);
    state.players[0].wallet.cash = 6;
    state.players[0].wallet.ore = 3;
    const rich = projectView(state, "p0");
    expect(specialYield(rich, "industrial-core")).toBe(1);
    expect(specialYield(rich, "efficient")).toBe(1);
  });

  it("额外主要行动、免费移动与本轮封住角色", () => {
    const state = game(["industrial-core", "command-center", "efficient"]);
    state.players[0].selected = "texas";
    state.players[0].roleUsedThisTurn = false;
    const view = projectView(state, "p0");
    expect(specialGains(view, "industrial-core")).toMatchObject({
      extra: 2,
      cost: { cash: 6 },
      blocksRole: true,
    });
    expect(specialGains(view, "command-center")).toMatchObject({
      extra: 1,
      blocksRole: false,
    });
    expect(specialGains(view, "efficient").moves).toBe(2);
    state.players[0].roleUsedThisTurn = true;
    expect(
      specialGains(projectView(state, "p0"), "industrial-core").blocksRole,
    ).toBe(false);
  });
});

describe("保罗拿了第 3 回合抉择牌后只能放帮派影响力", () => {
  /** A 3-player Oripathy game where p0 plays 保罗 with the given state. */
  function paulGame(round3: boolean, gangSlots: string[], sides = "B") {
    const state = createGame(
      Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
      { seed: 5, expansion: true, oripathy: true, expert: true },
    );
    state.players[0].oripathy = {
      entrepreneur: "paul",
      dilemmas: [
        { round: 1, side: sides as "A" | "B", used: false, marker: true },
        ...(round3
          ? [{ round: 3, side: "A" as const, used: false, marker: true }]
          : []),
      ],
      markers: 0,
      gangSlots,
      awards: [],
      blueprint: [],
    };
    for (const slot of gangSlots) {
      const [site, i] = slot.split(":");
      state.sites[site].slots[Number(i)] = "p0";
    }
    return state;
  }
  const gangSites = (state: GameState, n: number) =>
    Object.keys(state.sites)
      .slice(0, n)
      .map((id) => `${id}:0`);

  it("可放数量只算手里的帮派标记，普通库存不再计入", () => {
    const before = paulGame(false, []);
    const me = projectView(before, "p0").players[0];
    expect(placeableMarkers(me)).toBe(me.availableMarkers + 4);
    const probe = paulGame(true, []);
    const all = paulGame(true, gangSites(probe, 4));
    expect(placeableMarkers(projectView(all, "p0").players[0])).toBe(0);
    expect(placementRoom(projectView(all, "p0"))).toBe(0);
    expect(specialYield(projectView(all, "p0"), "mobilize")).toBe(0);
    const three = paulGame(true, gangSites(probe, 3));
    expect(placeableMarkers(projectView(three, "p0").players[0])).toBe(1);
  });

  it("替换自己的影响力时优先换帮派标记", () => {
    const probe = paulGame(true, []);
    const [g1, g2, g3, g4] = gangSites(probe, 4);
    const state = paulGame(true, [g1, g2, g3, g4]);
    const view = projectView(state, "p0");
    const act = { command: { type: "choice" } };
    expect(paulScore(view, act, "o:replace-own", g1)).toBe(10);
    expect(paulScore(view, act, "o:replace-own", "X-99:0")).toBe(0);
    const early = projectView(paulGame(false, [g1]), "p0");
    expect(paulScore(early, act, "o:replace-own", "X-99:0")).toBe(0);
  });

  it("第 5 回合移除城市驻军时优先移自己的帮派", () => {
    const probe = paulGame(true, []);
    const [g1] = gangSites(probe, 1);
    const view = projectView(paulGame(true, [g1]), "p0");
    const act = { command: { type: "choice" } };
    expect(paulScore(view, act, "o:local-two-remove", g1)).toBe(10);
    expect(paulScore(view, act, "o:local-two-remove", "X-99:1")).toBe(0);
    // No normal influence left: the round 1 effect puts nothing back.
    view.players[0].availableMarkers = 0;
    expect(paulScore(view, act, "o:local-two-remove", g1)).toBe(0);
  });

  it("只会白付代价的快速行动排在结束回合之后", () => {
    const probe = paulGame(true, []);
    const quick = (action: string) => ({
      command: { type: "ability", action },
    });
    // No gang marker left to place: two resources for nothing.
    const stuck = projectView(paulGame(true, gangSites(probe, 4)), "p0");
    stuck.players[0].oripathy!.gangSlots = ["X-1:0", "X-2:0", "X-3:0", "X-4:0"];
    expect(paulScore(stuck, quick("dilemma:3:quick"), "", "")).toBe(-200);
    const free = projectView(paulGame(true, []), "p0");
    expect(paulScore(free, quick("dilemma:3:quick"), "", "")).toBeUndefined();
  });

  it("其他企业家不受影响", () => {
    const state = game(["military"]);
    const view = projectView(state, "p0");
    expect(placeableMarkers(view.players[0])).toBe(
      view.players[0].availableMarkers,
    );
    expect(
      paulScore(
        view,
        { command: { type: "ability", action: "dilemma:3:quick" } },
        "",
        "",
      ),
    ).toBeUndefined();
  });
});
