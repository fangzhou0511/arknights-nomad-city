import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  planRemovals,
  removalPool,
  storesRemoved,
} from "../packages/rules/src/bot-removal-plan.ts";
import { seats } from "./fixtures/table-rules.ts";
function view() {
  const s = createGame(seats(2), {
    seed: 44,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-mizuki"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 6,
    active: 0,
    first: 0,
    lap: 1,
    parallel: null,
    decision: null,
    queue: [],
  });
  const me = s.players[0];
  me.city = "A-01";
  me.wallet.cash = 10;
  me.oripathy!.entrepreneur = "fan-mizuki";
  me.oripathy!.dilemmas = [{ round: 1, side: "B", marker: false, used: false }];
  me.instructions = {
    1: { owners: ["a"], roles: [], spent: [], resources: [], facilities: [] },
  };
  s.sites["E-1"].slots[0] = "b";
  return projectView(s, "a");
}
function menu(v: ReturnType<typeof view>, kind: string, ids: string[]) {
  v.decision = {
    playerId: "a",
    title: "",
    kind,
    options: ids.map((id) => ({ id, label: id })),
  };
  v.actions = ids.map((id) => ({
    id,
    label: id,
    group: "choice",
    command: { type: "choose", optionId: id },
  }));
  const base = ids.map(() => 0);
  planRemovals(v, base);
  return base;
}
describe("从公开效果寻找收存来源", () => {
  it("收存门槛来自已选效果，缺少收存能力时不追加价值", () => {
    expect(storesRemoved("收集被移除的标记")).toBe(true);
    expect(storesRemoved("移除影响力")).toBe(false);
    const v = view();
    expect(removalPool(v.players[0])?.cost).toBe(2);
    const ids = ["texas", "elysium"];
    expect(menu(v, "select-role", ids)).toEqual([4, 0]);
    v.players[0].instructions![1].owners = [];
    expect(menu(v, "select-role", ids)).toEqual([2, 0]);
    v.players[0].oripathy!.dilemmas[0].side = "A";
    expect(menu(v, "select-role", ids)).toEqual([0, 0]);
  });
  it("只计算具体企业等级可支付的移除效果，不读暗牌", () => {
    const v = view();
    Object.defineProperty(v.players[1], "hand", {
      get() {
        throw Error("private");
      },
    });
    const ids = ["rim:1", "rim:2", "blacksteel:1", "blacksteel:2"];
    expect(menu(v, "trigger", ids)).toEqual([0, 4, 4, 0]);
    v.players[0].wallet.cash = 0;
    expect(menu(v, "trigger", ids)).toEqual([0, 0, 4, 0]);
    for (const s of Object.values(v.sites)) s.slots.fill(null);
    expect(menu(v, "trigger", ids)).toEqual([0, 0, 0, 0]);
  });
  it("临时离图时为合法停靠保留同一区块的两个影响力", () => {
    const v = view(),
      p = v.players[0];
    p.city = null;
    p.instructions![1].city = true;
    for (const s of Object.values(v.sites)) s.slots.fill(null);
    v.sites["A-1"].slots[0] = "a";
    menu(v, "place", ["A-2:0", "B-2:0"]);
    v.actions[0].target = "A-2";
    v.actions[1].target = "B-2";
    const base = [0, 0];
    planRemovals(v, base);
    expect(base[0]).toBeGreaterThan(base[1]);
    v.sites["A-1"].slots.push("a");
    const enough = [0, 0];
    planRemovals(v, enough);
    expect(enough).toEqual([0, 0]);
  });
});
