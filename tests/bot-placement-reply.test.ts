import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  regionStandings,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction, rankBotActions } from "../packages/rules/src/bot.ts";
import { instantReply } from "../packages/rules/src/bot-placement-reply.ts";
import { compareExtraActions } from "../packages/rules/src/bot-extra-action.ts";
import { exposedControl } from "../packages/rules/src/bot-region-durability.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function board() {
  const s = createGame(seats(2), {
    seed: 22,
    expert: true,
    oripathy: true,
    fanCards: [
      "entrepreneur-caster-agent",
      "entrepreneur-ivan",
      "facility-city-cannon",
    ],
  });
  Object.assign(s, {
    phase: "actions",
    round: 5,
    lap: 1,
    first: 0,
    active: 1,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
    market: ["mercenary@0"],
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-caster-agent";
  b.oripathy!.entrepreneur = "fan-ivan";
  a.city = b.city = null;
  a.wallet.cash = 20;
  for (const t of Object.values(s.sites)) t.slots = [];
  s.sites["F-1"].slots = ["b"];
  s.sites["F-2"].slots = [null];
  s.sites["F-3"].slots = [null];
  s.sites["C-1"].slots = ["a"];
  s.sites["C-2"].slots = [null, null];
  b.coveredFlows = ["fan-hat-2"];
  return s;
}
const pick = (s: GameState, id: string, optionId: string) =>
  applyCommand(s, id, { type: "choose", optionId });
const style = {
  persona: "balanced",
  difficulty: "normal",
  insight: true,
} as const;
const choose = (v: PlayerView) => chooseBotAction(v, style);
function start(s: GameState) {
  const t = applyCommand(s, "b", {
    type: "role",
    mode: "flow|fan-hat-2|strategy",
  });
  return pick(t, "a", "1");
}
function sermon() {
  const s = board();
  s.round = 6;
  s.first = 1;
  const [a, b] = s.players;
  b.coveredFlows = [];
  b.discard = ["fan-hat-2"];
  b.hand = [];
  b.oripathy!.dilemmas = [{ round: 5, side: "A", marker: true, used: false }];
  b.revelation = { count: 4 };
  a.revelation = { count: 0 };
  s.sites["B-1"].slots = [null, null];
  for (const key of ["F-1", "F-2", "F-3"]) s.sites[key].slots = [];
  return pick(
    applyCommand(s, "b", { type: "ability", action: "dilemma:5:main" }),
    "b",
    "4",
  );
}
function ranked(s: GameState) {
  const v = projectView(s, "b");
  const rows = rankBotActions(v, style, s);
  compareExtraActions(s, v, rows, choose);
  return rows;
}

describe("同一行动的即时回击与等收益区控", () => {
  it("对手可跟放，先把本区补牢。追平敌区会被当场夺回", () => {
    const t = start(board());
    const v = projectView(t, "b");
    const before = structuredClone(v);
    const safe = choose(v)!;
    expect(safe.target).toBe("F-2");
    expect(v).toEqual(before);
    const after = applyCommand(t, "b", safe.command);
    expect(after.decision?.playerId).toBe("a");
    for (const a of projectView(after, "a").actions) {
      const replied = applyCommand(after, "a", a.command);
      expect(
        regionStandings(replied).find((r) => r.region === "F")!.winner,
      ).toBe("b");
    }
    const tied = pick(t, "b", "C-2:0");
    expect(
      regionStandings(tied).find((r) => r.region === "C")!.winner,
    ).toBeNull();
    const lost = pick(tied, "a", "C-2:1");
    expect(regionStandings(lost).find((r) => r.region === "C")!.winner).toBe(
      "a",
    );
  });
  it("同等目标仍可反夺时不能重复奖励补强；缺少标记也不虚构跟放", () => {
    const s = board();
    s.sites["E-1"].slots = ["b", null, null];
    const v = projectView(start(s), "b");
    const base = v.actions.map(() => 0);
    expect(instantReply(v, base)).toBe(true);
    expect(base.every((n) => n === 0)).toBe(true);
    v.players[0].availableMarkers = 0;
    expect(instantReply(v, base)).toBe(false);
  });
  it("同牌两面净得分相同，只在新放另有合法建设反制时倾向移除", () => {
    const s = sermon();
    const before = structuredClone(s);
    const protectedChoice = ranked(s);
    expect(protectedChoice[0].action.id).toBe("discard:fan-hat-2:tactic");
    expect(s).toEqual(before);
    s.players[0].wallet.cash = 0;
    const equal = ranked(s);
    expect(equal[0].score).toBe(equal[1].score);
    expect(equal[0].action.id).toBe("discard:fan-hat-2:strategy");
  });
  it("费用菜单独立使用角色不会自动跟放", () => {
    let t = pick(sermon(), "b", "discard:fan-hat-2:strategy");
    for (let i = 0; i < 4 && t.decision?.kind !== "place"; i++) {
      const id = t.decision!.playerId;
      t = applyCommand(t, id, choose(projectView(t, id))!.command);
    }
    const v = projectView(t, "b");
    expect(v.decision?.kind).toBe("place");
    expect(
      instantReply(
        v,
        v.actions.map(() => 0),
      ),
    ).toBe(false);
    expect(applyCommand(t, "b", choose(v)!.command).decision).toBeNull();
  });
  it("开局只有一次建设机会，单移除不能同时打掉两个独占区", () => {
    const s = board();
    s.round = 2;
    for (const key of ["F-2", "F-3", "C-1", "C-2"]) s.sites[key].slots = [];
    s.sites["E-1"].slots = ["b"];
    const before = structuredClone(s);
    expect(exposedControl(s, "b")).toBe(3);
    expect(s).toEqual(before);
    s.market = ["fan-city-cannon@0"];
    expect(exposedControl(s, "b")).toBe(4);
  });
});
