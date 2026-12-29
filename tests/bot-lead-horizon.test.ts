import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { nextRoundExposure } from "../packages/rules/src/bot-region-durability.ts";
import { MODES, seats } from "./fixtures/table-rules.ts";
import { install, start } from "./fixtures/scenario-pack.ts";

function lastReply(short = false) {
  const s = short
    ? start(2, install({ rules: { rounds: 5 } }), MODES.基础)
    : createGame(seats(2), { seed: 14 });
  Object.assign(s, {
    phase: "actions",
    lap: 2,
    round: 3,
    first: 0,
    active: 1,
    mainRemaining: 0,
    mainDone: true,
    queue: [],
    parallel: null,
    decision: null,
  });
  for (const p of s.players) p.city = null;
  for (const site of Object.values(s.sites)) site.slots = [];
  s.sites["F-1"].slots = ["a"];
  s.sites["F-2"].slots = [null];
  return s;
}

describe("跨轮先动权与可恢复区控", () => {
  it.each([false, true])(
    "只算一次最强合法回击，保留补回机会，短局 %s",
    (short) => {
      const s = lastReply(short);
      const before = structuredClone(s);
      expect(nextRoundExposure(s, "a")).toBe(4);
      expect(s).toEqual(before);
      s.sites["F-2"].slots.push(null);
      expect(nextRoundExposure(s, "a")).toBe(2);
      s.sites["F-2"].slots.pop();
      s.sites["E-1"].slots = ["a"];
      s.sites["E-2"].slots = [null];
      expect(nextRoundExposure(s, "a")).toBe(4);
      s.firstOverride = 0;
      expect(nextRoundExposure(s, "a")).toBe(0);
      s.firstOverride = 1;
      s.round = short ? 5 : 8;
      expect(nextRoundExposure(s, "a")).toBe(0);
    },
  );
  it("库存、空位、轮次与领先幅度限制实际部署", () => {
    const s = lastReply();
    s.lap = 1;
    expect(nextRoundExposure(s, "a")).toBe(0);
    s.lap = 2;
    s.sites["F-2"].slots = ["a", null];
    expect(nextRoundExposure(s, "a")).toBe(0);
    s.sites["F-2"].slots = [null, null];
    s.players[0].tokenLimit -= projectView(s, "a").players[0].availableMarkers;
    expect(nextRoundExposure(s, "a")).toBe(4);
    s.players[1].tokenLimit -= projectView(s, "b").players[1].availableMarkers;
    expect(nextRoundExposure(s, "a")).toBe(0);
  });
});
