import { describe, expect, it } from "vitest";
import { officialMap } from "../apps/web/src/board-layout.ts";
import { grownProps, halvings, propSize } from "../apps/web/src/board-props.ts";
import { groundPlan } from "../apps/web/src/board-ground.ts";
import {
  addNode,
  addProp,
  addRoad,
  bendAt,
  bendsOf,
  changeSite,
  emptyMap,
  fitsView,
  isFixed,
  keepGrown,
  moreEvents,
  moveSite,
  nextId,
  plainMap,
  reframe,
  removeSite,
  renameSite,
  rescaled,
  setBends,
  setProp,
  siteOf,
  SIZES,
  starterMap,
  stretch,
  tierCounts,
  toggleEnd,
  viewFor,
  widerMap,
} from "../apps/web/src/creator/map-edit.ts";
import {
  EDGES,
  inspectMap,
  shapeOf,
  TRACK,
  viewOf,
  wayOf,
} from "../packages/rules/src/board-map.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import type { MapDef, MapRoad } from "../packages/rules/src/types.ts";
import { botGame, install, random } from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";

const island = () =>
  structuredClone(SCENARIO_EXAMPLES.island.scenario!.maps![0]);
const wrong = (map: MapDef) => {
  const out: string[] = [];
  inspectMap(map, (at, text) => void out.push(`${at}：${text}`));
  return out;
};

describe("地图编辑器的每一步", () => {
  it("几张起手的地图都没有错误，小图人机能打完", () => {
    expect(wrong(starterMap())).toEqual([]);
    for (const n of [3, 4] as const)
      expect(wrong(plainMap(officialMap(n)))).toEqual([]);
    for (let seed = 1; seed <= 3; seed++)
      expect(
        botGame(2, install({ maps: [starterMap()] }), MODES.企业, seed).phase,
      ).toBe("finished");
  }, 60000);
  it("移动后留在画面里，连着它的航道不再照原来的印刷画", () => {
    // Without the picture, as nothing on a printed board moves.
    const map = { ...officialMap(4), image: undefined };
    const printed = map.roads.find((r) => r.paths && r.nodes.length > 1)!;
    const [node] = printed.nodes;
    const moved = moveSite(map, node, { x: -500, y: 5000 });
    const view = viewOf(map);
    const { frame } = shapeOf(siteOf(moved, node)!);
    expect(frame.x).toBeGreaterThanOrEqual(view.x);
    expect(frame.y + frame.h).toBeLessThanOrEqual(
      view.y + view.h - TRACK.bottom,
    );
    expect(siteOf(moved, node)!.shape).toBeUndefined();
    expect(
      moved.roads.find((r) => r.id === printed.id)!.paths?.[node],
    ).toBeUndefined();
    // The map it came from is as it was, for undo.
    expect(map).toEqual({ ...officialMap(4), image: undefined });
  });
  it("改编号时航道跟着改，重名不改", () => {
    const map = renameSite(island(), "A-02", "F-01");
    expect(siteOf(map, "A-02")).toBeUndefined();
    expect(map.roads.flatMap((r) => r.nodes)).not.toContain("A-02");
    expect(map.roads.flatMap((r) => r.nodes)).toContain("F-01");
    expect(wrong(map)).toEqual([]);
    expect(renameSite(map, "F-01", "A-01")).toBe(map);
    expect(nextId(map, "A", false)).toBe("A-02");
  });
  it("删资源点时，只剩一头的航道一起删", () => {
    const map = removeSite(island(), "D-02");
    expect(map.roads.every((r) => r.nodes.length > 1)).toBe(true);
    expect(map.roads.flatMap((r) => r.nodes)).not.toContain("D-02");
  });
  it("航道多连一头、拿掉一头，最少两头", () => {
    let [map, road] = addRoad(island(), "A-01", "E-02");
    expect(siteOf(map, road)).toMatchObject({ nodes: ["A-01", "E-02"] });
    map = toggleEnd(map, road, "C-01");
    expect(siteOf(map, road)).toMatchObject({
      nodes: ["A-01", "E-02", "C-01"],
    });
    map = toggleEnd(map, road, "A-01");
    expect(toggleEnd(map, road, "C-01")).toBe(map);
    expect(addRoad(map, "A-01", "A-01")[1]).toBe("");
  });
  it("数得出每种颜色的点和事件", () => {
    expect(tierCounts(island(), undefined).map((v) => v.places)).toEqual([
      4, 5, 3,
    ]);
    expect(tierCounts(island(), { only: true, cards: [] })[0].cards).toBe(0);
  });
  it("乱点 1500 步，航道始终连着有的点，编号不重复，都在画面里", () => {
    const roll = random(4);
    const pick = <T>(list: T[]) => list[Math.floor(roll() * list.length)];
    let map = island();
    for (let i = 0; i < 1500; i++) {
      const all = [...map.nodes, ...map.roads];
      const spot = { x: roll() * 1100 - 50, y: roll() * 1100 - 50 };
      const node = map.nodes.length ? pick(map.nodes).id : "";
      map = pick([
        () =>
          addNode(
            map,
            pick([..."ABCDE"]),
            pick(["green", "yellow", "red"] as const),
            spot,
          )[0],
        () => (node ? addRoad(map, node, pick(map.nodes).id)[0] : map),
        () => (all.length ? moveSite(map, pick(all).id, spot) : map),
        () =>
          map.roads.length && node
            ? toggleEnd(map, pick(map.roads).id, node)
            : map,
        () => (node ? renameSite(map, node, nextId(map, "F", false)) : map),
        () =>
          all.length
            ? changeSite(map, pick(all).id, { slots: 1 + (i % 4) })
            : map,
        () => (i % 3 || !all.length ? map : removeSite(map, pick(all).id)),
      ])();
      const text = wrong(map).join("\n");
      expect(text).not.toMatch(/重复|没有「|画面外面|要连 2/);
    }
  }, 30000);
});

/** The printed 4 player board with three places on new land to its left. */
const joined = () => {
  let map = widerMap(4);
  const ids: string[] = [];
  for (const [tier, x, y] of [
    ["yellow", -110, 230],
    ["yellow", -150, 560],
    ["red", -90, 820],
  ] as const) {
    let id;
    [map, id] = addNode(map, "H", tier, { x, y });
    ids.push(id);
  }
  for (const [a, b] of [
    [ids[0], "G-03"],
    [ids[0], ids[1]],
    [ids[1], ids[2]],
    [ids[2], "C-03"],
  ])
    [map] = addRoad(map, a, b);
  return { map, ids };
};
describe("在官方图旁边接新地", () => {
  it("印好的点和航道不能动，新放的可以", () => {
    const { map, ids } = joined();
    expect(wrong(map)).toEqual([]);
    const before = officialMap(4);
    for (const site of [...before.nodes, ...before.roads]) {
      expect(isFixed(map, site.id)).toBe(true);
      expect(moveSite(map, site.id, { x: 500, y: 500 })).toBe(map);
      expect(removeSite(map, site.id)).toBe(map);
      expect(renameSite(map, site.id, "Q-09")).toBe(map);
      expect(siteOf(changeSite(map, site.id, { slots: 4 }), site.id)).toEqual(
        site,
      );
    }
    for (const id of ids) {
      expect(isFixed(map, id)).toBe(false);
      expect(siteOf(moveSite(map, id, { x: -200, y: 300 }), id)!.x).not.toBe(
        siteOf(map, id)!.x,
      );
    }
    expect(siteOf(removeSite(map, ids[0]), "G-03")).toBeDefined();
  });
  it("缺的探索事件一键补齐，人机能打完", () => {
    const { map } = joined();
    const short = (events?: any) =>
      tierCounts(map, events).map((v) => Math.max(0, v.places - v.cards));
    expect(short()).toEqual([0, 2, 1]);
    const events = moreEvents(map, undefined, new Set());
    expect(short(events)).toEqual([0, 0, 0]);
    expect(events.cards).toHaveLength(3);
    expect(new Set(events.cards.map((c) => c.id)).size).toBe(3);
    for (let seed = 1; seed <= 2; seed++)
      expect(
        botGame(4, install({ maps: [map], events }), MODES.企业, seed).phase,
      ).toBe("finished");
  }, 60000);
});
describe("地图的大小、形状和元素", () => {
  it("四边怎么拉，资源点都在画面里，大小不超限", () => {
    const roll = random(11);
    for (const base of [island(), joined().map, starterMap()]) {
      let map: MapDef = base;
      for (let i = 0; i < 400; i++) {
        const side = (["left", "right", "top", "bottom"] as const)[
          Math.floor(roll() * 4)
        ];
        map = { ...map, ...stretch(map, side, roll() < 0.5 ? -50 : 50) };
        expect(wrong(map)).toEqual([]);
        expect(fitsView(map, viewOf(map))).toBe(true);
      }
    }
    for (const [, view] of SIZES.filter(([, v]) => fitsView(starterMap(), v)))
      expect(wrong({ ...starterMap(), view })).toEqual([]);
  });
  it("自动摆的元素不压资源点、航道盒和自己摆的，同一张图每次一样", () => {
    const looks = [undefined, ...EDGES];
    for (let grain = 0; grain < 30; grain++) {
      const map: MapDef = {
        ...(grain % 2 ? island() : joined().map),
        grain,
        decor: 3,
        edge: looks[grain % looks.length],
        props: [{ kind: "core", x: 0, y: 500, turn: 90 }],
      };
      const list = grownProps(map);
      expect(list.length).toBeGreaterThan(0);
      expect(grownProps(structuredClone(map))).toEqual(list);
      expect(wrong({ ...map, props: list.slice(0, 300) })).toEqual([]);
      for (const p of list) {
        const r = propSize(p) * 0.4;
        for (const s of [...map.nodes, ...map.roads]) {
          const f = shapeOf(s).frame;
          const gap = Math.hypot(
            Math.max(f.x - p.x, 0, p.x - f.x - f.w),
            Math.max(f.y - p.y, 0, p.y - f.y - f.h),
          );
          expect(gap, `${s.id} ${p.kind}`).toBeGreaterThan(r);
        }
        const v = viewOf(map);
        expect(p.x - r).toBeGreaterThan(v.x);
        expect(p.y + r).toBeLessThan(v.y + v.h - TRACK.bottom);
        // Nothing grows on the printed picture.
        if (map.image) expect(p.x < 45 || p.x > 960 || p.y > 959).toBe(true);
      }
    }
  });
  it("放、改、删元素，把自动摆的变成自己的", () => {
    let map: MapDef = { ...island(), decor: undefined, props: undefined };
    map = addProp(map, { kind: "tree", x: 100.4, y: 99.6, look: 2 });
    expect(map.props).toEqual([{ kind: "tree", look: 2, x: 100, y: 100 }]);
    map = setProp(map, 0, { size: 150, flip: true });
    expect(map.props![0]).toMatchObject({ size: 150, flip: true });
    map = setProp(map, 0, { size: 100, flip: false, look: 0, turn: 0 });
    expect(map.props).toEqual([{ kind: "tree", x: 100, y: 100 }]);
    expect(setProp(map, 0, null).props).toBeUndefined();
    const lush = { ...map, decor: 3 };
    const kept = keepGrown(lush);
    expect(kept.decor).toBeUndefined();
    expect(kept.props).toEqual([...map.props!, ...grownProps(lush)]);
    expect(wrong(kept)).toEqual([]);
    // A plain map keeps the ground its scenery stood on.
    const { regions: _, around: __, ...bare } = island();
    expect(groundPlan(keepGrown({ ...bare, decor: 2 }))).not.toBeNull();
    let many: MapDef = map;
    for (let i = 0; i < 350; i++)
      many = addProp(many, { kind: "rock", x: 1, y: 1 });
    expect(many.props).toHaveLength(300);
  });
});

describe("航道的弯法", () => {
  const road = (map: MapDef, id = "A-1") => siteOf(map, id) as MapRoad;
  it("加、改、去掉拐点，拉直，恢复自动", () => {
    const map = starterMap();
    const auto = wayOf(map, road(map), "A-01");
    let next = setBends(map, "A-1", "A-01", [[300, 120.4]]);
    expect(bendsOf(next, road(next), "A-01")).toEqual([[300, 120.4]]);
    // It leaves the frame towards the bend, and the map stays sound.
    expect(wayOf(next, road(next), "A-01")[0][1]).toBeLessThan(auto[0][1]);
    expect(wrong(next)).toEqual([]);
    expect(wayOf(next, road(next), "A-02")).toEqual(
      wayOf(map, road(map), "A-02"),
    );
    next = setBends(next, "A-1", "A-01", []);
    expect(wayOf(next, road(next), "A-01")).toHaveLength(2);
    expect(wrong(next)).toEqual([]);
    expect(setBends(next, "A-1", "A-01", null)).toEqual(map);
    // No more bends than a road can have, and none off the map.
    next = setBends(map, "A-1", "A-01", Array(40).fill([-900, 5000]));
    expect(bendsOf(next, road(next), "A-01")).toHaveLength(16);
    expect(wrong(next)).toEqual([]);
    expect(setBends(map, "A-1", "B-01", [])).toBe(map);
  });
  it("按住线的哪里，就在哪里加拐点；靠近已有的就拿那个", () => {
    const way: [number, number][] = [
      [0, 0],
      [100, 0],
      [200, 0],
    ];
    expect(bendAt(way, { x: 40, y: 2 })).toEqual({ index: 0, fresh: true });
    expect(bendAt(way, { x: 160, y: 2 })).toEqual({ index: 1, fresh: true });
    expect(bendAt(way, { x: 95, y: 6 })).toEqual({ index: 0, fresh: false });
    expect(bendAt([way[0], way[2]], { x: 90, y: 0 })).toEqual({
      index: 0,
      fresh: true,
    });
  });
  it("移动两头，弯法跟着转；改名、拿掉一头不留下旧的", () => {
    const bent = setBends(starterMap(), "A-1", "A-01", [[300, 120]]);
    const [[x, y]] = bendsOf(bent, road(bent), "A-01");
    let map = moveSite(bent, "A-01", { x: 240, y: 330 });
    const [[a, b]] = bendsOf(map, road(map), "A-01");
    expect([a, b]).not.toEqual([x, y]);
    // Still on the same side of the line between the two.
    const side = (m: MapDef, [px, py]: number[]) => {
      const [p, q] = [siteOf(m, "A-01")!, road(m)];
      return Math.sign((q.x - p.x) * (py - p.y) - (q.y - p.y) * (px - p.x));
    };
    expect(side(map, [a, b])).toBe(side(bent, [x, y]));
    // Moved back, it is as it was, give or take the rounding.
    map = moveSite(map, "A-01", { x: 240, y: 260 });
    expect(bendsOf(map, road(map), "A-01")[0][0]).toBeCloseTo(x, 0);
    map = renameSite(bent, "A-01", "F-01");
    expect(Object.keys(road(map, "A-1").paths!)).toEqual(["F-01"]);
    map = toggleEnd(
      addNode(bent, "C", "green", { x: 500, y: 900 })[0],
      "A-1",
      "C-03",
    );
    map = toggleEnd(map, "A-1", "A-01");
    expect(road(map).paths).toBeUndefined();
    expect(wrong(changeSite(bent, "A-1", { slots: 3 }))).toEqual([]);
  });
  it("官方图上印好的航道不动", () => {
    const map = widerMap(4);
    const { id, nodes } = map.roads[0];
    expect(setBends(map, id, nodes[0], [])).toBe(map);
  });
});
it("元素缩小到任何大小都停得下来", () => {
  for (let from = 1; from <= 400; from += 7)
    for (let to = 0.3; to < 420; to += 1.1) {
      const widths = halvings(from, to);
      expect(widths.length).toBeLessThan(12);
      expect(Math.min(...widths)).toBeGreaterThan(0);
      expect(widths.at(-1)).toBe(Math.max(1, Math.round(Math.min(from, to))));
    }
});
describe("自己的背景图", () => {
  it("各种长宽的图都得到放得下的地图", () => {
    for (const [w, h] of [
      [1600, 1000],
      [1000, 1000],
      [900, 2000],
      [4000, 1200],
      [300, 200],
      [6000, 500],
    ]) {
      const view = viewFor(w, h);
      const map = { ...starterMap(), view };
      expect(Math.max(view.w, view.h)).toBeGreaterThan(1000);
      expect(Math.max(view.w, view.h)).toBeLessThanOrEqual(2000);
      expect(Math.min(view.w, view.h)).toBeGreaterThanOrEqual(400);
      if (w / h < 4)
        expect((view.w - TRACK.right) / (view.h - TRACK.bottom)).toBeCloseTo(
          w / h,
          1,
        );
      expect(wrong(map).filter((v) => v.startsWith("view"))).toEqual([]);
    }
    expect(emptyMap().nodes).toEqual([]);
  });
  it("官方图换成自己的背景，点跟着新的长宽走，不留印刷图的框", () => {
    for (const players of [3, 4] as const) {
      const map = reframe(plainMap(officialMap(players)), viewFor(1600, 1000));
      expect([...map.nodes, ...map.roads].filter((s) => s.shape)).toEqual([]);
      expect(wrong(map)).toEqual([]);
    }
  });
  it("地图变大小时，点、弯法和元素留在图上原来的地方", () => {
    const from = {
      ...setBends(starterMap(), "A-1", "A-01", [[300, 120]]),
      view: viewFor(1600, 1000),
      props: [{ kind: "own", image: "prop-1", x: 800, y: 500 }],
    };
    const map = reframe(from, { x: 0, y: 0, w: 2000, h: 1240 });
    const k = 2000 / from.view.w;
    expect(siteOf(map, "B-02")!.x).toBeCloseTo(760 * k, -1);
    expect(map.props![0].x).toBeCloseTo(800 * k, -1);
    expect(bendsOf(map, road(map), "A-01")[0][0]).toBeCloseTo(300 * k, -2);
    expect(wrong(map)).toEqual([]);
    // Smaller, until two places would touch or the picture no longer fits.
    let small: MapDef = from;
    for (let i = 0; i < 20; i++) small = rescaled(small, 0.9);
    expect(viewOf(small).w).toBeGreaterThan(1000);
    expect(rescaled(small, 0.9)).toBe(small);
    expect(wrong(small)).toEqual([]);
    for (let i = 0; i < 20; i++) small = rescaled(small, 1.1);
    expect(viewOf(small).w).toBe(2000);
    expect(wrong(small)).toEqual([]);
  });
  const road = (map: MapDef) => siteOf(map, "A-1") as MapRoad;
});
describe("自己的元素", () => {
  it("要有图片，能放得很大，换成自带的就没有图片", () => {
    let map: MapDef = { ...starterMap() };
    map = addProp(map, { kind: "own", image: "prop-1", x: 100, y: 100 });
    map = setProp(map, 0, { size: 1000 });
    expect(wrong(map)).toEqual([]);
    expect(propSize(map.props![0])).toBe(400);
    expect(wrong(setProp(map, 0, { image: undefined }))[0]).toContain("图片");
    map = setProp(map, 0, { kind: "tank", image: undefined, size: 250 });
    expect(map.props).toEqual([{ kind: "tank", x: 100, y: 100, size: 250 }]);
    expect(wrong(map)).toEqual([]);
  });
});
