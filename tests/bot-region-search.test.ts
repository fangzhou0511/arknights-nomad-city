import { expect, it, vi } from "vitest";
import { chooseBotAction, type BotStyle } from "../packages/rules/src/bot.ts";
import {
  lookahead,
  searchOptions,
} from "../packages/rules/src/bot-lookahead.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { seats } from "./fixtures/table-rules.ts";

function game() {
  const s = createGame(seats(2), {
    seed: 14,
    expansion: true,
    oripathy: true,
    expert: true,
  });
  Object.assign(s, {
    phase: "actions",
    round: 7,
    lap: 1,
    first: 0,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    queue: [],
    decision: null,
    parallel: null,
  });
  const [a, b] = s.players;
  a.oripathy!.entrepreneur = "agnes";
  b.oripathy!.entrepreneur = "pioneer";
  a.city = "A-01";
  b.city = "B-01";
  a.wallet.cash = 60;
  a.wallet.ore = 10;
  return s;
}
const style: BotStyle = {
  difficulty: "hard",
  persona: "builder",
  insight: true,
};

it("角色和技能拥挤时仍比较部署，保留首选、主要技能、快速技能且宽度不变", () => {
  const g = game();
  const p = g.players[0].oripathy!;
  p.dilemmas = [{ round: 1, side: "A", used: false, marker: true }];
  p.markers = 2;
  const v = projectView(g, "a");
  const rows = [
    "build",
    "explore",
    "city",
    "deploy",
    "expert:tactical:1:main",
    "expert:tactical:1:quick",
  ].map((id, i) => ({
    action: v.actions.find((a) => a.id === id)!,
    score: 10 - i,
  }));
  const seen: string[] = [];
  const report = vi.fn();
  lookahead(
    g,
    v,
    rows,
    style,
    (next) => {
      seen.push(
        [next.decision?.kind, next.mainDone, next.players[0].wallet.cash].join(
          ":",
        ),
      );
      return null;
    },
    7,
    { ...searchOptions(v), samples: 1, width: 4, response: false },
    1,
    Infinity,
    report,
  );
  expect(seen.sort()).toEqual([
    "build:true:60",
    "place:false:60",
    "place:true:60",
    "place:true:70",
  ]);
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({ samples: 1, candidates: 4 }),
  );
});

it("同区的多个槽位不会挤掉四分区，末段比较实际控区分与先验的单位", () => {
  const g = applyCommand(game(), "a", { type: "main", action: "deploy" });
  const before = structuredClone(g);
  const v = projectView(g, "a");
  const rows = ["A-1:0", "A-2:0", "A-2:1", "F-1:0"].map((id, i) => ({
    action: v.actions.find((a) => a.id === id)!,
    score: i === 3 ? 0 : 14 - i,
  }));
  const options = { ...searchOptions(v), width: 3, response: false };
  const pick = (deadline: number) =>
    lookahead(g, v, rows, style, chooseBotAction, 5, options, 1, deadline);
  expect(pick(0)).toEqual(rows[0].action);
  expect(pick(Infinity)?.id).toBe("F-1:0");
  expect(g).toEqual(before);
});
