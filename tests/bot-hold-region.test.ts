import { describe, it, expect } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { adjustHold } from "../packages/rules/src/bot-hold-region.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function table() {
  const s = createGame(seats(2), {
    seed: 22,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 8,
    first: 0,
    active: 0,
    lap: 2,
    mainDone: false,
    mainRemaining: 1,
    parallel: null,
    decision: null,
    queue: [],
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-ivan";
  b.oripathy!.entrepreneur = "martin";
  a.city = "A-01";
  b.city = null;
  for (const site of Object.values(s.sites)) site.slots = [];
  for (const id of ["A-01", "A-02", "B-01", "B-02"])
    Object.assign(s.sites[id], { resource: "rock", amount: 1 });
  s.sites["A-01"].slots = [null];
  s.sites["A-02"].slots = [null];
  s.sites["A-1"].slots = ["b", "b"];
  return s;
}
function ranks(v: PlayerView) {
  const copy = structuredClone(v);
  const base = v.actions.map(() => 0);
  adjustHold(v, base, 7);
  expect(v).toEqual(copy);
  return Object.fromEntries(v.actions.map((a, i) => [a.id, base[i]]));
}
function action(s: GameState, kind: "place" | "replace" | "remove") {
  if (kind === "place")
    return applyCommand(s, "a", { type: "main", action: "deploy" });
  s.decision = {
    kind: "optional",
    playerId: "a",
    title: "",
    options: [
      {
        id: "go",
        label: "",
        steps: [{ kind, actor: "a", data: { count: 1 } }],
      },
    ],
  };
  return applyCommand(s, "a", { type: "choose", optionId: "go" });
}
describe("落子后能否守住区块", () => {
  it("没有按分数计算区控时只比较同区落点，不改其他区的格子价值", () => {
    const s = table();
    s.sites["B-01"].slots = [null, null];
    const v = projectView(action(s, "place"), "a");
    const base = v.actions.map(() => 10);
    adjustHold(v, base, 7, false);
    const score = (id: string) => base[v.actions.findIndex((a) => a.id === id)];
    expect(score("B-01:0")).toBe(10);
    expect(score("A-02:0")).toBeGreaterThan(score("A-01:0"));
  });
  it("同区优先封住对手唯一可以部署的格，实际回复能抹去另一个落点的得分", () => {
    const s = action(table(), "place");
    const rows = ranks(projectView(s, "a"));
    expect(rows["A-02:0"]).toBeGreaterThan(rows["A-01:0"]);
    const opponent = (id: string) =>
      applyCommand(
        applyCommand(s, "a", { type: "choose", optionId: id }),
        "a",
        { type: "end" },
      );
    const safe = opponent("A-02:0"),
      unsafe = opponent("A-01:0");
    expect(projectView(safe, "b").actions.some((a) => a.id === "deploy")).toBe(
      false,
    );
    const deploy = applyCommand(unsafe, "b", {
      type: "main",
      action: "deploy",
    });
    const reply = applyCommand(deploy, "b", {
      type: "choose",
      optionId: "A-02:0",
    });
    expect(scoreGame(safe)[0].regions.A).toBeGreaterThan(0);
    expect(scoreGame(reply)[0].regions.A).toBeUndefined();
  });
  it("中盘仅区分本城所在区的不同落点，不重复改变其他区的预测", () => {
    const g = table();
    g.round = 4;
    g.sites["B-01"].slots = [null];
    g.sites["B-02"].slots = [null];
    const rows = ranks(projectView(action(g, "place"), "a"));
    expect(rows["A-01:0"]).toBeLessThan(rows["A-02:0"]);
    expect(rows["B-01:0"]).toBe(0);
    expect(rows["B-02:0"]).toBe(0);
  });
  it("已占区补强后，即使对手还能落子也不再失分", () => {
    const g = table();
    g.sites["A-1"].slots = ["b"];
    g.sites["A-02"].slots = [null, null];
    const rows = ranks(projectView(action(g, "place"), "a"));
    expect(rows["A-01:0"]).toBeGreaterThan(0);
    expect(rows["A-01:0"]).toBe(rows["A-02:0"]);
  });
  it("最后一圈他人已行动，或对手没有库存时不虚构反夺", () => {
    const s = action(table(), "place");
    s.first = 1;
    const read = () => ranks(projectView(s, "a"));
    expect(Object.values(read())).toEqual([0, 0]);
    s.lap = 1;
    expect(read()["A-01:0"]).toBeLessThan(0);
    s.players[1].tokenLimit -= projectView(s, "b").players[1].availableMarkers;
    expect(Object.values(read())).toEqual([0, 0]);
  });
  it("替换后格子仍占用，安保阻挡也不能视为敌方空位", () => {
    const s = table();
    s.players[0].city = null;
    s.sites["A-1"].slots = [];
    for (const r of ["A", "B"]) {
      s.sites[r + "-01"].slots = ["b"];
      s.sites[r + "-02"].slots = [null];
    }
    s.oripathy!.security.push("B-02:0");
    const rows = ranks(projectView(action(s, "replace"), "a"));
    expect(rows["B-01:0"]).toBeGreaterThan(rows["A-01:0"]);
    expect(rows["B-02:0"]).toBe(0);
  });
  it("纯移除会退回对方标记。封锁在其持有人行动前解除", () => {
    const s = table();
    s.sites["A-1"].slots = [];
    s.sites["A-01"].slots = ["b"];
    s.sites["A-02"].slots = ["b"];
    s.players[1].tokenLimit -= projectView(s, "b").players[1].availableMarkers;
    const g = action(s, "remove");
    const read = () => ranks(projectView(g, "a"));
    expect(read()["A-01:0"]).toBeGreaterThan(read()["A-02:0"]);
    g.oripathy!.lock = { region: "A", owner: "a", turn: 1 };
    expect(Object.values(read())).toEqual([0, 0]);
    g.oripathy!.lock.owner = "b";
    expect(read()["A-02:0"]).toBeLessThan(0);
  });
  it("收尾和特殊棋子规则保留既有顺序", () => {
    const v = projectView(action(table(), "place"), "a");
    for (const edited of [
      { ...v, phase: "cleanup" as const },
      { ...v, pieceKinds: ["special"] },
      { ...v, script: "custom" },
    ])
      expect(Object.values(ranks(edited))).toEqual([0, 0]);
  });
});
