import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import {
  blockSpots,
  coreDistance,
  effectAffinity,
  effectTags,
  planCurves,
  regionGain,
  reviewPlanState,
  startPlan,
  type PlanState,
} from "../packages/rules/src/bot-plans.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

/** A four-player base game played by standard bots up to `round`. */
function playTo(round: number): GameState {
  let game = createGame(
    Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    { seed: 17 },
  );
  while (game.round < round && game.phase !== "finished") {
    const view = game.players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
  return game;
}
const plan = (name: PlanState["plan"], view: PlayerView): PlanState => ({
  plan: name,
  cities: Object.fromEntries(
    view.players.filter((p) => p.id !== view.me).map((p) => [p.id, p.city]),
  ),
  vacated: {},
});

describe("人机战略意图", () => {
  it("均衡型不抽战略意图，其他风格按种子抽取且可复现", () => {
    const view = projectView(playTo(1), "p0");
    expect(startPlan(view, "balanced", 0.1)).toBeUndefined();
    expect(startPlan(view, "aggressive", 0.1)?.plan).toBe("prime");
    expect(startPlan(view, "conservative", 0.99)?.plan).toBe("squatter");
    const a = planBotTurn(
      view,
      { persona: "builder", difficulty: "hard" },
      undefined,
      "r",
    );
    const b = planBotTurn(
      view,
      { persona: "builder", difficulty: "hard" },
      undefined,
      "r",
    );
    expect(a.memory.plan).toEqual(b.memory.plan);
    expect(
      planBotTurn(
        view,
        { persona: "balanced", difficulty: "hard" },
        undefined,
        "r",
      ).memory.plan,
    ).toBeNull();
  });

  it("矿脉冲刺在红区开放后急于把城市开进核心区；坐地捡漏城市不动", () => {
    const view = projectView(playTo(4), "p0");
    const me = view.players.find((p) => p.id === "p0")!;
    const inRed =
      view.board.nodes.find((n) => n.id === me.city)?.tier === "red";
    const prime = planCurves(view, plan("prime", view));
    if (inRed) expect(prime.cityRank ?? 0).toBe(0);
    else expect(prime.cityRank).toBeGreaterThan(20);
    expect(planCurves(view, plan("squatter", view)).cityRank).toBeLessThan(
      -100,
    );
  });

  it("记录对手城市离开的位置，并在两回合后遗忘", () => {
    const view = projectView(playTo(3), "p0");
    const other = view.players.find((p) => p.id !== "p0" && p.city)!;
    const state = plan("squatter", view);
    const moved = JSON.parse(JSON.stringify(view)) as PlayerView;
    moved.players.find((p) => p.id === other.id)!.city = null;
    const seen = reviewPlanState(moved, state).state;
    expect(seen.vacated[other.city!]).toBe(view.round);
    const later = { ...moved, round: view.round + 3 };
    expect(reviewPlanState(later, seen).state.vacated).toEqual({});
  });

  it("红区开放两回合后仍无立足点，矿脉冲刺转外围区控并说明", () => {
    const view = projectView(playTo(6), "p0");
    const stranded = JSON.parse(JSON.stringify(view)) as PlayerView;
    // Put this seat's city far from the core and clear its influence.
    const outer = stranded.board.nodes.find(
      (n) =>
        n.tier === "green" &&
        !stranded.players.some((p) => p.city === n.id) &&
        !stranded.board.roads.some(
          (r) =>
            r.nodes.includes(n.id) &&
            r.nodes.some(
              (m) =>
                stranded.board.nodes.find((x) => x.id === m)?.tier === "red",
            ),
        ),
    )!;
    stranded.players.find((p) => p.id === "p0")!.city = outer.id;
    for (const site of Object.values(stranded.sites))
      site.slots = site.slots.map((o) => (o === "p0" ? null : o));
    const next = reviewPlanState(stranded, plan("prime", stranded));
    expect(next.state.plan).toBe("perimeter");
    expect(next.state.abandoned).toBe(true);
    expect(next.remark).toContain("外围");
  });
});

describe("矿脉冲刺的执行", () => {
  it("到核心区的步数：红区为 0，越往外越大", () => {
    const view = projectView(playTo(1), "p0");
    const dist = coreDistance(view);
    for (const n of view.board.nodes.filter((n) => n.tier === "red"))
      expect(dist.get(n.id)).toBe(0);
    const green = view.board.nodes.filter((n) => n.tier === "green");
    expect(Math.min(...green.map((n) => dist.get(n.id)!))).toBeGreaterThan(0);
  });

  it("停上矿脉后城市不再移动，并优先继续探索核心区", () => {
    const view = projectView(playTo(4), "p0") as PlayerView;
    const red = view.board.nodes.filter((n) => n.tier === "red");
    view.sites[red[0].id] = {
      ...view.sites[red[0].id],
      resource: "prime",
      amount: 1,
    };
    for (const n of red.slice(1))
      view.sites[n.id] = { ...view.sites[n.id], resource: null, amount: 0 };
    for (const p of view.players) if (p.city === red[0].id) p.city = null;
    view.players.find((p) => p.id === "p0")!.city = red[0].id;
    const curves = planCurves(view, plan("prime", view));
    expect(curves.cityRank).toBeLessThan(-100);
    expect(curves.exploreRank).toBeGreaterThan(0);
  });

  it("对手城市离空矿脉还差两步时，识别它必经的卡位点", () => {
    const view = projectView(playTo(4), "p0") as PlayerView;
    const vein = view.board.nodes.find((n) => n.tier === "red")!;
    for (const p of view.players) p.city = null;
    view.sites[vein.id] = {
      ...view.sites[vein.id],
      resource: "prime",
      amount: 1,
    };
    const road = view.board.roads.find((r) => r.nodes.includes(vein.id))!;
    const step = road.nodes.find((n) => n !== vein.id)!;
    const beyond = view.board.roads
      .filter((r) => r.nodes.includes(step))
      .flatMap((r) => r.nodes)
      .find(
        (n) =>
          n !== step &&
          n !== vein.id &&
          !view.board.roads.some(
            (r) => r.nodes.includes(n) && r.nodes.includes(vein.id),
          ),
      )!;
    view.players.find((p) => p.id === "p1")!.city = beyond;
    expect(blockSpots(view).has(step)).toBe(true);
  });
});

describe("战略意图对设施与样式效果的偏好", () => {
  it("从牌面文字识别移动城市、放置与一次放多个影响力", () => {
    expect(
      effectTags("入场：免费移动城市，并在经过的航道放置一个自己的影响力。"),
    ).toMatchObject({ move: true, place: true });
    expect(
      effectTags("按自己在该样式上的标记数量放置影响力，最多 3 个。").multi,
    ).toBe(true);
    expect(effectTags("获得 2 分。")).toEqual({
      move: false,
      harvest: false,
      place: false,
      multi: false,
      explore: false,
      prime: false,
    });
  });

  it("矿脉冲刺停上矿脉前看重移动城市，坐地捡漏排斥移动城市", () => {
    const view = projectView(playTo(2), "p0");
    const move = "入场：免费移动城市，并在经过的航道放置一个自己的影响力。";
    expect(effectAffinity(view, plan("prime", view), move)).toBeGreaterThan(0);
    expect(
      effectAffinity(view, plan("squatter", view), "免费移动城市。"),
    ).toBeLessThan(0);
    expect(
      effectAffinity(view, plan("squatter", view), "放置影响力，最多 3 个。"),
    ).toBeGreaterThan(0);
  });
});

describe("外围区控的区域收益", () => {
  it("多放一个能拿下区域时收益为区域分；守住一子领先算四成；大幅领先或追不上为零", () => {
    const view = projectView(playTo(1), "p0") as PlayerView;
    for (const site of Object.values(view.sites))
      site.slots = site.slots.map(() => null);
    for (const p of view.players) p.city = null;
    const slotsIn = (region: string) =>
      [...view.board.nodes, ...view.board.roads]
        .filter((s) => s.region === region)
        .flatMap((s) =>
          view.sites[s.id].slots.map((_, i) => [s.id, i] as const),
        );
    const put = (region: string, owner: string, count: number) => {
      const free = slotsIn(region).filter(
        ([id, i]) => !view.sites[id].slots[i],
      );
      for (const [id, i] of free.slice(0, count))
        view.sites[id].slots[i] = owner;
    };
    expect(regionGain(view, "A", 1)).toBe(3);
    put("A", "p1", 1);
    expect(regionGain(view, "A", 1)).toBe(0);
    expect(regionGain(view, "A", 2)).toBe(3);
    put("A", "p0", 2);
    expect(regionGain(view, "A", 1)).toBeCloseTo(1.2);
    put("A", "p0", 1);
    expect(regionGain(view, "A", 1)).toBe(0);
    expect(regionGain(view, "F", 1)).toBe(4);
  });
});

describe("影响力标记有限时的战略判断", () => {
  it("按消耗速度推算终局前会用光标记时，外围区控收缩并说明", () => {
    const view = projectView(playTo(5), "p0") as PlayerView;
    const me = view.players.find((p) => p.id === "p0")!;
    me.availableMarkers = 4;
    const next = reviewPlanState(view, plan("perimeter", view));
    expect(next.state.tight).toBe(true);
    expect(next.remark).toContain("吃紧");
    me.availableMarkers = me.tokenLimit;
    expect(
      reviewPlanState(view, plan("perimeter", view)).state.tight,
    ).toBeFalsy();
  });

  it("会占用标记的企业家降低外围区控的抽取概率", () => {
    const view = projectView(playTo(1), "p0") as PlayerView;
    const share = (entrepreneur: string | null) => {
      const v = JSON.parse(JSON.stringify(view)) as PlayerView;
      v.players.find((p) => p.id === "p0")!.oripathy = {
        entrepreneur,
        dilemmas: [],
        markers: 0,
        gangSlots: [],
        awards: [],
        blueprint: [],
      };
      let perimeter = 0;
      for (let i = 0; i < 200; i++)
        if (startPlan(v, "conservative", (i + 0.5) / 200)?.plan === "perimeter")
          perimeter++;
      return perimeter / 200;
    };
    expect(share("agnes")).toBeLessThan(share("martin"));
  });

  it("企业家选定之前不抽取战略意图", () => {
    const game = createGame(
      [
        { id: "p0", name: "人机" },
        { id: "p1", name: "对手" },
        { id: "p2", name: "对手" },
      ],
      { expansion: true, oripathy: true, expert: true, seed: 5 },
    );
    const view = projectView(game, "p0");
    expect(
      view.players.find((p) => p.id === "p0")!.oripathy?.entrepreneur,
    ).toBeFalsy();
    const plan = planBotTurn(
      view,
      { persona: "conservative", difficulty: "hard" },
      undefined,
      "r",
    );
    expect(plan.memory.plan).toBeUndefined();
  });
});
