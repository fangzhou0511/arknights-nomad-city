import { describe, it, expect } from "vitest";
import {
  createGame,
  applyCommand,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import {
  planBotTurn,
  chooseBotAction,
  rankBotActions,
} from "../packages/rules/src/bot.ts";
import { compareNativeChoices } from "../packages/rules/src/bot-native-choice.ts";
import { seats } from "./fixtures/table-rules.ts";

const style = {
  difficulty: "hard",
  persona: "balanced",
  insight: true,
} as const;

function cleanup(duty: boolean, contest = true) {
  const s = createGame(seats(2), {
    seed: 14,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-mizuki", "entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "cleanup",
    round: 8,
    lap: 2,
    first: 0,
    active: 0,
    mainDone: true,
    mainRemaining: 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "fan-mizuki";
  b.oripathy!.entrepreneur = "fan-ivan";
  a.oripathy!.dilemmas = [{ round: 1, side: "B", marker: true, used: false }];
  a.instructions = {
    1: {
      roles: [],
      facilities: [],
      spent: [],
      resources: [],
      owners: ["b", "b", "a", "a"],
    },
  };
  if (duty) {
    a.oripathy!.dilemmas.push({
      round: 5,
      side: "A",
      marker: true,
      used: false,
    });
    a.instructions[5] = {
      roles: [],
      facilities: [],
      spent: [],
      resources: [],
      owners: [],
      company: "maylander",
    };
  }
  for (const region of ["A", "B", "C", "D", "F", "R"])
    s.sites[region + "-1"].slots[0] = "a";
  if (contest) {
    s.sites["E-01"].slots[1] = "b";
    s.sites["E-02"].slots[0] = "b";
  } else s.sites["E-1"].slots[0] = "a";
  s.decision = {
    playerId: "a",
    kind: "test",
    title: "",
    options: [
      {
        id: "go",
        label: "发动",
        steps: [
          { kind: "fan:entrepreneur-mizuki:cleanup", actor: "a", data: {} },
        ],
      },
    ],
  };
  return applyCommand(s, "a", { type: "choose", optionId: "go" });
}
describe("收尾重复技能的后续收益", () => {
  it("替换后回收再放一次反超，保留同一菜单里的两个必选步骤", () => {
    let s = cleanup(true);
    const initial = scoreGame(s);
    const picks: string[] = [];
    for (let i = 0; i < 15 && s.decision; i++) {
      const v = projectView(s, s.decision.playerId);
      const a = planBotTurn(v, style, undefined, "repeat", s).action!;
      picks.push(a.id);
      if (a.id === "help" || a.id === "trigger") break;
      s = applyCommand(s, v.me, a.command);
    }
    expect(picks[0]).toBe("replace");
    expect(picks).toContain("keep");
    expect(picks).toContain("place");
    expect(s.decision?.options.map((o) => o.id).sort()).toEqual([
      "help",
      "trigger",
    ]);
    const final = scoreGame(s);
    expect(final[0].total - final[1].total).toBeGreaterThan(
      initial[0].total - initial[1].total,
    );
  });
  it("放置无净收益时停止。后续无关收尾和牌库顺序不干扰判断", () => {
    const s = cleanup(false, false);
    const run = () =>
      planBotTurn(projectView(s, "a"), style, undefined, "repeat", s).action!
        .id;
    expect(run()).toBe("done");
    s.queue.push({ kind: "place", actor: "b", data: { count: 1 } });
    s.operativeDeck.reverse();
    s.decision!.options.reverse();
    expect(run()).toBe("done");
  });
  it("缺少后续合法操作时不计算不完整的分支", () => {
    const s = cleanup(true),
      v = projectView(s, "a");
    const rows = rankBotActions(v, style, s),
      copy = structuredClone(rows);
    compareNativeChoices(s, v, rows, (follow) =>
      follow.decision?.kind === "replace"
        ? null
        : chooseBotAction(follow, style),
    );
    expect(rows).toEqual(copy);
  });
  it("被替换者需要亲自回应时不假定回收成功", () => {
    const s = cleanup(true);
    s.players[1].oripathy!.entrepreneur = "pioneer";
    const v = projectView(s, "a");
    const rows = rankBotActions(v, style, s),
      copy = structuredClone(rows);
    compareNativeChoices(s, v, rows, (follow) => {
      expect(follow.me).toBe("a");
      return chooseBotAction(follow, style);
    });
    expect(rows).toEqual(copy);
  });
});
