import { expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import {
  compareDualPlans,
  openingPlay,
} from "../packages/rules/src/bot-dual-plan.ts";
import { seats } from "./fixtures/table-rules.ts";

function opening() {
  let s = createGame(seats(2), { seed: 21 });
  for (let i = 0; i < 25 && !s.parallel; i++) {
    const v = s.players
      .map((p) => projectView(s, p.id))
      .find((v) => v.actions.length)!;
    s = applyCommand(s, v.me, chooseBotAction(v)!.command);
  }
  const p = s.players[s.first];
  p.wallet.cash = 7;
  p.hand = ["liskarm", "tinman", "elysium"];
  p.discard = ["mountain"];
  const d = s.parallel!.players[p.id].decision!;
  d.options = d.options.filter((o) => p.hand.includes(o.id));
  return s;
}
const choose = (v: Parameters<typeof chooseBotAction>[0]) =>
  chooseBotAction(v, {
    persona: "balanced",
    insight: true,
    difficulty: "hard",
  });

it("前三轮已结算的角色按收益排，第四轮保留原有的偏好权重", () => {
  const s = opening();
  const me = s.players[s.first].id;
  function pick(round: number) {
    s.round = round;
    const v = projectView(s, me);
    const rows = v.actions
      .map((action, index) => ({
        action,
        index,
        score: action.id === "elysium" ? 30 : 5,
      }))
      .sort((x, y) => y.score - x.score);
    compareDualPlans(s, v, rows, choose);
    return rows[0].action.id;
  }
  expect(pick(1)).toBe("tinman");
  const patterns = s.patterns;
  s.patterns = [];
  expect(pick(1)).toBe("liskarm");
  s.patterns = patterns;
  expect(pick(3)).toBe("liskarm");
  expect(pick(4)).toBe("elysium");
});

it("采集机会按点而非标记枚数估算，采集关闭时只剩区控", () => {
  const s = opening();
  const me = s.players[s.first].id;
  const target = s.board.nodes.find(
    ({ id }) =>
      s.sites[id].slots.length >= 2 &&
      s.sites[id].slots.every((x) => !x) &&
      s.players.every((p) => p.city !== id),
  )!;
  const site = s.sites[target.id];
  site.resource = "iron";
  site.amount = 3;
  s.players[s.first].wallet.cash = 30;
  const change = (count: number, harvests: number) => {
    const before = structuredClone(s);
    before.rules = { ...before.rules, harvests };
    const after = structuredClone(before);
    for (let n = 0; n < count; n++) after.sites[target.id].slots[n] = me;
    const raw = (s: typeof before) =>
      Object.values(scoreGame(s)[s.first].regions).reduce((n, v) => n + v, 0);
    return openingPlay(before, after, raw(after) - raw(before), me, choose)!;
  };
  const first = change(1, 1) - change(1, 0);
  expect(first).toBeGreaterThan(0);
  expect(change(2, 1) - change(2, 0)).toBeCloseTo(first);
});
