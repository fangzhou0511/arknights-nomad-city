import { expect, it } from "vitest";
import { defaultValues } from "../packages/rules/src/bot-enterprise.ts";
import { adjustRegions } from "../packages/rules/src/bot-region-opportunity.ts";
import {
  createGame,
  applyCommand,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { PlayerView } from "../packages/rules/src/types.ts";

function table(round = 4) {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      seed: 17,
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-emma"],
    },
  );
  s.active = 0;
  s.phase = "actions";
  s.mainRemaining = 1;
  s.mainDone = false;
  s.round = round;
  s.decision = null;
  s.parallel = null;
  s.queue = [];
  s.players[0].oripathy!.entrepreneur = "fan-emma";
  s.players[1].wallet.score = 30;
  for (const p of s.players) p.city = null;
  for (const site of Object.values(s.sites)) {
    site.slots = [];
    site.resource = null;
  }
  for (const id of ["A-01", "B-01"]) {
    s.sites[id].slots = ["a", "b", null];
    s.sites[id].resource = "cash";
    s.sites[id].amount = 1;
  }
  s.sites["A-01"].slots.push(null);
  return s;
}
const place = (s: ReturnType<typeof table>) =>
  projectView(applyCommand(s, "a", { type: "main", action: "deploy" }), "a");
function ranked(v: PlayerView) {
  const base = v.actions.map((a) =>
    a.command.action === "deploy" ? 30 : a.command.action === "build" ? 53 : 0,
  );
  adjustRegions(v, base, defaultValues());
  return new Map(
    v.actions.map((a, i) => [a.command.action ?? a.target, base[i]]),
  );
}
it("普通档保留原落点收益，争区修正限于两点并标明已计算", () => {
  const v = place(table(4));
  const base = v.actions.map(() => 30);
  expect(adjustRegions(v, base, defaultValues(), true)).toBe(true);
  expect(base.every((score) => Math.abs(score - 30) <= 2)).toBe(true);
  expect(base.some((score) => score !== 30)).toBe(true);
  const early = place(table(2));
  expect(
    adjustRegions(
      early,
      early.actions.map(() => 30),
      defaultValues(),
      true,
    ),
  ).toBeUndefined();
});
it("中期同分区优先封住最后空格，缺标记的对手不能凭空反抢", () => {
  for (const round of [3, 4, 5]) {
    const v = place(table(round));
    const scores = ranked(v);
    expect(scores.get("B-01")).toBeGreaterThan(scores.get("A-01")!);
    v.players[1].availableMarkers = 0;
    const idle = ranked(v);
    expect(idle.get("A-01")).toBe(idle.get("B-01"));
  }
});
it("安保占用的空格不算可追赶空间，早期和剧本维持原排序", () => {
  const s = table();
  s.oripathy!.security = ["A-01:3"];
  const v = place(s);
  const scores = ranked(v);
  expect(scores.get("A-01")).toBe(scores.get("B-01"));
  for (const skip of [
    place(table(2)),
    { ...place(table()), script: "scenario" },
  ]) {
    expect([...ranked(skip).values()].every((n) => n === 0)).toBe(true);
  }
});
it("主行动只给可负担且显著的争区优势少量加分，避免挤掉建设与同区探索", () => {
  const v = projectView(table(), "a");
  v.explorationTargets = [];
  const score = () => ranked(v).get("deploy")!;
  expect(score()).toBeGreaterThan(30);
  expect(score()).toBeLessThanOrEqual(32);
  const node = v.board.nodes.find((n) => n.region === "B" && n.id !== "B-01")!;
  v.sites[node.id].slots = [null];
  v.actions.push({
    id: "explore",
    group: "main",
    label: "探索",
    command: { type: "main", action: "explore" },
  });
  v.explorationTargets = [
    { target: node.id, optionId: node.id, label: "探索" },
  ];
  expect(score()).toBe(30);
});
it("仅看公开盘面，不读取手牌和盖牌，不按同人企业家身份加分", () => {
  const v = place(table());
  const before = ranked(v);
  for (const p of v.players)
    for (const key of ["hand", "selected"])
      Object.defineProperty(p, key, {
        get() {
          throw new Error("不应读取暗牌");
        },
      });
  v.players[0].oripathy!.entrepreneur = "fan-ivan";
  expect(ranked(v)).toEqual(before);
});
