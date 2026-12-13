import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  buryValue,
  drawPatternPlan,
  facilityAppeal,
  layoutFit,
  patternProgress,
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
    expect(specialYield(full, "mobilize")).toBe(1);
    full.players[0].availableMarkers = 0;
    expect(specialYield(full, "mobilize")).toBe(0.4);
    for (const owner of [null, "p0"]) {
      for (const site of Object.values(state.sites)) site.slots.fill(owner);
      expect(specialYield(projectView(state, "p0"), "mobilize")).toBe(0);
    }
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
