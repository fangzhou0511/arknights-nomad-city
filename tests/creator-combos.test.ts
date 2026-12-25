import { describe, expect, it } from "vitest";
import type { Favourite } from "../apps/web/src/creator/clip.ts";
import {
  comboOf,
  inOrder,
  moved,
  reordered,
  zones,
  type Layout,
} from "../apps/web/src/creator/combos.ts";
import { PINS, ROLE_PINS } from "../apps/web/src/creator/pins.ts";

const none: Layout = { main: [], more: [], blocks: {} };
const own: Favourite[] = [
  {
    id: "a",
    name: "每回合拿钱",
    clip: {
      kind: "blocks",
      blocks: [{ do: "gain", res: { cash: 1 } }, { do: "place" }],
      sounds: {},
    },
  },
  {
    id: "b",
    name: "留场三个标记",
    clip: { kind: "blocks", blocks: [{ do: "stay" }], sounds: {} },
  },
  {
    id: "c",
    name: "整个技能",
    clip: {
      kind: "skill",
      skill: { type: "on.gained", name: "得到资源时" },
      sounds: {},
    },
  },
];

describe("常用组合和更多组合", () => {
  it("大功能一开始就在常用里，投票、拍卖、掷骰收在更多里", () => {
    const { main, more } = zones(none, []);
    expect(main).toEqual(
      expect.arrayContaining([
        "recipe.if",
        "pin.swap",
        "pin.cut",
        "pin.score",
        "pin.extra.scoreChange",
        "pin.extra.stack",
      ]),
    );
    expect(more).toEqual(
      expect.arrayContaining([
        "recipe.vote",
        "recipe.auction",
        "recipe.dice",
        "pin.extra.onMain",
      ]),
    );
    expect(new Set([...main, ...more]).size).toBe(main.length + more.length);
  });
  it("拖到另一个上面就换到那个位置，往前往后都对", () => {
    const list = ["1", "2", "3", "4"];
    expect(reordered(list, "1", "3")).toEqual(["2", "3", "1", "4"]);
    expect(reordered(list, "4", "2")).toEqual(["1", "4", "2", "3"]);
    expect(reordered(list, "2", "2")).toEqual(list);
    expect(reordered(list, "5", "1")).toEqual(["5", "1", "2", "3", "4"]);
    expect(reordered(list, "2")).toEqual(["1", "3", "4", "2"]);
  });
  it("两边互相搬，一个不多一个不少；以后新加的也有地方放", () => {
    const start = zones(none, own);
    const put = moved(none, own, "recipe.if", "more", "recipe.vote");
    const next = zones(put, own);
    expect(next.main).not.toContain("recipe.if");
    expect(next.more.indexOf("recipe.if")).toBe(
      next.more.indexOf("recipe.vote") - 1,
    );
    expect([...next.main, ...next.more].sort()).toEqual(
      [...start.main, ...start.more].sort(),
    );
    // One that is gone leaves no hole, one that is new is not lost.
    const old = {
      ...put,
      main: ["gone", ...put.main.filter((v) => v !== "recipe.either")],
    };
    expect(zones(old, own).main).not.toContain("gone");
    expect(zones(old, own).main).toContain("recipe.either");
  });
  it("用不了的地方不显示：角色专用的、整个技能、规则", () => {
    const card = { role: false, expert: true, offers: PINS };
    const role = { role: true, expert: false, offers: ROLE_PINS };
    const plain = { role: false, expert: false, offers: [] };
    expect(comboOf("own.a", own, plain)?.hint).toContain("等 2 块");
    expect(comboOf("own.b", own, card)).toBeUndefined();
    expect(comboOf("own.b", own, role)).toBeTruthy();
    expect(comboOf("own.c", own, card)).toBeTruthy();
    expect(comboOf("own.c", own, role)).toBeUndefined();
    expect(comboOf("pin.swap", own, card)).toBeTruthy();
    expect(comboOf("pin.swap", own, plain)).toBeUndefined();
    expect(comboOf("recipe.stay", own, plain)).toBeUndefined();
  });
  it("下面的积木也按自己排的顺序，没排过的跟在后面", () => {
    expect(inOrder(["a", "b", "c", "d"], (v) => v, ["c", "a"])).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
  });
});
