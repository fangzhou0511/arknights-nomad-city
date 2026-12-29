import { expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction, rankBotActions } from "../packages/rules/src/bot.ts";
import { startingControl } from "../packages/rules/src/bot-starting-control.ts";
import { seats } from "./fixtures/table-rules.ts";
import {
  lookahead,
  searchOptions,
  type SearchStats,
} from "../packages/rules/src/bot-lookahead.ts";

function matchedChoices(round: number, comboLead?: number) {
  const s = createGame(seats(2), { seed: 11 });
  s.phase = "actions";
  s.round = round;
  s.lap = 1;
  s.active = s.first = 0;
  s.mainDone = true;
  s.mainRemaining = 0;
  s.queue = [];
  s.players[0].city = "A-01";
  s.players[1].city = "B-01";
  s.sites["E-1"].slots[0] = "a";
  for (const id of ["A-01", "B-01"])
    Object.assign(s.sites[id], { resource: "rock", amount: 1 });
  s.decision = {
    playerId: "a",
    title: "放置",
    kind: "optional",
    options: [
      {
        id: "yes",
        label: "是",
        steps: [{ kind: "place", actor: "a", data: { count: 1 } }],
      },
    ],
  };
  const state = applyCommand(s, "a", { type: "choose", optionId: "yes" });
  const v = projectView(state, "a");
  const ranked = ["D-1:0", "F-1:0"].map((id, i) => ({
    action: v.actions.find((a) => a.id === id)!,
    score: 0,
    comboLead: i ? undefined : comboLead,
  }));
  let stats!: SearchStats;
  const action = lookahead(
    state,
    v,
    ranked,
    { persona: "balanced", insight: true, difficulty: "hard" },
    chooseBotAction,
    19,
    { ...searchOptions(v), width: 2, samples: 2 },
    0,
    Infinity,
    (t) => {
      stats = t;
    },
  );
  return { action: action?.id, stats };
}
it("开局同等搜索样本比较对手能实际完成的下一手", () => {
  expect(matchedChoices(2).stats).toMatchObject({
    responseTried: true,
    responseSamples: 2,
  });
  expect(matchedChoices(5).stats.responseTried).toBe(false);
});
it("完整技能方案替代贪心延续时不再沿用另一块棋盘的反击", () => {
  expect(matchedChoices(7).stats.responseTried).toBe(true);
  expect(matchedChoices(7, 9)).toMatchObject({
    action: "D-1:0",
    stats: { responseTried: false },
  });
  expect(matchedChoices(7, -15).stats.responseTried).toBe(true);
});

function beforeCity() {
  let s = createGame(seats(2), {
    seed: 251,
    expansion: true,
    oripathy: true,
    expert: true,
  });
  for (let k = 0; k < 30; k++) {
    const v = s.players
      .map((p) => projectView(s, p.id))
      .find((t) => t.actions.length)!;
    if (v.decision?.kind === "initial-node") return v;
    s = applyCommand(s, v.me, chooseBotAction(v)!.command);
  }
  throw Error("missing initial placement");
}

it("开局城市不按菜单顺序挤入对手可立即抵消的同区", () => {
  const v = beforeCity();
  const profile = {
    persona: "balanced",
    insight: true,
    difficulty: "hard",
  } as const;
  const zone = (id?: string) => v.board.nodes.find((n) => n.id === id)!.region;
  const old = structuredClone(v);
  const best = rankBotActions(v, profile)[0].action;
  const group = v.actions.filter((a) => zone(a.target) === zone(best.target));
  expect(group).toHaveLength(1);
  expect(
    v.actions.some((a) =>
      v.actions.some((b) => a !== b && zone(a.target) === zone(b.target)),
    ),
  ).toBe(true);
  expect(
    rankBotActions({ ...v, actions: v.actions.slice().reverse() }, profile)[0]
      .action.id,
  ).toBe(best.id);
  expect(v).toEqual(old);
});

it("按当前合法菜单判断同区第二座城，唯一占位时不再折价", () => {
  const v = beforeCity(),
    first = v.actions[0];
  const area = (id?: string) => v.board.nodes.find((n) => n.id === id)!.region;
  const full = v.actions.map(() => 0);
  startingControl(v, full, 7);
  const actions = v.actions.filter(
    (a) => a === first || area(a.target) !== area(first.target),
  );
  const restricted = actions.map(() => 0);
  startingControl({ ...v, actions }, restricted, 7);
  expect(restricted[0]).toBeGreaterThan(full[0]);
  const scores = v.actions.map(() => 0);
  startingControl(
    {
      ...v,
      players: v.players.map((p) =>
        p.id === v.me ? p : { ...p, city: first.target! },
      ),
    },
    scores,
    7,
  );
  expect(scores.every((x) => x === 0)).toBe(true);
});
