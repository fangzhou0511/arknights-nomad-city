import { describe, expect, it } from "vitest";
import { dustOf, dustRings, PRINTED_DUST } from "../apps/web/src/board-fog.ts";
import { groundAt, groundPlan } from "../apps/web/src/board-ground.ts";
import { randomGrounds, setGround } from "../apps/web/src/creator/map-edit.ts";
import { officialMap } from "../apps/web/src/board-layout.ts";
import {
  inspectMap,
  shapeOf,
  unreachable,
} from "../packages/rules/src/board-map.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
} from "../packages/rules/src/engine.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import {
  regionNames,
  seatsOf,
  shortages,
  tableShortages,
} from "../packages/rules/src/scenario.ts";
import type { GameState, MapDef } from "../packages/rules/src/types.ts";
import {
  botGame,
  install,
  move,
  pack,
  random,
  start,
  trouble,
  until,
} from "./fixtures/scenario-pack.ts";
import { acting, breathe, MODES, seats } from "./fixtures/table-rules.ts";

const island = () =>
  structuredClone(SCENARIO_EXAMPLES.island.scenario!.maps![0]);
const wrong = (map: unknown) => {
  const out: string[] = [];
  inspectMap(map, (at, text) => void out.push(`${at}：${text}`));
  return out;
};
/** All of a game but how its board is stored. */
const played = (g: GameState) =>
  JSON.stringify(g, (key, v) =>
    key === "script"
      ? undefined
      : key === "board"
        ? [
            v.nodes.map((n: any) => [n.id, n.region, n.tier, n.slots]),
            v.roads.map((r: any) => [r.id, r.region, r.nodes, r.slots]),
          ]
        : v,
  );

describe("区块的地面", () => {
  it("没选过地面、或者有自己的底图，就和以前一样", () => {
    const plain = setGround(island(), "all", undefined);
    const bare = { ...island(), ...plain, decor: undefined };
    expect(groundPlan(bare)).toBeNull();
    expect(groundPlan({ ...bare, decor: 1 })).not.toBeNull();
    expect(groundPlan({ ...bare, edge: "hex" })).not.toBeNull();
    expect(groundPlan({ ...island(), image: "x" })).toBeNull();
    expect(groundPlan(officialMap(3))).toBeNull();
    expect(groundPlan(officialMap(4))).toBeNull();
  });
  it("每个资源点都在自己区块的地面上，不在海里；同一张图每次一样", () => {
    for (let grain = 0; grain < 40; grain++)
      for (const base of [
        island(),
        SCENARIO_EXAMPLES.plains.scenario!.maps![0],
      ]) {
        const plan = groundPlan({ ...base, grain, around: "sea" })!;
        const [at, again] = [groundAt(plan), groundAt(plan)];
        for (const n of base.nodes) {
          const { x, y, w, h } = shapeOf(n).frame;
          const here = at(x + w / 2, y + h / 2);
          expect(here.shore, n.id).toBeLessThan(0);
          const own = plan.regions.findIndex((r) => r.id === n.id[0]);
          expect(Math.max(...here.shares), n.id).toBe(here.shares[own]);
          expect(again(x + w / 2, y + h / 2)).toEqual(here);
        }
      }
  });
  it("选地面不动别的内容，随便配出来的都没有错误", () => {
    const map = island();
    const roll = random(3);
    for (let i = 0; i < 200; i++) {
      const next = { ...map, ...randomGrounds(map, roll) };
      expect(wrong(next)).toEqual([]);
      expect(next.regions!.E.color).toBe("#b8322e");
    }
    expect(setGround(map, "A", "forest").regions!.A).toEqual({
      name: "北岸",
      ground: "forest",
    });
    expect(setGround(map, "around", undefined)).toEqual({ around: undefined });
    expect(map).toEqual(island());
  });
});

describe("官方地图写成剧本的地图", () => {
  const maps = [officialMap(3), officialMap(4)];
  it("写得没有错误，尘雾用原来描的轮廓", () => {
    expect(maps.map(wrong)).toEqual([[], []]);
    expect(dustOf(maps[0])).toBe(PRINTED_DUST[3]);
    expect(dustOf(maps[1])).toBe(PRINTED_DUST[4]);
  });
  it.each(
    Object.keys(MODES).flatMap((mode) =>
      [2, 3, 4].map((n) => [mode, n] as const),
    ),
  )(
    "%s，%i 人，逐步一致",
    (mode, n) => {
      const ids = install({ maps: structuredClone(maps) });
      const rules = MODES[mode as keyof typeof MODES];
      let [a, b] = [start(n, undefined, rules), start(n, ids, rules)];
      const roll = random(n);
      for (let i = 0; i < 6000 && acting(a); i++) {
        const [id, command] = move(a, roll);
        a = applyCommand(a, id, command);
        b = applyCommand(b, id, command);
        if (i % 7 === 0 || !acting(a)) expect(played(b)).toBe(played(a));
      }
      expect(a.phase).toBe("finished");
      expect(played(b)).toBe(played(a));
    },
    90000,
  );
});

describe("检查地图", () => {
  it("示例没有错误", () => {
    expect(wrong(island())).toEqual([]);
    expect(inspect(pack(SCENARIO_EXAMPLES.island))).toEqual([]);
  });
  const broken: [string, (m: MapDef) => void, string][] = [
    ["没有的形状", (m) => (m.edge = "star"), "edge"],
    ["没有的密度", (m) => (m.decor = 4), "decor"],
    ["没有的元素", (m) => (m.props = [{ kind: "cat", x: 1, y: 1 }]), "props"],
    ["自动摆没有的元素", (m) => (m.grows = ["cat"]), "grows"],
    [
      "转过头的元素",
      (m) => (m.props = [{ kind: "tree", x: 1, y: 1, turn: 360 }]),
      "props",
    ],
    [
      "元素太大",
      (m) => (m.props = [{ kind: "tree", x: 1, y: 1, size: 900 }]),
      "props",
    ],
    [
      "元素太多",
      (m) => (m.props = Array(301).fill({ kind: "tree", x: 1, y: 1 })),
      "props",
    ],
    [
      "画面太大",
      (m) => (m.view = { x: -1000, y: 58, w: 2400, h: 910 }),
      "地图大小写得不对",
    ],
    [
      "走不到的点",
      (m) => {
        m.roads = m.roads.filter((r) => !r.nodes.includes("D-02"));
      },
      "从起步点走不到 D-02",
    ],
    [
      "没有起步点",
      (m) => m.nodes.forEach((n) => (n.tier = "yellow")),
      "没有2 人局能用的起步点",
    ],
    [
      "起步点不够",
      (m) => {
        m.nodes[0].tier = "yellow";
        m.nodes[3].tier = "yellow";
      },
      "2 人局只有 1 个起步点",
    ],
    ["编号重复", (m) => (m.nodes[1].id = "A-01"), "编号 A-01 重复了"],
    [
      "航道和资源点编号重复",
      (m) => (m.roads[0].id = "A-01"),
      "编号 A-01 重复了",
    ],
    ["编号写错", (m) => (m.nodes[1].id = "北-1"), "编号写成 A-01 这样"],
    [
      "航道连到没有的点",
      (m) => (m.roads[0].nodes[1] = "Z-09"),
      "没有「Z-09」这个资源点",
    ],
    ["只连一头", (m) => m.roads[0].nodes.pop(), "航道要连 2 到 6 个"],
    ["叠在一起", (m) => (m.nodes[1].x = 210), "叠在一起了"],
    ["跑到画面外", (m) => (m.nodes[4].x = 990), "在画面外面"],
    ["影响力位太多", (m) => (m.nodes[4].slots = 9), "应为 1 到 4 的整数"],
    ["人数没选", (m) => (m.seats = []), "几个人玩"],
    ["画法对不上", (m) => (m.nodes[0].shape = {} as never), "对不上"],
    ["没有的地面", (m) => (m.regions!.A.ground = "云"), "没有这种地面"],
    ["四周写错", (m) => (m.around = "云"), "没有这种地面"],
    ["边界编号写错", (m) => (m.grain = 1.5), "整数"],
    ["乱写", (m) => (m.nodes = 3 as never), "还没有资源点"],
  ];
  it.each(broken)("%s", (_, change, text) => {
    const map = island();
    change(map);
    expect(wrong(map).join("\n")).toContain(text);
  });
  it("任何乱写的内容都只报错，不会崩", () => {
    for (const junk of [null, 1, "x", [], {}, { nodes: [null], roads: [1] }])
      expect(wrong(junk).length).toBeGreaterThan(0);
  });
  it("走不走得到按航道算，隔着红区也算走得到", () => {
    expect(unreachable(island())).toEqual([]);
  });
  it("同一个人数只能有一张地图，探索事件要够", () => {
    const { island: card } = SCENARIO_EXAMPLES;
    const twice = structuredClone(card);
    twice.scenario!.maps!.push(island());
    expect(inspect(pack(twice)).map((p) => p.text)).toContain(
      "2 人局已经有一张地图了",
    );
    const few = structuredClone(card);
    few.scenario = {
      ...few.scenario!,
      events: {
        only: true,
        cards: (["green", "yellow", "red"] as const).map((tier) => ({
          id: `few-${tier}`,
          name: tier,
          tier,
          resource: "rock",
          amount: 1,
          copies: 3,
          options: [{ label: "获得 1 金券", gain: { cash: 1 } }],
        })),
      },
    };
    // The author hears of it, and a room would turn it down all the same.
    expect(inspect(pack(few)).map((p) => p.text)).toEqual([
      "绿色资源点有 4 个，探索事件只有 3 张，少放几个点或多写几张事件",
      "黄色资源点有 5 个，探索事件只有 3 张，少放几个点或多写几张事件",
    ]);
    const chosen = [moduleId(registerPack(pack(few)), few.id)];
    expect(shortages(undefined, { fanCards: chosen }, 3)).toEqual([
      "绿色探索事件只有 3 张，地图上要 4 张",
      "黄色探索事件只有 3 张，地图上要 5 张",
    ]);
  });
});

describe("用自己的地图开局", () => {
  const ids = install(structuredClone(SCENARIO_EXAMPLES.island.scenario!));
  it("只开放地图支持的人数", () => {
    expect(seatsOf(ids)).toEqual([2, 3]);
    expect(tableShortages(undefined, { fanCards: ids })).toEqual([]);
    expect(tableShortages(undefined, { fanCards: ids }, 4)).toEqual([
      "这个剧本的地图只能 2、3 人玩",
    ]);
    expect(() => start(4, ids)).toThrow("只能 2、3 人玩");
    expect(regionNames([island()])).toEqual(["A", "B", "C", "D", "E", "R"]);
  });
  it("起步点按人数开放，起步奖励照发", () => {
    const targets = (n: number) => {
      const g = until(
        start(n, ids),
        (s) => s.decision?.kind === "initial-node",
      );
      return getLegalActions(g, acting(g)!).map((a) => a.target);
    };
    expect(targets(2)).toEqual(["A-01", "B-01", "C-01"]);
    expect(targets(3)).toEqual(["A-01", "B-01", "C-01", "C-02"]);
    let g = until(start(3, ids), (s) => s.decision?.kind === "initial-node");
    const id = acting(g)!;
    const pick = getLegalActions(g, id).find((a) => a.target === "C-02")!;
    g = applyCommand(g, id, pick.command);
    g = until(g, (s) => s.log.some((e) => /获得 4 金券/.test(e.text)));
    expect(g.players.find((p) => p.id === id)!.city).toBe("C-02");
  });
  it("地图存在这一局里，和卡包里的数据互不影响", () => {
    const g = createGame(seats(3), { seed: 1, fanCards: ids });
    expect(g.board.own).toBe(true);
    g.board.nodes[0].slots = 9;
    expect(
      createGame(seats(3), { seed: 1, fanCards: ids }).board.nodes[0].slots,
    ).toBe(2);
  });
});

describe("尘雾", () => {
  const inside = (rings: number[][][], x: number, y: number) =>
    rings.filter((ring) => {
      let odd = false;
      ring.forEach(([x1, y1], i) => {
        const [x2, y2] = ring[(i + ring.length - 1) % ring.length];
        if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1)
          odd = !odd;
      });
      return odd;
    }).length % 2;
  const corners = (n: MapDef["nodes"][number]) => {
    const { x, y, w, h } = shapeOf(n).frame;
    return [
      [x + w / 2, y + h / 2],
      [x + 3, y + 3],
      [x + w - 3, y + 3],
      [x + 3, y + h - 3],
      [x + w - 3, y + h - 3],
    ];
  };
  it("盖住每个红色点，不盖住别的点", () => {
    const own3 = { ...officialMap(3), fog: undefined };
    const own4 = { ...officialMap(4), fog: undefined };
    for (const map of [island(), own3, own4]) {
      const rings = dustRings(map);
      for (const n of map.nodes)
        for (const [x, y] of corners(n))
          expect([n.id, inside(rings, x, y)]).toEqual([
            n.id,
            n.tier === "red" ? 1 : 0,
          ]);
    }
  });
  it("没有红色点就没有尘雾；告示牌不压着资源点", () => {
    const map = island();
    const dust = dustOf(map)!;
    for (const n of map.nodes) {
      const f = shapeOf(n).frame;
      const clear =
        dust.sign.x + 60 < f.x ||
        dust.sign.x - 60 > f.x + f.w ||
        dust.sign.y + 17 < f.y ||
        dust.sign.y - 17 > f.y + f.h;
      expect([n.id, clear]).toEqual([n.id, true]);
    }
    map.nodes.forEach((n) => n.tier === "red" && (n.tier = "yellow"));
    expect(dustOf({ ...map })).toBeNull();
  });
});

describe("人机", () => {
  it("12 个点的小地图打 20 局不卡死", async () => {
    const { island: card } = SCENARIO_EXAMPLES;
    const ids = install(structuredClone(card.scenario!));
    for (let seed = 1; seed <= 20; seed++) {
      const mode = Object.values(MODES)[seed % 4];
      const g = botGame(2 + (seed % 2), ids, mode, seed);
      expect(g.round).toBe(6);
      expect(g.finalScores).toHaveLength(2 + (seed % 2));
      await breathe();
    }
    expect(trouble).toEqual([]);
  }, 120000);
});
