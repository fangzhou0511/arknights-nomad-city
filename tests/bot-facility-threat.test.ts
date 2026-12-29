import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { exposedControl } from "../packages/rules/src/bot-region-durability.ts";
import { adjustHold } from "../packages/rules/src/bot-hold-region.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function table(card: string, count = 1) {
  const s = createGame(seats(2), {
    seed: 15,
    fanCards: ["facility-city-cannon"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 2,
    lap: 1,
    first: 0,
    active: 1,
    mainRemaining: 1,
    mainDone: false,
    queue: [],
    parallel: null,
    decision: null,
    market: [card + "@0"],
    facilityDeck: [],
  });
  const [a, b] = s.players;
  a.city = b.city = null;
  for (const d of Object.values(s.sites)) d.slots = [];
  s.sites["F-1"].slots = Array(count).fill("a");
  b.wallet.cash = 23;
  b.built = {};
  return s;
}
const pick = (s: GameState, optionId: string) =>
  applyCommand(s, "b", { type: "choose", optionId });
const build = (s: GameState) =>
  applyCommand(s, "b", { type: "main", action: "build" });
function exposure(s: GameState) {
  const original = structuredClone(s);
  const risk = exposedControl(s, "a");
  expect(exposedControl(projectView(s, "a"), "a")).toBe(risk);
  expect(s).toEqual(original);
  return risk;
}

describe("建设能解除普通部署无法打破的区控", () => {
  it.each([
    ["garage", 1, ["influence", "F-1:0"]],
    ["mercenary", 2, ["replace", "F-1:0"]],
    ["energy", 1, ["0", "influence", "F-1:0"]],
    ["fan-city-cannon", 2, ["F-1:0", "F-1:1"]],
  ] as const)(
    "公开 %s 建设可实测移除或替换，满区也不安全",
    (card, n, continuation) => {
      const s = table(card, n);
      if (card === "energy")
        s.players[1].built[0] = { cardId: "garage", used: false };
      expect(projectView(s, "b").actions.some((a) => a.id === "deploy")).toBe(
        false,
      );
      expect(scoreGame(s)[0].regions.F).toBe(4);
      expect(exposure(s)).toBe(2);
      let t = pick(build(s), card + "@0:1:cash");
      for (const step of continuation) t = pick(t, step);
      expect(t.decision).toBeNull();
      expect(scoreGame(t)[0].regions.F).toBeUndefined();
    },
  );
  it("费用按现金、材料和公开留场能力判断，不假定手牌和下一张市场牌", () => {
    const s = table("garage");
    const p = s.players[1];
    p.wallet.cash = 8;
    p.wallet.rock = 1;
    expect(exposure(s)).toBe(0);
    p.wallet.cash = 9;
    expect(exposure(s)).toBeGreaterThan(0);
    p.wallet.cash = 0;
    p.hand = ["passenger"];
    p.selected = "texas";
    expect(exposure(s)).toBe(0);
    p.hand = [];
    p.persistent = [{ roleId: "passenger", markers: 2, stash: [] }];
    expect(exposure(s)).toBeGreaterThan(0);
    expect(
      projectView(build(s), "b").actions.some((a) =>
        a.id.endsWith(":resources"),
      ),
    ).toBe(true);
    s.facilityDeck = s.market;
    s.market = ["camp@0"];
    expect(exposure(s)).toBe(0);
  });
  it("满城没有建造空间，复制效果只考虑可建格的十字相邻", () => {
    const s = table("energy");
    const p = s.players[1];
    for (let i = 0; i < 12; i++)
      p.built[i] = { cardId: i ? "camp" : "garage", used: false };
    expect(exposure(s)).toBe(0);
    delete p.built[4];
    expect(exposure(s)).toBe(0);
    delete p.built[3];
    expect(exposure(s)).toBeGreaterThan(0);
  });
  it("替换无库存时只能移除一枚，无法扳平两枚领先", () => {
    const s = table("mercenary", 2);
    s.players[1].tokenLimit = 0;
    expect(exposure(s)).toBe(0);
    const t = pick(
      pick(pick(build(s), "mercenary@0:1:cash"), "replace"),
      "F-1:0",
    );
    expect(t.sites["F-1"].slots).toEqual([null, "a"]);
    expect(scoreGame(t)[0].regions.F).toBe(4);
    s.sites["F-1"].slots = ["a"];
    expect(exposure(s)).toBeGreaterThan(0);
  });
  it("能从区外移入才算第二次争区，城市本身不能被设施移除", () => {
    const s = table("garage", 2);
    expect(exposure(s)).toBe(0);
    s.sites["E-1"].slots = ["b"];
    expect(exposure(s)).toBeGreaterThan(0);
    let t = build(s);
    for (const id of [
      "garage@0:1:cash",
      "influence",
      "F-1:0",
      "E-1:0",
      "F-1:0",
    ])
      t = pick(t, id);
    expect(scoreGame(t)[0].regions.F).toBeUndefined();
    s.players[0].city = "F-01";
    s.sites["F-1"].slots = ["b"];
    expect(exposure(s)).toBe(0);
  });
  it("单次普通部署已有威胁时不再叠加，公开入场双移除计入补强估值", () => {
    const s = table("fan-city-cannon");
    s.active = 0;
    s.sites["F-2"].slots = [null];
    s.sites["E-1"].slots = [null];
    expect(exposure(s)).toBe(4);
    const score = () => {
      const v = projectView(
        applyCommand(s, "a", { type: "main", action: "deploy" }),
        "a",
      );
      const base = v.actions.map(() => 0);
      adjustHold(v, base, 7, false);
      return base[v.actions.findIndex((a) => a.id === "F-2:0")];
    };
    const threatened = score();
    s.market = [];
    expect(score()).toBeGreaterThan(threatened);
  });
});
