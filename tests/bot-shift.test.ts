import { describe, it, expect } from "vitest";
import {
  createGame,
  projectView,
  applyCommand,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { preserveClosingChoices } from "../packages/rules/src/bot-response.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { install } from "./fixtures/scenario-pack.ts";

function table(fanCards?: string[]) {
  const s = createGame(
    (fanCards ? ["p0", "p1", "p2", "p3"] : ["p0", "p1", "p2"]).map((id) => ({
      id,
      name: id,
    })),
    { expert: true, oripathy: true, expansion: true, seed: 52, fanCards },
  );
  s.phase = "cleanup";
  s.round = 8;
  s.parallel = null;
  s.queue = [];
  for (const p of s.players) p.city = null;
  for (const [id, site] of Object.entries(s.sites)) {
    site.slots.fill(null);
    site.publicRoad = s.board.roads.some((r) => r.id === id);
    site.resource = null;
  }
  for (const id of ["A-01", "A-02", "B-01"]) {
    s.sites[id].resource = "rock";
    s.sites[id].amount = 1;
    s.sites[id].slots = [null];
  }
  s.sites["A-01"].slots[0] = "p0";
  return s;
}
function at(s: GameState, optionId: string) {
  return applyCommand(s, "p0", { type: "choose", optionId });
}
function begin(s: GameState, upTo = true, owner = "p0") {
  s.decision = {
    kind: "test",
    title: "移动",
    playerId: "p0",
    options: [
      {
        id: "go",
        label: "移动",
        steps: [
          { kind: "shift", actor: "p0", data: { upTo, count: 2, owner } },
        ],
      },
    ],
  };
  return at(s, "go");
}
function best(s: GameState, difficulty: "normal" | "hard" | "easy" = "normal") {
  return rankBotActions(projectView(s, "p0"), {
    persona: "balanced",
    difficulty,
    insight: true,
  })[0].action.command.optionId!;
}

describe("调度同时判断起点和去向", () => {
  it("末轮避开移出后仅剩一枚且对方能补放的起点，并保留第二次停步", () => {
    const s = table();
    s.players = s.players.slice(0, 2);
    Object.assign(s, {
      phase: "actions",
      first: 0,
      active: 0,
      lap: 1,
      mainDone: false,
      mainRemaining: 1,
    });
    s.sites["A-01"].slots = ["p0", "p0"];
    s.sites["C-01"].resource = "rock";
    s.sites["C-01"].amount = 1;
    s.sites["C-01"].slots = ["p0", "p0", "p0"];
    const from = begin(s);
    for (const mode of ["normal", "hard"] as const)
      expect(best(from, mode)).toMatch(/^C-01:/);
    const once = at(at(from, best(from)), "B-01:0");
    const v = projectView(once, "p0");
    const rows = v.actions.map((action) => ({ action }));
    const shortlist = rows
      .filter((r) => r.action.command.optionId !== "skip")
      .slice(0, 2);
    const first = shortlist[0];
    preserveClosingChoices(v, rows, shortlist);
    expect(shortlist).toHaveLength(2);
    expect(shortlist[0]).toBe(first);
    expect(shortlist[1].action.command.optionId).toBe("skip");
    expect(at(once, "skip").decision).toBeFalsy();
    s.first = 1;
    s.lap = 2;
    const last = begin(s);
    expect(best(last)).toMatch(/^A-01:/);
  });
  it("换区没有增益时允许不动，简单档与卡牌强制移动仍然选合法标记", () => {
    const optional = begin(table());
    expect(best(optional)).toBe("skip");
    expect(best(optional, "hard")).toBe("skip");
    expect(best(optional, "easy")).toBe("A-01:0");
    const forced = begin(table(), false);
    expect(best(forced)).toBe("A-01:0");
    const target = at(forced, best(forced));
    expect(target.decision?.options.map((o) => o.id)).toContain(best(target));
  });
  it("只挪有余量的区块，拿下新区后不折返", () => {
    const s = table();
    s.sites["A-02"].slots[0] = "p0";
    const from = begin(s);
    const to = at(from, best(from));
    expect(best(to)).toBe("B-01:0");
    const once = at(to, best(to));
    expect(scoreGame(once)[0].total).toBe(scoreGame(from)[0].total + 3);
    expect(best(once)).toBe("skip");
  });
  it("起点会丢分时不被高收益终点误导，受限目标不能越过", () => {
    const s = table();
    s.sites["B-01"].resource = "prime";
    s.sites["B-01"].amount = 6;
    s.sites["B-01"].slots = ["p1", "p1", null];
    const from = begin(s);
    const view = projectView(from, "p0");
    expect(best(from)).toBe("skip");
    view.influenceMoves![0].destinations = ["B-01:2"];
    const old = structuredClone(view);
    expect(
      rankBotActions(view, {
        persona: "balanced",
        difficulty: "hard",
        insight: true,
      })[0].action.command.optionId,
    ).toBe("skip");
    expect(view).toEqual(old);
  });
  it("队友能守住起点时，自己的标记可以帮队友拿下另一个区块", () => {
    const s = table(install({ teams: { count: 2, regions: true } }));
    s.sites["A-02"].slots = ["p2"];
    s.sites["B-01"].slots = ["p2", "p1", null];
    const from = begin(s);
    expect(best(from)).toBe("A-01:0");
    const to = at(from, best(from));
    expect(best(to)).toBe("B-01:2");
    const end = at(to, best(to));
    const teamScore = (g: GameState) =>
      scoreGame(g)
        .filter((x) => ["p0", "p2"].includes(x.playerId))
        .reduce((n, x) => n + x.total, 0);
    expect(teamScore(end) - teamScore(from)).toBe(3);
  });
  it("末轮行动阶段能采到的至纯源石与已经采集完的收尾估价不同", () => {
    const s = table();
    s.sites["A-02"].resource = "prime";
    s.phase = "actions";
    const from = begin(s);
    expect(best(from)).toBe("A-01:0");
    expect(best(at(from, "A-01:0"))).toBe("A-02:0");
    from.phase = "cleanup";
    expect(best(from)).toBe("skip");
  });
  it("同人效果挪对手的影响力时避免替对手抢到新区域", () => {
    const s = table();
    s.sites["A-01"].slots = ["p1"];
    s.sites["A-02"].slots = ["p1", null];
    const from = begin(s, false, "opponent");
    const to = at(from, best(from));
    expect(best(to)).toBe("A-02:1");
  });
  it("保罗 7B 保留帮派分布，优先移动普通影响力", () => {
    const s = table();
    const p = s.players[0].oripathy!;
    p.entrepreneur = "paul";
    p.dilemmas = [{ round: 7, side: "B", marker: false, used: false }];
    s.sites["A-02"].slots[0] = "p0";
    s.sites["B-01"].slots = ["p0", null];
    s.sites["B-02"].resource = "rock";
    s.sites["B-02"].slots = ["p1"];
    p.gangSlots = ["A-01:0", "B-01:0"];
    const from = begin(s);
    expect(best(from)).toBe("A-02:0");
    expect(best(at(from, best(from)))).toBe("B-01:1");
  });
});
