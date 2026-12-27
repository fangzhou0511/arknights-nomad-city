import { expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { openingPlay } from "../packages/rules/src/bot-dual-plan.ts";
import {
  openingEndpoint,
  roadOpportunity,
} from "../packages/rules/src/bot-opening-payoff.ts";
import { seats } from "./fixtures/table-rules.ts";

function table() {
  const s = createGame(seats(2), { seed: 12, expansion: true });
  s.phase = "actions";
  s.active = s.first = 0;
  s.parallel = null;
  s.decision = null;
  s.scheduled = [];
  s.queue = [];
  s.round = 2;
  const road = s.board.roads[0];
  const [home, source] = road.nodes;
  const [p, q] = s.players;
  p.city = home;
  q.city = s.board.nodes.find((n) => !road.nodes.includes(n.id))!.id;
  p.wallet.cash = q.wallet.cash = 20;
  s.activeEnterprises = ["bank", "mama"];
  p.enterprise = { bank: 2, mama: 0 };
  for (const r of s.board.roads) {
    s.sites[r.id].publicRoad = false;
    s.sites[r.id].slots.fill(null);
  }
  s.sites[source].resource = "iron";
  s.sites[source].amount = 4;
  s.sites[source].slots[0] = p.id;
  return s;
}
it("同一条公路给实际采集方省路费，无标记和重复占点不多算", () => {
  const s = table(),
    road = s.board.roads[0];
  const after = structuredClone(s);
  after.sites[road.id].publicRoad = true;
  const saved = roadOpportunity(s, after, "a");
  expect(saved).toBeGreaterThan(0);
  expect(roadOpportunity(s, after, "b")).toBeCloseTo(-saved);
  const node = road.nodes[1];
  s.sites[node].slots[1] = after.sites[node].slots[1] = "a";
  expect(roadOpportunity(s, after, "a")).toBeCloseTo(saved);
  s.sites[node].slots.fill(null);
  expect(roadOpportunity(s, after, "a")).toBe(0);
});
it("只兑现本次安排的本人升级，未知或他人选择回退，第四轮不扩展", () => {
  const s = table(),
    after = structuredClone(s);
  after.scheduled.push({
    at: "cleanup",
    step: { actor: "a", kind: "upgrade", data: {} },
  });
  const saved = structuredClone(after);
  const amount = openingPlay(
    s,
    after,
    0,
    "a",
    (v) => v.actions.find((a) => a.id === "bank") ?? v.actions[0] ?? null,
    true,
  );
  expect(amount).toBeGreaterThan(0);
  expect(after).toEqual(saved);
  expect(openingPlay(s, after, 0, "a", () => null, true)).toBeUndefined();
  expect(openingPlay(s, after, 0, "a", (v) => v.actions[0])).toBeUndefined();
  after.scheduled[0].step.actor = "b";
  expect(
    openingPlay(s, after, 0, "a", (v) => v.actions[0], true),
  ).toBeUndefined();
  after.scheduled[0].step.actor = "a";
  s.round = after.round = 4;
  expect(
    openingPlay(s, after, 0, "a", (v) => v.actions[0], true),
  ).toBeUndefined();
});
it("行动结算后评估未成整分的净资源，双方换位不影响同一人的收益", () => {
  const s = table(),
    v = projectView(s, "a");
  const next = structuredClone(s);
  next.players[0].wallet.cash++;
  const gain = openingEndpoint(v, next) - openingEndpoint(v, s);
  expect(gain).toBeGreaterThan(0);
  expect(gain).toBeLessThan(1);
  next.first = 1;
  expect(openingEndpoint(v, next) - openingEndpoint(v, s)).toBeCloseTo(gain);
});
